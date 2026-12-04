import { Temporal } from '@js-temporal/polyfill';
import type { Catalog } from '../policies/catalog.ts';
import { totalTokens } from './data.ts';
import type { Experience, Quota, UsageEvent } from './data.ts';

export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
export type Period = 'today' | 'week' | 'month' | 'cycle';
export type Interval = { start: number; end: number };
export const periods: { id: Period; label: string; detail: string }[] = [
  { id: 'today', label: 'Hoy', detail: 'Desde medianoche' },
  { id: 'week', label: '7 días', detail: 'Últimos 7 días' },
  { id: 'month', label: '30 días', detail: 'Últimos 30 días' },
  { id: 'cycle', label: 'Ciclo', detail: 'Ciclo activo' },
];

export function periodInterval(period: Period, now: number, zone: string, cycleStart: number | null): Interval | null {
  if (period === 'cycle') return cycleStart != null && cycleStart <= now ? { start: cycleStart, end: now } : null;
  const local = Temporal.Instant.fromEpochMilliseconds(now).toZonedDateTimeISO(zone).startOfDay();
  const days = period === 'week' ? 6 : period === 'month' ? 29 : 0;
  return { start: local.subtract({ days }).epochMilliseconds, end: now };
}

export function within<T extends { at: number }>(rows: T[], interval: Interval | null) {
  return interval ? rows.filter(row => row.at >= interval.start && row.at < interval.end) : [];
}

export function tokenBuckets(events: UsageEvent[], interval: Interval | null, period: Period, zone: string, complete = false) {
  if (!interval) return [];
  let cursor = Temporal.Instant.fromEpochMilliseconds(interval.start).toZonedDateTimeISO(zone);
  const step = period === 'today' ? { hours: 1 } : { days: 1 };
  const buckets: { start: number; end: number; value: number | null }[] = [];
  while (cursor.epochMilliseconds < interval.end) {
    const next = cursor.add(step);
    buckets.push({ start: cursor.epochMilliseconds, end: Math.min(next.epochMilliseconds, interval.end), value: complete ? 0 : null });
    cursor = next;
  }
  const sorted = within(events, interval).sort((a, b) => a.at - b.at);
  let index = 0;
  for (const bucket of buckets) {
    while (index < sorted.length && sorted[index].at < bucket.end) {
      bucket.value = (bucket.value ?? 0) + totalTokens(sorted[index++]);
    }
  }
  return buckets;
}

export function rankings(events: UsageEvent[], groupBy: 'model' | 'thread') {
  const groups = new Map<string, {
    id: string; model: string | null; title?: string; tokens: number; count: number; origins: Set<Experience>;
    effort: Map<string, number>; speed: Map<string, number>; models: Set<string>; parent: string | null; observedAt: number;
  }>();
  for (const event of events) {
    const key = groupBy === 'model' ? event.model ?? 'unknown-model' : event.thread;
    let group = groups.get(key);
    if (!group) {
      group = { id: key, model: event.model, title: event.title, tokens: 0, count: 0, origins: new Set(),
        effort: new Map(), speed: new Map(), models: new Set(), parent: event.parent, observedAt: event.at };
      groups.set(key, group);
    }
    const tokens = totalTokens(event);
    group.tokens += tokens;
    group.count++;
    group.observedAt = Math.max(group.observedAt, event.at);
    group.origins.add(event.origin);
    if (event.model) group.models.add(event.model);
    group.effort.set(event.effort ?? 'Desconocido', (group.effort.get(event.effort ?? 'Desconocido') ?? 0) + tokens);
    group.speed.set(event.speed ?? 'Desconocida', (group.speed.get(event.speed ?? 'Desconocida') ?? 0) + tokens);
  }
  return [...groups.values()].sort((a, b) => b.tokens - a.tokens || a.id.localeCompare(b.id));
}

export function latestWindows(quotas: Quota[]) {
  const windows = new Map<string, Quota>();
  for (const quota of quotas) {
    const current = windows.get(quota.window);
    if (!current || quota.at > current.at) windows.set(quota.window, quota);
  }
  return [...windows.values()].sort((a, b) => Number(b.duration === 10080) - Number(a.duration === 10080) || (b.duration ?? 0) - (a.duration ?? 0));
}

export function quotaSegment(quotas: Quota[], latest: Quota) {
  const rows = quotas.filter(q => q.window === latest.window && q.account === latest.account && q.at <= latest.at
    && q.provenance === latest.provenance).sort((a, b) => a.at - b.at);
  let start = rows.length - 1;
  for (; start > 0; start--) {
    const current = rows[start];
    const previous = rows[start - 1];
    if (previous.at === current.at || previous.reset !== current.reset || previous.duration !== current.duration
      || previous.start !== current.start || previous.semantics !== current.semantics || previous.used > current.used) break;
  }
  return rows.slice(Math.max(0, start));
}

export function calculatePace(used: number, hours: number, rate: number, reserve: number) {
  if (hours <= 0 || rate < 0) return null;
  const safeRate = Math.max(0, 100 - used - reserve) / hours;
  return { safeRate, projected: used + rate * hours, adjustment: rate > 0 ? safeRate / rate - 1 : null,
    exhaustionHours: rate > 0 ? (100 - used) / rate : null };
}

export function estimatePace(rows: Quota[], now: number, defaults: Catalog['app_defaults'], reserve: number) {
  const last = rows.at(-1);
  if (!last || !last.reset || last.reset <= now || last.semantics !== 'fixed'
    || now - last.at > defaults.stale_after_seconds * 1000) return null;
  const cutoff = last.at - defaults.pace_lookback_hours * HOUR;
  const maxGap = last.provenance === 'user_entered' ? HOUR : 5 * 60_000;
  let index = rows.length - 1;
  while (index > 0 && rows[index - 1].at >= cutoff && rows[index].at - rows[index - 1].at <= maxGap) index--;
  const observed = rows.slice(index);
  const coverage = (last.at - observed[0].at) / HOUR;
  if (observed.length < defaults.pace_minimum_snapshots || coverage < defaults.pace_minimum_coverage_hours) return null;
  const rate = (last.used - observed[0].used) / coverage;
  const outcome = calculatePace(last.used, (last.reset - now) / HOUR, rate, reserve);
  return outcome && { ...outcome, coverage, rate, lowConfidence: coverage < defaults.pace_low_confidence_below_hours };
}
