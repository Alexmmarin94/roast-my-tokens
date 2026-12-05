import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DAY } from '../packages/domain/analytics.ts';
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

test('a reopened counter and an inherited fork counter cannot move old work to the new cycle', () => {
  const row = (n: number, type: string, payload: object) => JSON.stringify({ type, ordinal: n, timestamp: new Date(when + n * 1000).toISOString(), payload });
  const snapshot = (n: number, input: number, last: number) => row(n, 'event_msg', { type: 'token_count',
    info: { total_token_usage: token(input, 0), last_token_usage: token(last, 0) } });
  const root = row(0, 'session_meta', { id: 'old' });
  const older = parseRollout([root, snapshot(2, 999, 999)].join('\n'));
  const reopened = parseRollout([root, snapshot(18, 999, 999)].join('\n'));
  const merged = selectRollouts([reopened, older])[0];
  assert.deepEqual(merged.events.map(event => event.at), [when + 2000]);
  assert.ok(merged.discarded.includes(reopened.events[0].id));
  const fork = parseRollout([row(0, 'session_meta', { id: 'fork', thread_source: 'user', forked_from_id: 'old', forked_from_ordinal_exclusive: 4 }),
    snapshot(2, 999, 999), row(4, 'event_msg', { type: 'task_started', turn_id: 'fork-turn' }), snapshot(5, 999, 999), snapshot(6, 1050, 51)].join('\n'));
  assert.deepEqual(fork.events.map(event => [event.turn, totalTokens(event)]), [['fork-turn', 51]]);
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
  assert.deepEqual(reviewed.tasks, [{ thread: 'task-thread', turn: 'synthetic-task-turn', kind: 'short_translation', words: 3, language: 'French' }]);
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
    [[28, 'session:unattributed', 'session_log', 1893456000000], [102.5, 'session:unattributed', 'session_log', 1893456000000],
      [58, 'session:unattributed', 'session_log', null]]);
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
    const basic = await scan(); basic.commit(); assert.deepEqual(basic.insights, { titles: {}, contexts: Object.create(null), tasks: [], turns: [] });
    const detailed = await scan(true); detailed.commit();
    assert.deepEqual(detailed.insights.titles, { one: 'Release invitation', two: 'Stored conversation name', three: '¿Puedes traducir al inglés: Nos vemos mañana?' });
    assert.equal(detailed.insights.tasks.length, 3);
    assert.ok(detailed.rollouts.flatMap(item => item.events).every(row => row.title === undefined));
    await writeFile(index, '{"id":"one","thread_name":"Renamed invitation"}\n');
    const changed = await scan(true);
    assert.equal(changed.rollouts.length, 0); assert.equal(changed.insights.titles.one, 'Renamed invitation');
    assert.deepEqual((await scan()).insights, { titles: {}, contexts: Object.create(null), tasks: [], turns: [] });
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

test('resolves a parent outside the scanned period from Codex spawn edges and its full SQLite title', async () => {
  const { conversationWeek } = await import('../fixtures/synthetic/contracts.ts');
  const { DatabaseSync } = await import('node:sqlite');
  const dir = await mkdtemp(join(tmpdir(), 'roast-parent-'));
  try {
    await mkdir(join(dir, 'sessions'));
    const sample = conversationWeek(when), rows = sample.files[1].split('\n').map(line => JSON.parse(line));
    rows[0].payload = { id: 'parcel-east', source: { subagent: 'review' } };
    await writeFile(join(dir, 'sessions', 'rollout-worker.jsonl'), rows.map(row => JSON.stringify(row)).join('\n'));
    const db = new DatabaseSync(join(dir, 'state_5.sqlite'));
    db.exec('CREATE TABLE threads(id TEXT, title TEXT, first_user_message TEXT); CREATE TABLE thread_spawn_edges(child_thread_id TEXT, parent_thread_id TEXT)');
    db.prepare('INSERT INTO thread_spawn_edges VALUES (?, ?)').run('parcel-east', sample.root);
    db.prepare('INSERT INTO threads VALUES (?, ?, ?)').run(sample.root, sample.title, sample.opening);
    db.close();
    const scan = createScanner(dir);
    await writeFile(join(dir, 'session_index.jsonl'), JSON.stringify({ id: sample.root, thread_name: 'Session December 5, 10:05' }));
    const result = await scan(true, when - 3 * DAY);
    assert.equal(result.insights.contexts['parcel-east'].parent, sample.root);
    assert.equal(result.insights.titles[sample.root], sample.title);
    assert.equal(await scan.requestText(sample.root, null), sample.opening);
    assert.equal(await scan.requestText(sample.root, 'some-other-turn'), null);
    await scan(false); assert.equal(await scan.requestText(sample.root, null), null);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('reconciles independent pages, user forks and legacy snapshots by the request that actually ran', async () => {
  const { resetConversations } = await import('../fixtures/synthetic/contracts.ts');
  const { within, rankings } = await import('../packages/domain/analytics.ts');
  const { conversationRoots } = await import('../packages/domain/conversations.ts');
  const sample = resetConversations(when);
  const pages = [sample.review, sample.batch, sample.fork, sample.idle, sample.replay, sample.review].map(text => parseRollout(text, true, true));
  const result = selectRollouts(pages), events = result.flatMap(row => row.events);
  const roots = conversationRoots(events, Object.fromEntries(result.map(row => [row.thread!, row.context])));
  const cycle = within(events, { start: sample.start, end: when });
  assert.deepEqual(rankings(cycle, 'thread', roots).map(row => [row.id, row.tokens]), [['review', 36940], ['fork', 500]]);
  assert.equal(pages[4].discarded.length, 1);
  assert.deepEqual(result.find(row => row.thread === 'review')?.tasks.find(t => t.turn === 'batch'),
    { thread: 'review', turn: 'batch', kind: 'batch_continuation', words: 3, priorTurn: 'rubric', priorKind: 'intent_review' });
  assert.deepEqual(mergeRolloutEvents(pages[0].events, pages[1].events).map(row => row.id), cycle.filter(row => row.thread === 'review').map(row => row.id));
});

test('counts distinct legacy requests after a ledger record, keeps mirrors once, and bounds cumulative-only deltas', () => {
  const frame = (type: string, payload: object, at: number) => JSON.stringify({ type, payload, timestamp: new Date(at).toISOString() });
  const ledger = frame('token_usage_record', {thread_id: 'mixed', response_id: 'r', turn_id: 't', usage: token(90, 10), thread_token_usage: token(990, 110)}, when);
  const snapshot = (at: number, input: number, output: number, last?: ReturnType<typeof token>) =>
    frame('event_msg', {type: 'token_count', info: {total_token_usage: token(input, output), last_token_usage: last}}, at);
  const rows = [frame('session_meta', {id: 'mixed'}, when), frame('turn_context', {turn_id:'t'}, when), ledger,
    snapshot(when + 1, 990, 110, token(90, 10)), snapshot(when + 2000, 1080, 120, token(90, 10)), snapshot(when + DAY, 1200, 150)];
  const result = parseRollout(rows.join('\n'));
  assert.deepEqual(result.events.map(totalTokens), [100, 100, 150]);
  assert.equal(result.events[2].since, when + 2000);
});

test('indexed local pages and dated user turns distinguish missing counts from inactive threads', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const dir = await mkdtemp(join(tmpdir(), 'roast-indexed-'));
  try {
    const home = join(dir, 'home'), alias = join(dir, 'home-alias');
    await mkdir(join(home, 'archive'), { recursive: true });
    await symlink(home, alias, process.platform === 'win32' ? 'junction' : 'dir');
    const path = join(alias, 'archive', 'rollout-indexed.jsonl');
    await writeFile(path + '.zst', zstdCompressSync(taskRolloutFixture(when, 'indexed').text()));
    const outside = join(dir, 'rollout-other-home.jsonl');
    await writeFile(outside, taskRolloutFixture(when, 'other-home').text());
    const state = new DatabaseSync(join(home, 'state_5.sqlite'));
    state.exec('CREATE TABLE threads(id TEXT, title TEXT, rollout_path TEXT)');
    state.prepare('INSERT INTO threads VALUES (?,?,?)').run('indexed', 'Found in the index', path);
    state.prepare('INSERT INTO threads VALUES (?,?,?)').run('other-home', 'Different home', outside);
    state.prepare('INSERT INTO threads VALUES (?,?,?)').run('missing', 'Only a dated turn', '');
    state.close();
    const history = new DatabaseSync(join(home, 'thread_history_1.sqlite'));
    history.exec('CREATE TABLE thread_turns(thread_id TEXT, turn_id TEXT, started_at INTEGER, first_user_item_id TEXT)');
    history.prepare('INSERT INTO thread_turns VALUES (?,?,?,?)').run('missing', 'turn', when / 1000, 'user');
    history.prepare('INSERT INTO thread_turns VALUES (?,?,?,?)').run('metadata-only', 'turn', when / 1000, null);
    history.close();
    const result = await createScanner(alias)(true, when - DAY);
    assert.deepEqual(result.rollouts.map(page => page.thread), ['indexed']);
    assert.equal(result.insights.titles.missing, 'Only a dated turn');
    assert.deepEqual(result.insights.turns.filter(t => t.thread !== 'indexed'), [{ thread: 'missing', turn: 'turn', at: when }]);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
