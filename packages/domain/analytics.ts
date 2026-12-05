import { Temporal } from '@js-temporal/polyfill';
import type { Catalog } from '../policies/catalog.ts';
import { totalTokens } from './data.ts';
import type { Experience, Quota, UsageEvent } from './data.ts';

export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
export type Period = 'today' | 'week' | 'month' | 'cycle';
export type Interval = { start: number; end: number };
export type BucketUnit = 'hour' | 'day' | 'month';
export type ActivityCycle = { start: number; source: 'recorded' | 'fixed' | 'estimated' | 'rolling' | 'custom' | 'recent' | 'last_reset' | 'after_change' };
export const periods: { id: Period; label: string; detail: string }[] = [
  { id: 'today', label: 'Today', detail: 'Since midnight' },
  { id: 'week', label: '7 days', detail: 'Last 7 days' },
  { id: 'month', label: '30 days', detail: 'Last 30 days' },
  { id: 'cycle', label: 'Cycle', detail: 'Current cycle' },
];

export function periodInterval(period: Period, now: number, zone: string, cycleStart: number | null): Interval | null {
  if (period === 'cycle') return cycleStart != null && cycleStart <= now ? { start: cycleStart, end: now } : null;
  const local = Temporal.Instant.fromEpochMilliseconds(now).toZonedDateTimeISO(zone).startOfDay();
  const days = period === 'week' ? 6 : period === 'month' ? 29 : 0;
  return { start: local.subtract({ days }).epochMilliseconds, end: now };
}

export function within<T extends { at: number; since?: number }>(rows: T[], interval: Interval | null) {
  return interval ? rows.filter(row => row.at >= interval.start && row.at < interval.end && (row.since == null || row.since >= interval.start)) : [];
}

// A chart range is independent of quota semantics and never enables a forecast.
export function activityCycle(reading: Quota | undefined, now: number, zone: string, customStart: number | null,
  confirmedFixed = false, currentReading = false, history: Quota[] = []): ActivityCycle {
  if (customStart != null && Number.isSafeInteger(customStart) && customStart >= 0 && customStart <= now) {
    return { start: customStart, source: 'custom' };
  }
  if (reading && reading.at <= now + 5_000) {
    const duration = reading.duration == null ? null : reading.duration * 60_000;
    const active = reading.reset != null ? reading.reset > now : currentReading;
    if (active && reading.semantics === 'sliding' && duration != null) return { start: Math.max(0, now - duration), source: 'rolling' };
    if (active && reading.start != null && reading.start <= Math.min(now, reading.at)) return { start: reading.start, source: 'recorded' };
    if (!active && reading.reset != null && duration && reading.semantics !== 'sliding' && reading.at < reading.reset
      && reading.reset <= now && now < reading.reset + duration) return { start: reading.reset, source: 'last_reset' };
    if (active && reading.reset != null && duration != null) {
      const start = reading.reset - duration;
      const prior = history.filter(row => row.account === reading.account && row.window === reading.window && row.source === reading.source
        && row.duration === reading.duration && row.provenance === reading.provenance && row.at < reading.at && row.reset != null)
        .sort((a, b) => b.at - a.at);
      let first = reading;
      for (const previous of prior) {
        if (previous.reset === reading.reset) { first = previous; continue; }
        if (previous.reset! > previous.at && previous.reset! <= first.at && previous.reset! > start) {
          return { start: previous.reset!, source: 'last_reset' };
        }
        if (previous.used > first.used && previous.at >= start) return { start: first.at, source: 'after_change' };
        break;
      }
      if (start >= 0 && start <= Math.min(now, reading.at + 5_000)) {
        return { start, source: confirmedFixed || reading.semantics === 'fixed' ? 'fixed' : 'estimated' };
      }
    }
  }
  return { start: periodInterval('week', now, zone, null)!.start, source: 'recent' };
}

export function activityBucketUnit(period: Period, cycle: ActivityCycle, reading: Quota | undefined, now: number): BucketUnit {
  if (period === 'today') return 'hour';
  if (period !== 'cycle' || cycle.source === 'recent') return 'day';
  const span = now - cycle.start;
  if (span > 93 * DAY) return 'month';
  const windowMinutes = reading?.duration;
  if (span < DAY && (cycle.source === 'custom' || (windowMinutes != null && windowMinutes < 1440))) return 'hour';
  return 'day';
}

export function tokenBuckets(events: UsageEvent[], interval: Interval | null, period: Period, zone: string, complete = false,
  { unit = period === 'today' ? 'hour' : 'day', include }: { unit?: BucketUnit; include?: (event: UsageEvent) => boolean } = {}) {
  if (!interval) return [];
  let cursor = Temporal.Instant.fromEpochMilliseconds(interval.start).toZonedDateTimeISO(zone);
  const buckets: { start: number; end: number; value: number | null }[] = [];
  while (cursor.epochMilliseconds < interval.end) {
    const midnight = cursor.startOfDay();
    let next = unit === 'month' ? midnight.with({ day: 1 }).add({ months: 1 }).startOfDay() : midnight.add({ days: 1 }).startOfDay();
    if (unit === 'hour') {
      // Elapsed hours progress through repeated and half-hour daylight-saving transitions.
      const elapsedHours = Math.floor((cursor.epochMilliseconds - midnight.epochMilliseconds) / HOUR);
      const hourEnd = midnight.add({ hours: elapsedHours + 1 });
      if (hourEnd.epochMilliseconds < next.epochMilliseconds) next = hourEnd;
    }
    buckets.push({ start: cursor.epochMilliseconds, end: Math.min(next.epochMilliseconds, interval.end), value: complete ? 0 : null });
    cursor = next;
  }
  const sorted = within(events, interval).sort((a, b) => a.at - b.at);
  let index = 0;
  for (const bucket of buckets) {
    while (index < sorted.length && sorted[index].at < bucket.end) {
      const event = sorted[index++];
      if (event.since != null && event.since < bucket.start) continue;
      bucket.value = (bucket.value ?? 0) + (!include || include(event) ? totalTokens(event) : 0);
    }
  }
  return buckets;
}

export function rankings(events: UsageEvent[], groupBy: 'model' | 'thread', roots = new Map<string, string>()) {
  const groups = new Map<string, {
    id: string; model: string | null; title?: string; tokens: number; count: number; origins: Set<Experience>;
    effort: Map<string, number>; speed: Map<string, number>; models: Set<string>; parent: string | null; observedAt: number; firstAt: number; threads: Map<string, number>;
  }>();
  for (const event of events) {
    if (!totalTokens(event)) continue;
    const key = groupBy === 'model' ? event.model ?? 'unknown-model' : roots.get(event.thread) ?? event.thread;
    let group = groups.get(key);
    if (!group) {
      group = { id: key, model: event.model, title: event.title, tokens: 0, count: 0, origins: new Set(),
        effort: new Map(), speed: new Map(), models: new Set(), parent: event.parent, observedAt: event.at, firstAt: event.at, threads: new Map() };
      groups.set(key, group);
    }
    const tokens = totalTokens(event);
    group.tokens += tokens;
    group.threads.set(event.thread, (group.threads.get(event.thread) ?? 0) + tokens);
    group.count++;
    group.observedAt = Math.max(group.observedAt, event.at);
    group.firstAt = Math.min(group.firstAt, event.at);
    group.origins.add(event.origin);
    if (event.model) group.models.add(event.model);
    group.effort.set(event.effort ?? 'Unknown', (group.effort.get(event.effort ?? 'Unknown') ?? 0) + tokens);
    group.speed.set(event.speed ?? 'Unknown', (group.speed.get(event.speed ?? 'Unknown') ?? 0) + tokens);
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

// A successful account response describes its own set of windows. Older windows may have disappeared.
export function currentQuotaWindows(readings: Quota[], checkedAt: number | null, now: number, maxAge: number, demo = false) {
  if (!demo && (checkedAt == null || checkedAt > now + 5_000 || now - checkedAt > maxAge)) return [];
  return latestWindows(readings.filter(row => (demo ? row.provenance === 'synthetic'
    : row.provenance === 'provider_reported' && !row.source && row.at === checkedAt)
    && (row.reset == null || row.reset > now))).sort((a, b) => {
    const priority = (row: Quota) => (row.window.startsWith('codex:') || demo ? 0 : 10) + (row.duration === 300 ? 0 : row.duration === 10080 ? 1 : 2);
    return priority(a) - priority(b) || a.name.localeCompare(b.name) || a.window.localeCompare(b.window);
  });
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

// An even-use comparison uses the reported reset and duration as a reference interval.
// It does not need a history of snapshots or assert that the provider refills continuously.
export function dailyPace(reading: Quota, now: number) {
  if (!reading.reset || reading.reset <= now || reading.at > now + 5_000) return null;
  const start = reading.start ?? (reading.duration ? reading.reset - reading.duration * 60_000 : null);
  if (start == null || start >= reading.reset) return null;
  const span = reading.reset - start;
  const unit = span < DAY ? HOUR : DAY;
  const per = unit === HOUR ? 'hour' : 'day';
  const reference = 100 * unit / span;
  const leftPerUnit = Math.max(0, 100 - reading.used) * unit / (reading.reset - now);
  const elapsed = reading.at - start;
  if (elapsed < 0 || reading.at >= reading.reset || reading.semantics === 'sliding') return { per, reference, leftPerUnit, comparison: null };
  return { per, reference, leftPerUnit, comparison: { expected: 100 * elapsed / span,
    difference: reading.used - 100 * elapsed / span, average: elapsed > 0 ? reading.used * unit / elapsed : null } };
}
