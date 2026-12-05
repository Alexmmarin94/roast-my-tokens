import { quotaSchema } from '../domain/data.ts';
import type { Quota } from '../domain/data.ts';

type Row = Record<string, unknown>;
const object = (value: unknown): Row => value && typeof value === 'object' ? value as Row : {};
const label = (value: unknown) => typeof value === 'string' && value.length <= 120 ? value : null;

export function parseRateLimits(value: unknown, account: string, at: number): Quota[] {
  const data = object(value), legacy = object(data.rateLimits);
  const buckets = Object.entries(object(data.rateLimitsByLimitId));
  const canonical = label(legacy.limitId) || 'codex';
  if (data.rateLimits && !buckets.some(([id, raw]) => (label(object(raw).limitId) || id) === canonical)) {
    buckets.unshift([canonical, legacy]);
  }
  return buckets.flatMap(([id, raw]) => readBucket(raw, id, account, at, false));
}

export const logAccount = 'session:unattributed';
export function sessionLimits(raw: unknown, at: number) {
  return readBucket(raw, 'codex', logAccount, at, true);
}

function readBucket(raw: unknown, fallback: string, account: string, at: number, log: boolean) {
  const bucket = object(raw);
  const id = label(log ? bucket.limit_id : bucket.limitId) || fallback;
  const rows: Quota[] = [];
  for (const slot of ['primary', 'secondary']) {
    const window = object(bucket[slot]);
    const duration = (log ? window.window_minutes : window.windowDurationMins) ?? null;
    const seconds = log ? window.resets_at : window.resetsAt;
    const windowId = `${id}:${slot}:${duration ?? 'unknown'}`;
    const sample = quotaSchema.safeParse({ id: `${account}:${windowId}:${at}`, at, account, window: windowId,
      name: label(log ? bucket.limit_name : bucket.limitName) || (id === 'codex' ? 'Codex' : id),
      used: log ? window.used_percent : window.usedPercent, duration, reset: typeof seconds === 'number' ? seconds * 1000 : null,
      start: null, semantics: 'unknown', provenance: 'provider_reported', ...(log ? { source: 'session_log' } : {}) });
    if (sample.success) rows.push(sample.data);
  }
  return rows;
}
