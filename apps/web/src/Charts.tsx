import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { BucketUnit, estimatePace, Period } from '../../../packages/domain/analytics.ts';
import type { Quota } from '../../../packages/domain/data.ts';
import { clock, formatDate, formatTokens, integer, pct, tokenShare } from './format.ts';

type Bucket = { start: number; end: number; value: number | null };
function QuotaHistory({ quotas, zone, pace }: { quotas: Quota[]; zone: string; pace: ReturnType<typeof estimatePace> }) {
  const first = quotas[0], last = quotas.at(-1)!;
  const end = pace && last.reset ? last.reset : last.at;
  const span = Math.max(1, end - first.at);
  const max = quotas.reduce((top, row) => Math.max(top, row.used), Math.max(100, pace?.projected ?? 0));
  const x = (at: number) => 4 + 492 * (at - first.at) / span;
  const y = (used: number) => 110 - 104 * used / max;
  const path = quotas.map((row, i) => (i === 0 || row.at - quotas[i - 1].at > 300_000 ? 'M' : 'L') + x(row.at) + ' ' + y(row.used)).join(' ');
  return <div className="chart-body"><svg viewBox="0 0 500 116" preserveAspectRatio="none" role="img" aria-label="Quota over time">
    {[0, 0.5, 1].map(tick => <line key={tick} x1={0} x2={500} y1={y(max * tick)} y2={y(max * tick)} className="gridline"/>)}
    <path d={path} className="quota-line"/><circle cx={x(last.at)} cy={y(last.used)} r="3" className="quota-point"/>
    {pace && last.reset && <path d={'M' + x(last.at) + ' ' + y(last.used) + ' L' + x(last.reset) + ' ' + y(Math.min(100, last.used + pace.safeRate * (last.reset - last.at) / 3_600_000))} className="pace-reference"/>}
    {pace && last.reset && <path d={`M${x(last.at)} ${y(last.used)} L${x(last.reset)} ${y(pace.projected)}`} className="projection"/>}
  </svg><details><summary>View quota readings</summary><table><thead><tr><th>Time</th><th>Quota used</th></tr></thead>
    <tbody>{quotas.map(row => <tr key={row.id}><td>{formatDate(row.at, zone, { month: 'short', day: 'numeric' })} · {clock(row.at, zone)}</td><td>{pct(row.used)}</td></tr>)}</tbody>
  </table></details></div>;
}

export function ActivityChart({ buckets, quotas, period, unit, zone, denominator, shareLabel, pace, compact }: {
  buckets: Bucket[]; quotas: Quota[]; period: Period; unit: BucketUnit; zone: string; denominator: number; shareLabel: string;
  compact: boolean; pace: ReturnType<typeof estimatePace>;
}) {
  const [picked, setPicked] = useState<number | null>(null);
  const peak = buckets.reduce((max, row) => Math.max(max, row.value ?? 0), 0);
  const active = buckets.find(bucket => bucket.start === picked);
  const frequency = unit === 'hour' ? 'Hourly' : unit === 'month' ? 'Monthly' : 'Daily';
  const stamp = (at: number) => unit === 'hour' ? (period === 'cycle' ? formatDate(at, zone, { month: 'short', day: 'numeric' }) + ' ' : '') + clock(at, zone)
    : formatDate(at, zone, unit === 'month' ? { month: 'short', year: 'numeric' } : { month: 'short', day: 'numeric' });
  const tick = (at: number) => formatDate(at, zone, unit === 'hour' ? { hour: 'numeric', hourCycle: 'h23' }
    : unit === 'month' ? { month: 'short' } : buckets.length <= 8 ? { weekday: 'short' } : { day: 'numeric' });
  const tokens = (row: Bucket) => row.value == null ? 'No recorded activity' : integer.format(row.value) + ' tokens';
  const detail = (row: Bucket) => row.value == null || !denominator ? tokens(row) : tokens(row) + ' · ' + tokenShare(row.value, denominator) + ' of ' + shareLabel;
  const showTotals = buckets.length <= 8 && !compact;
  const wide = buckets.length > 31;
  if (!buckets.length) return <p className="helper">Activity will appear as this range elapses.</p>;
  return <div className={'activity-chart' + (compact ? ' short-chart' : '')}>
    <div className="chart-caption"><span>{frequency} tokens</span>
      <span className="chart-value" aria-live="polite">{active ? stamp(active.start) + ' · ' + detail(active) : 'Peak · ' + formatTokens(peak)}</span></div>
    <div className={'daily-bars' + (wide ? ' scroll-bars' : '')} role="group" aria-label="Observed token usage"
      style={{ gridTemplateColumns: 'max-content repeat(' + buckets.length + ', minmax(' + (wide ? '10px' : '0') + ', 1fr))' }}>
      <div className="bar-axis" aria-hidden="true"><div className="axis-track">
        <span>{peak > 0 ? formatTokens(peak) : ''}</span><span>{peak > 1 ? formatTokens(Math.round(peak / 2)) : ''}</span><span>0</span>
      </div><span className="bar-date">&nbsp;</span>{showTotals && <span className="bar-total">&nbsp;</span>}</div>
      {buckets.map((bucket, index) => {
        const label = buckets.length <= 8 || index === buckets.length - 1 || (index % Math.ceil(buckets.length / 5) === 0 && index < buckets.length - 2);
        const description = stamp(bucket.start) + ', ' + detail(bucket);
        return <button type="button" className="day-column" key={bucket.start} aria-label={description} title={description}
          aria-pressed={picked === bucket.start} onFocus={() => setPicked(bucket.start)} onPointerEnter={() => setPicked(bucket.start)} onClick={() => setPicked(bucket.start)}>
          <span className="bar-track">{bucket.value == null ? <i className="no-record"/> : <i className="token-bar"
            style={{ height: bucket.value && peak ? 'max(2px, ' + (100 * bucket.value / peak) + '%)' : 0 }}/>}</span>
          <span className="bar-date">{label ? tick(bucket.start) : '\u00a0'}</span>
          {showTotals && <span className="bar-total">{bucket.value == null ? '—' : formatTokens(bucket.value)}</span>}
        </button>;
      })}
    </div>
    {buckets.some(row => row.value == null) && <span className="bar-key"><i aria-hidden="true"/> No recorded activity</span>}
    {!compact && <details className="chart-table"><summary>View {frequency.toLowerCase()} values <ChevronDown size={12}/></summary><table>
      <thead><tr><th>Time</th><th>Observed tokens</th><th>Share of {shareLabel}</th></tr></thead><tbody>{buckets.map(row =>
        <tr key={row.start}><td>{stamp(row.start)}</td><td>{tokens(row)}</td><td>{row.value == null ? '—' : tokenShare(row.value, denominator)}</td></tr>)}</tbody></table></details>}
    {period === 'cycle' && quotas.length > 0 && <details className="chart-table"><summary>Quota over time <ChevronDown size={12}/></summary><QuotaHistory quotas={quotas} zone={zone} pace={pace}/></details>}
  </div>;
}
