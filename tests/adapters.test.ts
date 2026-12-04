import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { zstdCompressSync } from 'node:zlib';
import { parseRollout, selectRollouts, mergeRolloutEvents } from '../packages/adapters/rollout.ts';
import { collectAccount, parseRateLimits } from '../packages/adapters/app-server.ts';
import { totalTokens } from '../packages/domain/data.ts';
import { createScanner } from '../apps/collector/scan.ts';
import { rolloutFixtures, serverRateFixture, taskRolloutFixture, token, when } from '../fixtures/synthetic/contracts.ts';

test('cumulative rows deduplicate, retain model switches and normalize token components', () => {
  const parsed = parseRollout(rolloutFixtures().text());
  assert.equal(parsed.events.length, 2);
  assert.deepEqual(parsed.events.map(totalTokens), [1100, 430]);
  assert.deepEqual(parsed.events[0].tokens, { input: 1000, output: 100, cached: 100, reasoning: 15 });
  assert.deepEqual(parsed.events[1].tokens, { input: 300, output: 130, cached: 20, reasoning: 30 });
  assert.deepEqual(parsed.events.map(event => event.model), ['gpt-6.2-astra', 'gpt-6.2-sol']);
  assert.equal(parsed.events[0].speed, 'fast');
  assert.ok(parsed.events.every(event => event.account === null));
  assert.ok(!JSON.stringify(parsed).includes('SYNTHETIC PRIVATE SENTINEL'));
  assert.deepEqual(mergeRolloutEvents(parsed.events, parsed.events), parsed.events);
});

test('owned response replaces mirrored legacy activity and skips inherited copies', () => {
  const file = rolloutFixtures(when, 'child', true);
  file.row('token_usage_record', { thread_id: 'parent', response_id: 'inherited', usage: token(1000, 100) });
  file.row('token_usage_record', { thread_id: 'child', response_id: 'own', model: 'gpt-6.2-sol', usage: token(50, 20),
    thread_token_usage: token(50, 20) });
  file.row('token_usage_record', { thread_id: 'child', response_id: 'own', model: 'gpt-6.2-sol', usage: token(50, 20),
    thread_token_usage: token(50, 20) });
  const parsed = parseRollout(file.text());
  assert.equal(parsed.events.length, 1);
  assert.equal(parsed.events[0].method, 'response');
  assert.equal(totalTokens(parsed.events[0]), 70);
  assert.equal(parsed.owned, true);
  const legacy = rolloutFixtures();
  legacy.row('token_usage_record', { thread_id: 'synthetic-alpha', response_id: 'last', usage: token(300, 130),
    thread_token_usage: token(1300, 230) });
  const reconciled = parseRollout(legacy.text());
  assert.ok(reconciled.events.length <= 2);
  assert.equal(reconciled.events.filter(event => totalTokens(event) === 430).length, 1);
});

test('decreasing legacy counters rebase instead of replaying possibly inherited usage', () => {
  const file = rolloutFixtures();
  file.row('event_msg', { type: 'token_count', info: { total_token_usage: token(100, 10), last_token_usage: token(100, 10) } });
  file.row('event_msg', { type: 'token_count', info: { total_token_usage: token(200, 30) } });
  const parsed = parseRollout(file.text());
  assert.deepEqual(parsed.events.map(totalTokens), [1100, 430, 120]);
  assert.ok(parsed.gaps > 0);
});

test('collector reads plain and zstd archives once and notices appended events', async () => {
  const path = await mkdtemp(join(tmpdir(), 'roast-files-'));
  try {
    await mkdir(join(path, 'sessions'), { recursive: true });
    await mkdir(join(path, 'archived_sessions'), { recursive: true });
    const data = rolloutFixtures();
    await writeFile(join(path, 'sessions', 'rollout-first.jsonl'), data.text());
    await writeFile(join(path, 'archived_sessions', 'rollout-first.jsonl.zst'), zstdCompressSync(data.text()));
    const scanner = createScanner(path);
    const first = await scanner();
    assert.equal(first.files, 2);
    assert.equal(first.rollouts.length, 1);
    assert.equal(first.rollouts[0].events.length, 2);
    first.commit();
    assert.equal((await scanner()).rollouts.length, 0);
    data.row('event_msg', { type: 'token_count', info: { total_token_usage: token(1400, 231) } });
    await writeFile(join(path, 'sessions', 'rollout-first.jsonl'), data.text());
    assert.equal((await scanner()).rollouts[0].events.length, 3);
    const other = parseRollout(rolloutFixtures(when, 'other').text());
    assert.equal(selectRollouts([first.rollouts[0], other]).length, 2);
  } finally { await rm(path, { recursive: true, force: true }); }
});

test('account adapter handles multi-bucket quota without duplicating the legacy view', async () => {
  const rows = parseRateLimits(serverRateFixture, 'account', when);
  assert.deepEqual(rows.map(item => item.used), [42, 70, 72.5]);
  assert.equal(rows[2].reset, null);
  assert.equal(rows[0].semantics, 'unknown');
  const methods: string[] = [];
  const result = await collectAccount(async (method) => {
    methods.push(method);
    if (method === 'account/read') return { account: { type: 'chatgpt', email: 'synthetic@example.test', workspaceName: 'Fixture Team' } };
    if (method === 'account/rateLimits/read') return serverRateFixture;
    if (method === 'model/list') return { data: [{ id: 'example-model', displayName: 'Example', supportedReasoningEfforts: [{ reasoningEffort: 'medium' }] }], nextCursor: null };
    throw new Error('Unexpected request.');
  }, 'synthetic-salt', when);
  assert.deepEqual(methods, ['account/read', 'account/rateLimits/read', 'model/list']);
  assert.deepEqual(result.models[0].efforts, ['medium']);
  assert.ok(!JSON.stringify(result).includes('synthetic@example.test'));
  const partial = await collectAccount(async method => {
    if (method === 'account/read') return { account: { type: 'chatgpt' }, userId: 'fixture-user' };
    if (method === 'account/rateLimits/read') throw new Error('Unavailable for fixture.');
    return { data: [], nextCursor: null };
  }, 'synthetic-salt', when);
  assert.deepEqual(partial.quotas, []);
  assert.equal(partial.modelsAvailable, true);
  await assert.rejects(collectAccount(async () => ({ account: { type: 'apiKey' } }), 'synthetic-salt'), /other_account/);
});

test('task classification is opt-in and links only to observed usage in the same turn', () => {
  const file = taskRolloutFixture(when, 'task-thread', 'Translate to French: PRIVATE SYNTHETIC TEXT.');
  const metadata = parseRollout(file.text());
  const reviewed = parseRollout(file.text(), true);
  assert.deepEqual(metadata.tasks, []);
  assert.deepEqual(reviewed.tasks, [{ thread: 'task-thread', turn: 'synthetic-task-turn', kind: 'short_translation' }]);
  assert.equal(reviewed.events.filter(event => event.turn === 'synthetic-task-turn').length, 1);
  assert.ok(!JSON.stringify(reviewed).includes('PRIVATE SYNTHETIC TEXT'));
  assert.equal(parseRollout(taskRolloutFixture(when, 'child', undefined, true).text(), true).tasks.length, 0);
});

test('log quota survives missing token info and stays separate from live account history', () => {
  const file = rolloutFixtures(when, 'quota-thread');
  file.row('event_msg', { type: 'token_count', info: null, rate_limits: { primary: { used_percent: 28, window_minutes: 300, resets_at: 1893456000 },
    secondary: { used_percent: 58, window_minutes: 10080, resets_at: null } } });
  file.row('event_msg', { type: 'token_count', info: null, rate_limits: { primary: { used_percent: 102.5, window_minutes: 300, resets_at: 1893456000 } } });
  const result = parseRollout(file.text());
  assert.deepEqual(result.quotas.map(row => [row.used, row.account, row.source, row.reset]),
    [[102.5, 'session:unattributed', 'session_log', 1893456000000], [58, 'session:unattributed', 'session_log', null]]);
  assert.equal(result.events.length, 2);
});

test('automatic analysis resolves renamed, database and request labels without storing them in events', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const dir = await mkdtemp(join(tmpdir(), 'roast-names-'));
  try {
    await mkdir(join(dir, 'sessions'));
    for (const id of ['one', 'two', 'three']) {
      await writeFile(join(dir, 'sessions', `rollout-${id}.jsonl`), taskRolloutFixture(when, id, '¿Puedes traducir al inglés: Nos vemos mañana?').text());
    }
    const db = new DatabaseSync(join(dir, 'state_5.sqlite'));
    db.exec("CREATE TABLE threads(id TEXT, title TEXT); INSERT INTO threads VALUES ('one', 'Old SQL name'), ('two', 'Stored conversation name')"); db.close();
    const index = join(dir, 'session_index.jsonl');
    await writeFile(index, '{"id":"one","thread_name":"Old name"}\n{"id":"one","thread_name":"Release invitation"}\n');
    const scan = createScanner(dir);
    const basic = await scan(); basic.commit(); assert.deepEqual(basic.insights, { titles: {}, tasks: [] });
    const detailed = await scan(true); detailed.commit();
    assert.deepEqual(detailed.insights.titles, { one: 'Release invitation', two: 'Stored conversation name', three: '¿Puedes traducir al inglés: Nos vemos mañana?' });
    assert.equal(detailed.insights.tasks.length, 3);
    assert.ok(detailed.rollouts.flatMap(item => item.events).every(row => row.title === undefined));
    await writeFile(index, '{"id":"one","thread_name":"Renamed invitation"}\n');
    const changed = await scan(true);
    assert.equal(changed.rollouts.length, 0); assert.equal(changed.insights.titles.one, 'Renamed invitation');
    assert.deepEqual((await scan()).insights, { titles: {}, tasks: [] });
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('response-item-only messages match their own turn and duplicate mirrors yield a single task', () => {
  const file = taskRolloutFixture(when, 'thread');
  const lines = file.lines.filter(line => (line as { payload: { type?: string } }).payload.type !== 'user_message');
  const pos = lines.findIndex(line => (line as { payload: { turn_id?: string; model?: string } }).payload.turn_id && (line as { payload: { model?: string } }).payload.model);
  const input = { type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Write unit tests for the invoice parser' }] } };
  lines.splice(pos + 1, 0, input);
  assert.equal(parseRollout(lines.map(row => JSON.stringify(row)).join('\n'), true).tasks[0]?.kind, 'write_tests');
  lines.splice(pos + 2, 0, { type: 'event_msg', payload: { type: 'user_message', message: 'Write unit tests for the invoice parser' } });
  assert.equal(parseRollout(lines.map(row => JSON.stringify(row)).join('\n'), true).tasks.length, 1);
});
