import { z } from 'zod';

const unix = z.number().int().min(0).max(253402300799999);
const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const identifier = z.string().min(1).max(360);
export const experience = z.enum(['chat', 'work', 'codex', 'agents', 'unattributed']);
export const usageSchema = z.object({
  id: identifier, at: unix, thread: identifier, turn: identifier.nullable().optional(), origin: experience, model: identifier.nullable(),
  effort: identifier.nullable(), speed: identifier.nullable(), parent: identifier.nullable(),
  tokens: z.object({ input: count, cached: count.nullable(), output: count, reasoning: count.nullable() }).refine(
    ({ input, cached, output, reasoning }) => (cached ?? 0) <= input && (reasoning ?? 0) <= output && Number.isSafeInteger(input + output)),
  title: z.string().max(120).optional(),
  provenance: z.enum(['locally_observed', 'synthetic']),
  account: identifier.nullable(),
  method: z.enum(['response', 'cumulative_delta', 'synthetic']),
  counter: z.object({ input: count, output: count }).optional(),
  openingSnapshot: z.literal(true).optional(),
  // A legacy difference without a matching per-request reading spans two observations.
  since: unix.optional(),
});
export const quotaSchema = z.object({
  id: identifier, at: unix, account: identifier, window: identifier, name: z.string().max(120),
  used: z.number().nonnegative(), duration: z.number().int().positive().max(60 * 24 * 366).nullable(),
  reset: unix.nullable(), start: unix.nullable(), semantics: z.enum(['fixed', 'unknown', 'sliding']),
  provenance: z.enum(['provider_reported', 'user_entered', 'synthetic']), source: z.literal('session_log').optional(),
}).refine(row => (row.provenance === 'provider_reported' || row.used <= 100)
  && (!row.source || (row.provenance === 'provider_reported' && row.account === 'session:unattributed')));
export const availabilitySchema = z.object({
  id: identifier, name: z.string().min(1).max(120), efforts: z.array(identifier).max(30),
});
export const datasetSchema = z.object({
  version: z.literal(1),
  events: z.array(usageSchema),
  quotas: z.array(quotaSchema),
});
export type UsageEvent = z.infer<typeof usageSchema>;
export type Quota = z.infer<typeof quotaSchema>;
export type Dataset = z.infer<typeof datasetSchema>;
export type Experience = z.infer<typeof experience>;
export type Availability = z.infer<typeof availabilitySchema>;
export const emptyData: Dataset = { version: 1, events: [], quotas: [] };
export const totalTokens = ({ tokens }: UsageEvent) => tokens.input + tokens.output;

export function mergeData(base: Dataset, incoming: Dataset): Dataset {
  const events = new Map(base.events.map(event => [event.id, event]));
  const quotas = new Map(base.quotas.map(quota => [quota.id, quota]));
  for (const event of incoming.events) events.set(event.id, event);
  for (const quota of incoming.quotas) quotas.set(quota.id, quota);
  return { version: 1, events: [...events.values()], quotas: [...quotas.values()] };
}

export function importMetadata(input: unknown): Dataset {
  const data = datasetSchema.parse(input);
  if (data.events.some(event => event.provenance === 'synthetic') || data.quotas.some(quota => quota.provenance === 'synthetic')) {
    throw new Error('Demo snapshots belong to demo mode.');
  }
  return {
    ...data,
    events: data.events.map(({ title: _title, ...event }) => event),
    quotas: data.quotas.map(reading => reading.provenance === 'user_entered' ? {
      ...reading,
      name: 'Manual reading',
      account: reading.account === 'manual:Cuenta manual' ? 'manual:default' : reading.account,
    } : reading),
  };
}
