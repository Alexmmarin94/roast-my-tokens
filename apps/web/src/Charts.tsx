import { useId, useState } from 'react';
import { BarChart3, ChevronDown } from 'lucide-react';
import type { estimatePace, Period } from '../../../packages/domain/analytics.ts';
import type { Quota } from '../../../packages/domain/data.ts';
import { clock, formatDate, formatTokens, integer, pct } from './format.ts';

type Bucket = { start: number; end: number; value: number | null };
export function ActivityChart({ buckets, quotas, period, zone, pace }: {
  buckets: Bucket[]; quotas: Quota[]; period: Period; zone: string;
  pace: ReturnType<typeof estimatePace>;
}) {
  const [picked, setPicked] = useState<number | null>(null);
  const gradient = useId();
  const quotaMode = period === 'cycle' && quotas.length > 0;
  const hasData = quotaMode || buckets.some(bucket => bucket.value != null);
  if (!hasData) return <div className="chart-empty"><BarChart3 size={25} /><span>Sin observaciones en este periodo</span></div>;
  const selected = picked != null ? buckets[picked] : null;
  const maximum = Math.max(...buckets.map(bucket => bucket.value ?? 0), 1);
  const step = Math.pow(10, Math.floor(Math.log10(maximum)));
  const top = quotaMode ? Math.max(100, Math.ceil((pace?.projected ?? 100) / 100) * 100) : Math.ceil(maximum / (step / 2)) * (step / 2);
  const first = quotas.at(0), last = quotas.at(-1), timelineEnd = pace && last?.reset ? last.reset : last?.at;
  const quotaX = (at: number) => 4 + 492 * (at - (first?.at ?? at)) / Math.max(1, (timelineEnd ?? at) - (first?.at ?? at));
  const y = (value: number) => 116 - 108 * value / top;
  const quotaLine = quotas.flatMap((quota, index) => {
    const move = index === 0 || quota.at - quotas[index - 1].at > 5 * 60_000;
    const beforeGap = index + 1 < quotas.length && quotas[index + 1].at - quota.at > 5 * 60_000;
    if (!move && !beforeGap && index % 8 !== 0 && index !== quotas.length - 1) return [];
    return [`${move ? 'M' : 'L'}${quotaX(quota.at)} ${y(quota.used)}`];
  }).join(' ');
  const ticks = [1, 0.75, 0.5, 0.25, 0];
  const stamp = (at: number) => period === 'today' ? clock(at, zone) : formatDate(at, zone, { day: 'numeric', month: 'short' });
  const labelIndices = buckets.map((_, index) => index).filter(index => buckets.length <= 8 || index === buckets.length - 1
    || (index % Math.ceil(buckets.length / 5) === 0 && index < buckets.length - 2));
  return <div className="chart" onMouseLeave={() => setPicked(null)}>
    <div className="chart-caption"><span>{quotaMode ? 'Quota over time' : 'Tokens over time'}</span>
      {selected && !quotaMode && <span className="chart-value">{stamp(selected.start)} · {selected.value == null ? 'Sin lectura' : integer.format(selected.value) + ' tokens'}</span>}</div>
    <div className="plot">
      <div className="chart-axis" aria-hidden="true">{ticks.map(tick => <span key={tick}>{quotaMode ? pct(top * tick) : formatTokens(top * tick)}</span>)}</div>
      <div className="chart-body">
        <svg viewBox="0 0 500 124" preserveAspectRatio="none" role="img" aria-label={quotaMode ? 'Quota over time' : 'Tokens over time'}>
          <defs><linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1"><stop stopColor="#f5bc63" /><stop offset="1" stopColor="#95633b" /></linearGradient></defs>
          {ticks.map(tick => <line key={tick} x1="0" y1={y(top * tick)} x2="500" y2={y(top * tick)} className="gridline" />)}
          {quotaMode ? <>
            <path d={quotaLine} fill="none" className="quota-line" />
            <circle cx={quotaX(last!.at)} cy={y(last!.used)} r="3" className="quota-point" />
            {first !== last && <circle cx={quotaX(first!.at)} cy={y(first!.used)} r="2" className="quota-point" />}
            {pace && last?.reset && <><path d={`M${quotaX(last.at)} ${y(last.used)} L${quotaX(last.reset)} ${y(pace.projected)}`} className="projection" />
              <path d={`M${quotaX(last.at)} ${y(last.used)} L${quotaX(last.reset)} ${y(Math.min(100, last.used + pace.safeRate * (last.reset - last.at) / 3_600_000))}`} className="pace-reference" /></>}
          </> : buckets.map((bucket, index) => {
            const width = 500 / buckets.length;
            const size = Math.min(42, width * 0.62);
            const left = index * width + (width - size) / 2;
            return <g key={bucket.start} onPointerEnter={() => setPicked(index)}>
              <rect x={index * width} y="0" width={width} height="123" fill="transparent" />
              {bucket.value !== null && <rect x={left} y={bucket.value === 0 ? 114 : y(bucket.value)} width={size}
                height={Math.max(2, 116 - y(bucket.value))} rx="3" fill={`url(#${gradient})`} opacity={picked === null || picked === index ? 1 : 0.58}/>}
            </g>;
          })}
        </svg>
        <div className="chart-labels" aria-hidden="true">
          {quotaMode ? <><span>{stamp(first!.at)}</span><span>{stamp(timelineEnd ?? last!.at)}</span></> : labelIndices.map(index => <span key={index}>{stamp(buckets[index].start)}</span>)}
        </div>
      </div>
    </div>
    <details className="chart-table"><summary>Ver datos <ChevronDown size={12}/></summary><table>
      <caption>{quotaMode ? 'Quota snapshots' : 'Token buckets'}</caption>
      <thead><tr><th>Momento</th><th>{quotaMode ? 'Cuota consumida' : 'Tokens observados'}</th></tr></thead>
      <tbody>{quotaMode ? quotas.map(quota => <tr key={quota.id}><td>{stamp(quota.at)} · {clock(quota.at, zone)}</td><td>{pct(quota.used)}</td></tr>)
        : buckets.map(bucket => <tr key={bucket.start}><td>{stamp(bucket.start)}</td><td>{bucket.value == null ? 'Sin lectura' : integer.format(bucket.value)}</td></tr>)}</tbody>
    </table></details>
  </div>;
}
