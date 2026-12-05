import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { estimatePace, Period } from '../../../packages/domain/analytics.ts';
import type { Quota } from '../../../packages/domain/data.ts';
import { clock, formatDate, formatTokens, integer, pct } from './format.ts';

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

export function ActivityChart({ buckets, quotas, period, zone, pace, compact }: {
  buckets: Bucket[]; quotas: Quota[]; period: Period; zone: string; compact: boolean; pace: ReturnType<typeof estimatePace>;
}) {
  const [picked, setPicked] = useState<number | null>(null);
  const max = Math.max(1, ...buckets.map(bucket => bucket.value ?? 0));
  const active = buckets.find(bucket => bucket.start === picked);
  const stamp = (at: number) => period === 'today' ? clock(at, zone) : formatDate(at, zone, { month: 'short', day: 'numeric' });
  const value = (row: Bucket) => row.value == null ? 'No recorded activity' : integer.format(row.value) + ' tokens';
  if (!buckets.length) return <p className="helper">{period === 'cycle' ? 'A known cycle start is needed to show daily activity.' : 'No activity recorded yet.'}</p>;
  return <div className={'activity-chart' + (compact ? ' short-chart' : '')}>
    <div className="chart-caption"><span>{period === 'today' ? 'Hourly tokens' : 'Daily tokens'}</span>
      <span className="chart-value" aria-live="polite">{active ? stamp(active.start) + ' · ' + value(active) : 'Peak · ' + formatTokens(Math.max(0, ...buckets.map(row => row.value ?? 0)))}</span></div>
    <div className="daily-bars" role="group" aria-label="Observed token usage" style={{ gridTemplateColumns: 'repeat(' + buckets.length + ', minmax(0, 1fr))' }}>
      {buckets.map((bucket, index) => {
        const label = buckets.length <= 8 || index === buckets.length - 1 || (index % Math.ceil(buckets.length / 5) === 0 && index < buckets.length - 2);
        return <button type="button" className="day-column" key={bucket.start} aria-label={stamp(bucket.start) + ', ' + value(bucket)}
          aria-pressed={picked === bucket.start} onFocus={() => setPicked(bucket.start)} onPointerEnter={() => setPicked(bucket.start)} onClick={() => setPicked(bucket.start)}>
          <span className="bar-track">{bucket.value == null ? <i className="no-record"/> : <i className="token-bar" style={{ height: Math.max(2, 100 * bucket.value / max) + '%' }}/>}</span>
          <span className="bar-date">{label ? (period === 'today' ? formatDate(bucket.start, zone, { hour: 'numeric', hourCycle: 'h23' }) : formatDate(bucket.start, zone, buckets.length <= 8 ? { weekday: 'short' } : { day: 'numeric' })) : '\u00a0'}</span>
          {buckets.length <= 8 && !compact && <span className="bar-total">{bucket.value == null ? '—' : formatTokens(bucket.value)}</span>}
        </button>;
      })}
    </div>
    {buckets.some(row => row.value == null) && <span className="bar-key"><i aria-hidden="true"/> No recorded activity</span>}
    {!compact && <details className="chart-table"><summary>View {period === 'today' ? 'hourly' : 'daily'} values <ChevronDown size={12}/></summary><table>
      <thead><tr><th>Time</th><th>Observed tokens</th></tr></thead><tbody>{buckets.map(row => <tr key={row.start}><td>{stamp(row.start)}</td><td>{value(row)}</td></tr>)}</tbody></table></details>}
    {period === 'cycle' && quotas.length > 0 && <details className="chart-table"><summary>Quota over time <ChevronDown size={12}/></summary><QuotaHistory quotas={quotas} zone={zone} pace={pace}/></details>}
  </div>;
}
