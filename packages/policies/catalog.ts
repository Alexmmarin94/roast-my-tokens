import { z } from 'zod';
import { taskKind } from '../domain/tasks.ts';
import { validHeadline } from '../domain/headlines.ts';
import manifest from '../../config/manifest.json' with { type: 'json' };
import models from '../../config/models.json' with { type: 'json' };
import credits from '../../config/rate-cards.json' with { type: 'json' };
import api from '../../config/api-rate-cards.json' with { type: 'json' };
import quotas from '../../config/quota-policies.json' with { type: 'json' };
import recommendations from '../../config/recommendation-rules.json' with { type: 'json' };
import templates from '../../config/roast-templates.json' with { type: 'json' };
import headlines from '../../config/roast-headlines.json' with { type: 'json' };
import sources from '../../config/sources.json' with { type: 'json' };

const id = z.string().regex(/^[A-Za-z0-9._-]+$/);
const version = z.string().regex(/^\d+\.\d+\.\d+$/);
const date = z.iso.date();
const record = z.object({
  id, version, status: z.enum(['reference_only', 'requires_verification', 'candidate_requires_detector_validation', 'draft', 'active', 'retired']),
  source_ids: z.array(id), verified_at: date, effective_from: date.nullable(), effective_to: date.nullable(),
  scope: z.union([z.string().min(1), z.record(z.string(), z.unknown())]),
});
const model = record.extend({
  display_name: z.string().min(1), chat_aliases: z.array(z.string()),
  supported_reasoning_levels: z.array(z.string()).nullable(), supported_speeds_for_account: z.array(z.string()).nullable(),
  subscription_quota_weight: z.null(),
});
const rate = z.object({ model_id: id, uncached_input: z.number().nonnegative(), cached_read: z.number().nonnegative(), output: z.number().nonnegative() });
const rateCard = record.extend({
  scope: z.object({
    experience: z.literal('codex'), billing_context: z.enum(['eligible_credit_billed_usage', 'openai_api']),
    account_applicability: z.enum(['requires_verification', 'verified']), speed: id,
    unit: z.enum(['credits_per_million_tokens', 'usd_per_million_tokens']),
    historical_use: z.enum(['blocked_until_effective_dates_are_verified', 'verified']),
    plan: z.string().optional(), expires_at: date.optional(),
  }),
  token_categories: z.literal('uncached_input_cached_read_and_output_must_be_disjoint'),
  separate_cache_write_charge: z.literal(false), rates: z.array(rate).min(1),
});
const rule = record.extend({
  required_evidence: z.array(id).min(1), exclude_if: z.array(id), alternative_strategy: id,
  quality_claim_without_evaluation: z.literal('not_evaluated'),
  quantitative_comparison_requires: z.array(id), roast_template_id: id,
  minimum_sessions: z.number().int().positive().optional(), minimum_token_share: z.number().min(0).max(1).optional(),
  high_efforts: z.array(id).min(1).optional(), alternative_efforts: z.array(id).min(1).optional(),
  pattern: z.enum(['repeated_input', 'visible_output', 'reasoning', 'baseline', 'agent_branches']).optional(),
  minimum_agents: z.number().int().positive().optional(), minimum_records: z.number().int().positive().optional(), minimum_tokens: z.number().int().positive().optional(),
  lighter_models: z.record(id, z.array(id).min(1)).optional(),
});
const template = record.extend({
  rationale: z.string().min(1).optional(), punchline: z.string(), spicy_punchline: z.string().optional(), fallback_without_quality_evaluation: z.string(),
  workflow_kind: taskKind.optional(), prior_kind: taskKind.optional(), task_kind: taskKind.optional(), task_label: z.string().min(1).optional(),
});
const bundleSchema = z.object({
  schema_version: z.literal('2.1.0'), bundle_id: id, bundle_version: version,
  app_defaults: z.object({
    timezone: z.string(), reserve_percentage_points: z.number().min(0).max(100),
    stale_after_seconds: z.number().positive(), pace_lookback_hours: z.number().positive(),
    pace_minimum_snapshots: z.number().int().min(3), pace_minimum_coverage_hours: z.number().positive(),
    pace_low_confidence_below_hours: z.number().positive(), metadata_retention_days: z.number().int().positive(),
    persist_conversation_content: z.literal(false), external_llm_enabled: z.literal(false),
    roast_intensity: z.enum(['gentle', 'spicy']).optional(), product_defaults_are_provider_facts: z.literal(false),
  }),
  models: z.array(model), rate_cards: z.array(rateCard), api_rate_cards: z.array(rateCard),
  quota_policies: z.array(record.extend({
    shared_pool_members: z.array(id).nullable(), window_semantics: z.string().nullable(), window_duration_seconds: z.number().positive().nullable(),
    reset_at: z.iso.datetime().nullable(), allowance_capacity: z.number().positive().nullable(), model_weights: z.null(),
  })),
  recommendation_rules: z.array(rule), roast_templates: z.array(template),
  roast_headlines: z.record(z.string(), z.array(z.string().min(1).max(500).refine(validHeadline, 'Unknown or malformed headline placeholder.')).min(1)),
  sources: z.array(z.object({ id, url: z.url({ protocol: /^https$/ }), verified_at: date, scope: z.string().min(1) })),
}).strict();

const legacyBundleSchema = bundleSchema.omit({ schema_version: true, roast_templates: true, roast_headlines: true }).extend({
  schema_version: z.literal('1.0.0'), roast_templates_es: z.array(template),
});

export type Catalog = z.infer<typeof bundleSchema>;

function parseBundle(input: unknown): Catalog {
  if (input && typeof input === 'object' && 'schema_version' in input && input.schema_version === '2.0.0') {
    return bundleSchema.parse({ ...input, schema_version: '2.1.0', roast_headlines: {} });
  }
  if (!input || typeof input !== 'object' || !('schema_version' in input) || input.schema_version !== '1.0.0') {
    return bundleSchema.parse(input);
  }
  const { roast_templates_es: previous, ...legacy } = legacyBundleSchema.parse(input);
  const english = previous.map(({ spicy_punchline: _previousSpicy, ...entry }) => {
    const current = templates.find(template => template.id === entry.id && template.version === entry.version)
      ?? templates.find(template => template.id === entry.id);
    if (!current) throw new Error('Review custom templates in English before importing a legacy catalog.');
    return { ...entry, punchline: current.punchline,
      fallback_without_quality_evaluation: current.fallback_without_quality_evaluation };
  });
  return bundleSchema.parse({ ...legacy, schema_version: '2.1.0', roast_templates: english, roast_headlines: {} });
}

function checkUnique<T>(rows: T[], key: (row: T) => string) {
  if (new Set(rows.map(key)).size !== rows.length) throw new Error('Duplicate policy identifiers or versions.');
}

export function validateCatalog(input: unknown): Catalog {
  const bundle = parseBundle(input);
  const templateKeys = new Set(bundle.roast_templates.map(item => item.id + '/' + item.version));
  if (Object.keys(bundle.roast_headlines).some(key => !templateKeys.has(key))) throw new Error('Headline refers to an unknown template version.');
  new Intl.DateTimeFormat('en', { timeZone: bundle.app_defaults.timezone });
  checkUnique(bundle.sources, (source) => source.id);
  for (const group of [bundle.models, bundle.rate_cards, bundle.api_rate_cards, bundle.quota_policies, bundle.recommendation_rules, bundle.roast_templates]) {
    checkUnique(group as z.infer<typeof record>[], (entry) => entry.id + '/' + entry.version);
    for (const entry of group) {
      if (entry.source_ids.some((source) => !bundle.sources.some(item => item.id === source))) throw new Error('Unknown policy source.');
      if (entry.effective_from && entry.effective_to && entry.effective_from >= entry.effective_to) throw new Error('Invalid policy dates.');
      if (entry.status === 'active' && (!entry.effective_from || !entry.source_ids.length)) throw new Error('Active policies require sources and effective dates.');
    }
  }
  for (const candidate of bundle.recommendation_rules) {
    if (!bundle.roast_templates.some(item => item.id === candidate.roast_template_id)) throw new Error('Unknown roast template.');
    if (candidate.status !== 'active') continue;
    const lowerEffort = candidate.high_efforts && candidate.alternative_efforts
      && !candidate.alternative_efforts.some(effort => candidate.high_efforts?.includes(effort));
    const taskRule = candidate.id === 'R01' && candidate.alternative_strategy === 'select_available_lower_effort_or_lighter_configuration'
      && candidate.required_evidence.slice().sort().join() === 'actual_model_or_effort,candidate_configuration,sufficient_context,task_content'
      && bundle.roast_templates.some(item => item.task_kind && item.task_label && item.status === 'active');
    const historicalRule = candidate.id === 'R07' && candidate.alternative_strategy === 'same_model_lower_effort_for_low_risk_tasks'
      && candidate.minimum_sessions && candidate.minimum_token_share != null
      && candidate.required_evidence.slice().sort().join() === 'minimum_sessions,minimum_token_share,recorded_high_effort,same_model_lower_effort_available';
    const usageRule = candidate.pattern && candidate.minimum_records && candidate.minimum_tokens
      && candidate.alternative_strategy === 'suggest_workflow_experiment'
      && candidate.required_evidence.join() === 'observed_token_components';
    const workflowRule = candidate.id === 'R12' && candidate.alternative_strategy === 'suggest_task_workflow'
      && candidate.required_evidence.slice().sort().join() === 'matching_turn_usage,task_content';
    if (!workflowRule && !usageRule && (!lowerEffort || (!taskRule && !historicalRule))) throw new Error('Unsupported active rule or evidence requirements.');
  }

  const datedRates: { scope: string; from: string; to: string }[] = [];
  for (const [cards, unit] of [[bundle.rate_cards, 'credits_per_million_tokens'], [bundle.api_rate_cards, 'usd_per_million_tokens']] as const) {
    for (const card of cards) {
      if (card.scope.unit !== unit || (unit === 'usd_per_million_tokens') !== (card.scope.billing_context === 'openai_api')) throw new Error('Incompatible rate ledger.');
      checkUnique(card.rates, rate => rate.model_id);
      if (card.rates.some(rate => !bundle.models.some(entry => entry.id === rate.model_id))) throw new Error('Rate refers to an unknown model.');
      if (!['active', 'retired'].includes(card.status)) continue;
      if (!card.effective_from || !card.scope.expires_at || card.scope.expires_at <= card.effective_from
        || card.scope.account_applicability !== 'verified' || card.scope.historical_use !== 'verified') throw new Error('Applicable rates require verified scope, dates and expiry.');
      for (const rate of card.rates) {
        const scope = [unit, card.scope.billing_context, card.scope.plan ?? '*', card.scope.speed, rate.model_id].join('/');
        const entry = { scope, from: card.effective_from, to: card.effective_to ?? '9999-12-31' };
        if (datedRates.some(other => other.scope === scope && entry.from < other.to && other.from < entry.to)) throw new Error('Overlapping rates for the same scope.');
        datedRates.push(entry);
      }
    }
  }
  return bundle;
}

export const catalog = validateCatalog({
  ...manifest, models, rate_cards: credits, api_rate_cards: api, quota_policies: quotas,
  recommendation_rules: recommendations, roast_templates: templates, roast_headlines: headlines, sources,
});

export function modelName(bundle: Catalog, id: string | null, observedAt: number, fallback?: string) {
  if (!id) return 'Unknown model';
  const date = new Date(observedAt).toISOString().slice(0, 10);
  return bundle.models.filter(model => model.id === id && (!model.effective_from || model.effective_from <= date)
    && (!model.effective_to || date < model.effective_to))
    .sort((a, b) => (b.effective_from ?? '').localeCompare(a.effective_from ?? '') || b.version.localeCompare(a.version, 'en', { numeric: true }))[0]?.display_name ?? fallback ?? id;
}

export function tariffScenario(bundle: Catalog, input: {
  model: string; at: string; evaluatedOn: string; plan: string; speed: string; unit: 'credits' | 'api';
  billingVerified: boolean; tokens: { input: number; cached: number | null; output: number };
}) {
  if (!input.billingVerified || input.tokens.cached == null || input.tokens.cached < 0 || input.tokens.cached > input.tokens.input) return null;
  const cards = input.unit === 'credits' ? bundle.rate_cards : bundle.api_rate_cards;
  const selected = cards.filter(card => (card.status === 'active' || card.status === 'retired') && card.effective_from
    && card.effective_from <= input.at && (!card.effective_to || input.at < card.effective_to) && card.scope.expires_at
    && input.evaluatedOn < card.scope.expires_at && card.scope.speed === input.speed
    && (!card.scope.plan || card.scope.plan === input.plan) && card.rates.some(rate => rate.model_id === input.model))
    .sort((a, b) => Number(Boolean(b.scope.plan)) - Number(Boolean(a.scope.plan)))[0];
  const rate = selected?.rates.find(rate => rate.model_id === input.model);
  if (!rate) return null;
  return ((input.tokens.input - input.tokens.cached) * rate.uncached_input + input.tokens.cached * rate.cached_read
    + input.tokens.output * rate.output) / 1_000_000;
}
