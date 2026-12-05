import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activityBucketUnit, activityCycle, calculatePace, DAY, estimatePace, HOUR, latestWindows, periodInterval, quotaSegment, rankings, tokenBuckets, within } from '../packages/domain/analytics.ts';
import { catalog, tariffScenario, validateCatalog } from '../packages/policies/catalog.ts';
import { findRoasts } from '../packages/domain/roast.ts';
import { importMetadata, totalTokens } from '../packages/domain/data.ts';
import { demoAvailability, demoData, demoTasks } from '../fixtures/synthetic/demo.ts';
import { detectTask } from '../packages/domain/tasks.ts';
import { quotaFixture, when } from '../fixtures/synthetic/contracts.ts';

test('pace uses points and handles zero rates and missing reset', () => {
  const pace = calculatePace(60, 48, 1, 5)!;
  assert.ok(Math.abs(pace.adjustment! + .27083333) < .000001);
  assert.equal(pace.projected, 108);
  assert.equal(calculatePace(20, 48, .5, 5)?.adjustment, 2.125);
  assert.equal(calculatePace(64, 48, 0, 5)?.adjustment, null);
  assert.equal(calculatePace(64, 0, 1, 5), null);
  assert.equal(estimatePace([quotaFixture({ reset: null })], when, catalog.app_defaults, 5), null);
});

test('breaks coverage at gaps or resets and selects the weekly window independently', () => {
  const recent = quotaFixture();
  const data = [
    quotaFixture({ id: 'a', used: 58, at: when - 2 * HOUR }),
    quotaFixture({ id: 'b', used: 59, at: when - HOUR }),
    recent,
  ];
  assert.equal(estimatePace(data, when, catalog.app_defaults, 5)?.coverage, 2);
  assert.equal(estimatePace(data.slice(1), when, catalog.app_defaults, 5), null);
  assert.equal(estimatePace(data, when + HOUR, catalog.app_defaults, 5), null);
  const correction = quotaFixture({ id: 'reset', at: when + 1, used: 0 });
  assert.deepEqual(quotaSegment([...data, correction], correction), [correction]);
  const early = quotaFixture({ id: 'early', reset: when + 3 * DAY, at: when + 2 });
  assert.deepEqual(quotaSegment([...data, early], early), [early]);
  const short = quotaFixture({ id: 'short', window: 'short', duration: 300, used: 95 });
  assert.deepEqual(latestWindows([...data, short]), [recent, short]);
});

test('Madrid buckets follow DST and retain unknown activity as gaps', () => {
  const now = Date.parse('2026-03-29T22:00:00Z');
  const range = periodInterval('week', now, 'Europe/Madrid', null)!;
  assert.equal(range.start, Date.parse('2026-03-23T23:00:00Z'));
  const buckets = tokenBuckets([], range, 'week', 'Europe/Madrid');
  assert.equal(buckets.at(-1)!.end - buckets.at(-1)!.start, 23 * HOUR);
  assert.ok(buckets.every(row => row.value === null));
  const fall = Date.parse('2026-10-25T22:59:59Z');
  const day = periodInterval('today', fall, 'Europe/Madrid', null)!;
  assert.equal(tokenBuckets([], day, 'today', 'Europe/Madrid').length, 25);
  assert.deepEqual(within([{ at: day.start }, { at: day.end }], day), [{ at: day.start }]);
  assert.equal(periodInterval('cycle', fall, 'Europe/Madrid', null), null);
});

test('tokens aggregate by the observed period without counting cache or reasoning twice', () => {
  const data = demoData(when, 'Europe/Madrid');
  const rows = within(data.events, periodInterval('today', when, 'Europe/Madrid', null));
  assert.equal(rankings(rows, 'thread').length, 9);
  assert.equal(rankings(rows, 'model').reduce((sum, group) => sum + group.tokens, 0), rows.reduce((sum, row) => sum + totalTokens(row), 0));
  assert.equal(rows.filter(row => row.origin === 'agents').length, 1);
  assert.ok(rows.some(row => row.parent && row.origin === 'agents'));
  assert.ok(rankings(data.events, 'model')[0].tokens > rankings(rows, 'model')[0].tokens);
});

test('activity cycle identifies the source of its dates and only infers within the recorded window', () => {
  const zone = 'Europe/Madrid';
  const weekly = quotaFixture({ semantics: 'unknown', provenance: 'provider_reported', start: null, reset: when + 4 * DAY });
  const inferred = { start: when - 3 * DAY, source: 'estimated' };
  const recent = { start: periodInterval('week', when, zone, null)!.start, source: 'recent' };
  assert.deepEqual(activityCycle(weekly, when, zone, null), inferred);
  assert.deepEqual(activityCycle({ ...weekly, source: 'session_log', at: when - DAY }, when, zone, null), inferred);
  assert.deepEqual(activityCycle(weekly, when, zone, null, true), { ...inferred, source: 'fixed' });
  assert.equal(estimatePace([weekly], when, catalog.app_defaults, 5), null);
  const start = when - 2 * DAY;
  assert.deepEqual(activityCycle({ ...weekly, start }, when, zone, null), { start, source: 'recorded' });
  assert.deepEqual(activityCycle({ ...weekly, start }, when, zone, when - HOUR), { start: when - HOUR, source: 'custom' });
  assert.deepEqual(activityCycle({ ...weekly, semantics: 'sliding', duration: 300 }, when, zone, null), { start: when - 5 * HOUR, source: 'rolling' });
  assert.deepEqual(activityCycle({ ...weekly, reset: null, start }, when, zone, null, false, true), { start, source: 'recorded' });
  for (const candidate of [undefined, { ...weekly, reset: when }, { ...weekly, reset: null, start },
    { ...weekly, at: when - 5 * DAY }, { ...weekly, at: when + HOUR }, { ...weekly, duration: null }]) {
    assert.deepEqual(activityCycle(candidate, when, zone, when + DAY), recent);
  }
  assert.equal(activityBucketUnit('cycle', { start: when - HOUR, source: 'estimated' }, weekly, when), 'day');
  assert.equal(activityBucketUnit('cycle', { start: when - 3 * HOUR, source: 'rolling' }, { ...weekly, duration: 300 }, when), 'hour');
  assert.equal(activityBucketUnit('cycle', { start: when - 180 * DAY, source: 'custom' }, undefined, when), 'month');
});

test('clipped activity buckets preserve local boundaries and distinguish excluded measurements from gaps', () => {
  const start = Date.parse('2026-12-01T11:15:00Z'), end = start + 3 * DAY;
  const template = demoData(when, 'UTC').events[0];
  const event = (thread: string, at: number, tokens: number) => ({ ...template, thread, at, tokens: { input: tokens, output: 0, cached: null, reasoning: null } });
  const events = [event('keep', start - 1, 200), event('skip', start, 70), event('keep', start + 2 * DAY, 40),
    event('skip', start + 2 * DAY, 90), event('keep', end, 100)];
  const bins = tokenBuckets(events, { start, end }, 'cycle', 'Europe/Madrid', false, { unit: 'day', include: row => row.thread === 'keep' });
  assert.deepEqual(bins.map(row => row.value), [0, null, 40, null]);
  assert.equal(bins[0].start, start);
  assert.equal(bins[0].end, Date.parse('2026-12-01T23:00:00Z'));
  assert.equal(bins.at(-1)?.end, end);
  const hours = tokenBuckets(events, { start, end: start + HOUR }, 'cycle', 'Europe/Madrid', false, { unit: 'hour' });
  assert.equal(hours[0].end, Date.parse('2026-12-01T12:00:00Z'));
  const months = tokenBuckets([], { start, end: Date.parse('2027-01-03T08:00:00Z') }, 'cycle', 'Europe/Madrid', false, { unit: 'month' });
  assert.equal(months[1].start, Date.parse('2026-12-31T23:00:00Z'));
  const halfHourFall = { start: Date.parse('2026-04-04T14:45:00Z'), end: Date.parse('2026-04-05T00:15:00Z') };
  const transitions = tokenBuckets([], halfHourFall, 'cycle', 'Australia/Lord_Howe', false, { unit: 'hour' });
  assert.ok(transitions.every((row, i) => row.end > row.start && row.start === (i ? transitions[i - 1].end : halfHourFall.start)));
  assert.equal(transitions.at(-1)?.end, halfHourFall.end);
});

test('task roasts rank three daily and five longer-period tips by observed tokens', () => {
  const data = demoData(when, 'Europe/Madrid');
  const tasks = demoTasks(data.events);
  const daily = findRoasts(catalog, data.events, tasks, demoAvailability, when, 'today');
  assert.equal(daily.length, 3);
  assert.equal(daily[0].topic, 'Short translation');
  assert.equal(daily[0].alternative, 'GPT-6.2 Sol at medium effort');
  assert.match(daily[0].punchline, /scientific committee/);
  assert.ok(daily[0].tokens >= daily[1].tokens);
  for (const period of ['week', 'month', 'cycle'] as const) {
    const results = findRoasts(catalog, data.events, tasks, demoAvailability, when, period);
    assert.equal(results.length, 5);
    assert.equal(new Set(results.map(item => item.topic)).size, 5);
  }
  assert.equal(findRoasts(catalog, data.events, [], demoAvailability, when, 'week').length, 0);
  assert.equal(findRoasts(catalog, data.events, tasks, [], when, 'week')[0].alternative, null);
  const unsupported = structuredClone(catalog);
  unsupported.recommendation_rules.find(rule => rule.id === 'R01')!.status = 'retired';
  assert.equal(findRoasts(validateCatalog(unsupported), data.events, tasks, demoAvailability, when, 'week').length, 0);
});

test('the December 5 copy update keeps the prior headlines and each finding’s evidence and advice', () => {
  const cutover = '2026-12-05';
  const previous = catalog.roast_templates.filter(template => template.effective_to === cutover);
  const updated = catalog.roast_templates.filter(template => template.effective_from === cutover && previous.some(old => old.id === template.id));
  assert.equal(previous.length, 20);
  assert.deepEqual(new Set(updated.map(template => template.id)), new Set(previous.map(template => template.id)));
  for (const old of previous) {
    const current = updated.find(template => template.id === old.id)!;
    assert.notEqual(current.punchline, old.punchline);
    assert.equal(current.rationale, old.rationale);
    assert.equal(current.fallback_without_quality_evaluation, old.fallback_without_quality_evaluation);
  }
  const { events } = demoData(when, 'Europe/Madrid');
  const at = Date.parse(cutover + 'T00:00:00Z');
  const staticCatalog = { ...catalog, roast_headlines: {} };
  const run = (now: number) => findRoasts(staticCatalog, events, demoTasks(events), demoAvailability, now, 'week');
  const before = run(at - 1);
  const after = run(at);
  assert.match(before[0].punchline, /scientific committee/);
  assert.match(after[0].punchline, /short translation through peer review/);
  assert.deepEqual(after.map(({ punchline, ...finding }) => finding), before.map(({ punchline, ...finding }) => finding));
});

test('headlines use the selected turn, omit unknown details and keep legacy catalog copy', async () => {
  const { parseRollout } = await import('../packages/adapters/rollout.ts');
  const { taskRolloutFixture } = await import('../fixtures/synthetic/contracts.ts');
  const { describeTask } = await import('../packages/domain/tasks.ts');
  const { findWorkflowTips } = await import('../packages/domain/roast.ts');
  const now = Date.parse('2026-12-05T12:00:00Z');
  const { events, tasks } = parseRollout(taskRolloutFixture(now, 'example', 'Traduce al inglés: Nos vemos mañana.').text(), true);
  const other = { ...tasks[0], turn: 'unrelated', words: 78, language: 'German' as const };
  const result = findRoasts(catalog, events, [other, ...tasks], [], now, 'week')[0];
  assert.equal(result.punchline, 'You put GPT-6.2 Astra on high effort to translate 3 words into English. Did each word need its own interpreter?');
  assert.equal(result.exampleTokens, 550);
  const conflict = findRoasts(catalog, events, [...tasks, { ...other, turn: tasks[0].turn }], [], now, 'week')[0];
  assert.doesNotMatch(conflict.punchline, /words|German|English|\{/);
  assert.match(conflict.punchline, /short translation/);
  const unknown = describeTask('Translate “Hello” into Klingon.')!;
  assert.equal(unknown.words, 1); assert.equal(unknown.language, undefined);
  const singular = findRoasts(catalog, events, [{ ...unknown, turn: tasks[0].turn, thread: 'example' }], [], now, 'week')[0];
  assert.match(singular.punchline, /translate 1 word\./);
  assert.deepEqual(describeTask('Convierte esta tabla a JSON: a,b'), { kind: 'format_conversion', from: 'table', to: 'JSON' });
  assert.deepEqual(describeTask('Cambia la etiqueta de «Anterior» a «Guardar borrador».'), { kind: 'label_change', words: 2 });
  assert.deepEqual(describeTask('Extrae las fechas de esta lista: Lunes o martes por la tarde.'), { kind: 'field_extraction', subject: 'dates', words: 6 });
  assert.deepEqual(describeTask('Investigate the timeout: the log mentions an exception'), { kind: 'debugging', subject: 'timeout' });
  assert.deepEqual(describeTask('Review the patch: this test mentions a pull request'), { kind: 'code_review', subject: 'patch' });
  const workflow = findWorkflowTips(catalog, events, tasks, now, [])[0];
  assert.match(workflow.punchline, /3 words in English/);
  const { roast_headlines, ...legacy } = catalog;
  const migrated = validateCatalog({ ...legacy, schema_version: '2.0.0' });
  assert.match(findRoasts(migrated, events, tasks, [], now, 'week')[0].punchline, /through peer review/);
  const key = 'scientific_committee/1.2.1';
  const edited = validateCatalog({ ...catalog, roast_headlines: { ...roast_headlines, [key]: ['The turn recorded {tokens} tokens.'] } });
  assert.equal(findRoasts(edited, events, tasks, [], now, 'week')[0].punchline, 'The turn recorded 550 tokens.');
  assert.throws(() => validateCatalog({ ...catalog, roast_headlines: { [key]: ['{guessed_cost}'] } }), /placeholder/);
  assert.throws(() => validateCatalog({ ...catalog, roast_headlines: { missing: ['{tokens} tokens'] } }), /unknown template/);
});

test('task detector requires narrow requests with supplied input and skips ambiguous or sensitive work', () => {
  assert.equal(detectTask('Translate this phrase into French: See you tomorrow.'), 'short_translation');
  assert.equal(detectTask('Fix only the grammar: We was late.'), 'copy_edit');
  assert.equal(detectTask('Change the button label from "Save" to "Save draft".'), 'label_change');
  assert.equal(detectTask('Convert this CSV to JSON: name,age\nAvery,42'), 'format_conversion');
  assert.equal(detectTask('Summarize this note in one sentence: The workshop is now on Thursday and lunch is provided.'), 'short_summary');
  assert.equal(detectTask('Extract only headings from this text: Schedule and Agenda'), 'field_extraction');
  assert.equal(detectTask('Hola, ¿me podrías por favor investigar este error de importación?'), 'debugging');
  assert.equal(detectTask('Why does my desktop app crash when the export finishes?'), 'debugging');
  for (const prompt of [
    'Translation', 'Translate this into English', 'Translate to French: Check the medical dosage.',
    'Translate to French: See you tomorrow, and then write a legal contract.',
    'Research the production authentication issue.', 'Summarize this text in one sentence: https://example.test',
  ]) assert.equal(detectTask(prompt), null);
});

test('tariff guards reject unknown validity, billing and components', () => {
  const input = {
    model: 'gpt-6.2-astra', at: '2026-11-18', evaluatedOn: '2026-12-04', plan: 'business', speed: 'standard',
    unit: 'credits' as const, billingVerified: true, tokens: { input: 100_000, cached: 50_000, output: 1000 },
  };
  assert.equal(tariffScenario(catalog, input), null);
  const updated = structuredClone(catalog);
  const card = updated.rate_cards[0];
  Object.assign(card, { status: 'active', effective_from: '2026-11-01' });
  Object.assign(card.scope, { plan: 'business', account_applicability: 'verified', historical_use: 'verified', expires_at: '2026-12-31' });
  const validated = validateCatalog(updated);
  assert.equal(tariffScenario(validated, input), 11.5);
  assert.equal(tariffScenario(validated, { ...input, at: '2026-10-31' }), null);
  assert.equal(tariffScenario(validated, { ...input, evaluatedOn: '2027-01-01' }), null);
  assert.equal(tariffScenario(validated, { ...input, billingVerified: false }), null);
  assert.equal(tariffScenario(validated, { ...input, plan: 'plus' }), null);
  assert.equal(tariffScenario(validated, { ...input, unit: 'api' }), null);
  assert.equal(tariffScenario(validated, { ...input, tokens: { ...input.tokens, cached: null } }), null);
  updated.rate_cards.push({ ...card, version: '2.0.0' });
  assert.throws(() => validateCatalog(updated), /Overlapping rates/);
});

test('legacy catalog exports keep their policy records and use English roast copy', () => {
  const { roast_templates: templates, roast_headlines: _headlines, ...bundle } = structuredClone(catalog);
  const legacyTemplates = templates.map(template => ({
    ...template, punchline: 'Legacy fixture copy', fallback_without_quality_evaluation: 'Legacy fixture advice',
  }));
  const old = { ...bundle, schema_version: '1.0.0', roast_templates_es: legacyTemplates };
  const migrated = validateCatalog(old);
  assert.equal(migrated.schema_version, '2.1.0');
  assert.deepEqual(migrated.recommendation_rules, catalog.recommendation_rules);
  assert.deepEqual(migrated.rate_cards, catalog.rate_cards);
  assert.deepEqual(migrated.roast_templates, templates);
  assert.throws(() => validateCatalog({
    ...old, roast_templates_es: [...legacyTemplates, { ...legacyTemplates[0], id: 'custom-template' }],
  }), /Review custom templates in English/);
});

test('older manual quota readings keep their IDs and merge with the English default account', () => {
  const old = quotaFixture({ account: 'manual:Cuenta manual', name: 'Previous manual reading' });
  const explicit = quotaFixture({ id: 'named', account: 'manual:Personal profile' });
  const { quotas } = importMetadata({ version: 1, events: [], quotas: [old, explicit] });
  assert.equal(quotas[0].id, old.id);
  assert.equal(quotas[0].account, 'manual:default');
  assert.equal(quotas[0].name, 'Manual reading');
  assert.equal(quotas[1].account, explicit.account);
});

test('practical advice uses the recorded turn at ordinary effort and abstains on totals alone', async () => {
  const { findUsageTips, findWorkflowTips } = await import('../packages/domain/roast.ts');
  const { parseRollout } = await import('../packages/adapters/rollout.ts');
  const { taskRolloutFixture } = await import('../fixtures/synthetic/contracts.ts');
  const { events, tasks } = parseRollout(taskRolloutFixture(when, 'thread', 'Revisa este pull request y señala los errores.').text(), true);
  const ordinary = events.map(event => ({ ...event, effort: 'medium' }));
  const tips = findWorkflowTips(catalog, ordinary, tasks, when, []);
  assert.equal(tips[0].topic, 'Code review'); assert.equal(tips[0].thread, 'thread');
  assert.match(tips[0].observation, /550 tokens/);
  assert.equal(findWorkflowTips(catalog, ordinary, tasks.map(task => ({ ...task, turn: 'other' })), when, []).length, 0);
  assert.deepEqual(findUsageTips(catalog, ordinary, when, 3), []);
  assert.deepEqual(findUsageTips(catalog, ordinary.map(event => ({ ...event, origin: 'agents' })), when, 3), []);
  assert.deepEqual(findUsageTips(catalog, [], when, 3), []);
});

test('one weekly reading compares daily use against elapsed allowance and resets invalidate it', async () => {
  const { dailyPace, currentQuotaWindows } = await import('../packages/domain/analytics.ts');
  const weekly = quotaFixture({ provenance: 'provider_reported', used: 50, start: null, reset: when + 4 * DAY, duration: 10080, window: 'codex:secondary:10080' });
  const result = dailyPace(weekly, when)!;
  assert.equal(result.per, 'day'); assert.equal(result.reference, 100 / 7);
  assert.ok(Math.abs(result.comparison!.average! - 50 / 3) < 1e-8);
  assert.ok(Math.abs(result.comparison!.difference - (50 - 300 / 7)) < 1e-8);
  assert.equal(result.leftPerUnit, 12.5);
  assert.ok(dailyPace({ ...weekly, used: 20 }, when)!.comparison!.difference < 0);
  assert.equal(dailyPace({ ...weekly, semantics: 'sliding' }, when)!.comparison, null);
  const five = { ...weekly, window: 'codex:primary:300', duration: 300, reset: when + 2 * HOUR };
  assert.equal(dailyPace(five, when)!.per, 'hour');
  assert.equal(dailyPace({ ...weekly, reset: when }, when), null);
  const old = { ...five, at: when - HOUR };
  assert.deepEqual(currentQuotaWindows([old, weekly], when, when, 300_000), [weekly]);
  assert.deepEqual(currentQuotaWindows([weekly, five], when, when, 300_000), [five, weekly]);
  assert.deepEqual(currentQuotaWindows([weekly], when, when + HOUR, 300_000), []);
});

test('explicit agent lineage groups owned activity once and identifies the conversation behind the advice', async () => {
  const { conversationWeek } = await import('../fixtures/synthetic/contracts.ts');
  const { parseRollout } = await import('../packages/adapters/rollout.ts');
  const { conversationRoots } = await import('../packages/domain/conversations.ts');
  const { findUsageTips } = await import('../packages/domain/roast.ts');
  const sample = conversationWeek(when), files = sample.files.map(text => parseRollout(text, true, true));
  const events = files.flatMap(file => file.events), roots = conversationRoots(events, {});
  const [row] = rankings(events, 'thread', roots);
  assert.equal(roots.get('parcel-night'), sample.root);
  assert.equal(row.id, sample.root); assert.equal(row.threads.size, 3); assert.equal(row.tokens, 14080);
  const tip = findUsageTips(catalog, events, when, 5, roots).find(tip => tip.id === 'R13')!;
  assert.match(tip.observation, /2 linked agents accounted for 12,000 of this conversation’s 14,080/);
  assert.equal(roots.get(tip.thread), sample.root);
  assert.equal(parseRollout(sample.files[0], true, true, null).request, sample.opening);
  assert.equal(parseRollout(sample.files[0], true, true, 'synthetic-task-turn').request, sample.task);
});

test('cycle starts at a just-passed reset and respects an early renewal observed for this specific window', () => {
  const prior = quotaFixture({ at: when - HOUR, reset: when - 1000, start: null, used: 95, semantics: 'unknown' });
  assert.deepEqual(activityCycle(prior, when, 'UTC', null), { start: when - 1000, source: 'last_reset' });
  const old = quotaFixture({ at: when - 2 * HOUR, used: 90, reset: when + 4 * DAY, start: null });
  const renewed = quotaFixture({ at: when - HOUR, used: 3, reset: when + 5 * DAY, start: null });
  const current = { ...renewed, at: when, used: 12 };
  assert.deepEqual(activityCycle(current, when, 'UTC', null, false, true, [current, old, renewed]), { start: renewed.at, source: 'after_change' });
  assert.equal(activityCycle(current, when, 'UTC', null, false, true, [{ ...old, account: 'different' }, renewed]).start, current.reset! - 7 * DAY);
  const event = demoData(when, 'UTC').events[0];
  const straddles = { ...event, since: when - 2 * HOUR, at: when - 1000 };
  assert.equal(within([straddles], { start: when - HOUR, end: when }).length, 0);
});

test('batch advice uses the earlier task and counts only the follow-up, including across saved pages', async () => {
  const { resetConversations, taskRolloutFixture } = await import('../fixtures/synthetic/contracts.ts');
  const { parseRollout, selectRollouts } = await import('../packages/adapters/rollout.ts');
  const { findWorkflowTips, findUsageTips } = await import('../packages/domain/roast.ts');
  const at = Date.parse('2026-12-05T12:00:00Z'), sample = resetConversations(at);
  const pages = [sample.batch, sample.review].map(body => parseRollout(body, true, true));
  const [thread] = selectRollouts(pages);
  const findings = findWorkflowTips(catalog, thread.events, thread.tasks, at, []);
  const next = findings.find(row => row.priorTurn)!;
  assert.equal(next.count, 36040); assert.equal(next.turn, 'batch'); assert.equal(next.priorTurn, 'rubric');
  assert.match(next.punchline, /You typed 3 words[\s\S]*36,040 tokens/);
  assert.match(next.advice, /same conversation[\s\S]*mismatch[\s\S]*expected intent/);
  assert.doesNotMatch(next.advice, /handoff|files|fresh thread|lower effort/);
  assert.deepEqual(findUsageTips(catalog, thread.events, at, 5), []);
  const bare = parseRollout(taskRolloutFixture(at, 'unrelated', 'Another batch.').text(), true);
  assert.deepEqual(findWorkflowTips(catalog, bare.events, bare.tasks, at, []), []);
  const conflicting = [...thread.tasks, { ...thread.tasks.find(t => t.turn === 'batch')!, priorTurn: 'other' }];
  assert.equal(findWorkflowTips(catalog, thread.events, conflicting, at, []).some(row => row.priorTurn), false);
});
