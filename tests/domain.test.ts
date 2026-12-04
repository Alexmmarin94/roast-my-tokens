import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculatePace, DAY, estimatePace, HOUR, latestWindows, periodInterval, quotaSegment, rankings, tokenBuckets, within } from '../packages/domain/analytics.ts';
import { catalog, tariffScenario, validateCatalog } from '../packages/policies/catalog.ts';
import { findRoasts } from '../packages/domain/roast.ts';
import { importMetadata, totalTokens } from '../packages/domain/data.ts';
import { demoAvailability, demoData } from '../fixtures/synthetic/demo.ts';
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
  assert.equal(rankings(rows, 'thread').length, 6);
  assert.equal(rankings(rows, 'model').reduce((sum, group) => sum + group.tokens, 0), rows.reduce((sum, row) => sum + totalTokens(row), 0));
  assert.equal(rows.filter(row => row.origin === 'agents').length, 1);
  assert.ok(rows.some(row => row.parent && row.origin === 'agents'));
  assert.ok(rankings(data.events, 'model')[0].tokens > rankings(rows, 'model')[0].tokens);
});

test('roast uses supported effort controls and abstains without availability or enough sessions', () => {
  const data = demoData(when, 'Europe/Madrid');
  const results = findRoasts(catalog, data.events, demoAvailability, when);
  assert.equal(results.length, 1);
  assert.equal(results[0].alternative, 'medium');
  assert.equal(results[0].threads, 3);
  assert.ok(results[0].evidence.length > 3);
  assert.equal(findRoasts(catalog, data.events, [], when).length, 0);
  assert.equal(findRoasts(catalog, data.events.filter(row => row.thread === 'demo-0'), demoAvailability, when).length, 0);
  const updated = structuredClone(catalog);
  updated.recommendation_rules.find(rule => rule.id === 'R07')!.minimum_sessions = 4;
  assert.equal(findRoasts(validateCatalog(updated), data.events, demoAvailability, when).length, 0);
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
  const { roast_templates: templates, ...bundle } = structuredClone(catalog);
  const legacyTemplates = templates.map(template => ({
    ...template, punchline: 'Legacy fixture copy', fallback_without_quality_evaluation: 'Legacy fixture advice',
  }));
  const old = { ...bundle, schema_version: '1.0.0', roast_templates_es: legacyTemplates };
  const migrated = validateCatalog(old);
  assert.equal(migrated.schema_version, '2.0.0');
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
