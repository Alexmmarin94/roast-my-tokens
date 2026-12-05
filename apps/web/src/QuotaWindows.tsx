import type { Quota } from '../../../packages/domain/data.ts';
import { clock, formatDate, pct, windowLabel } from './format.ts';

export const readingTime = (at: number, zone: string) => formatDate(at, zone, { month: 'short', day: 'numeric' }) + ' · ' + clock(at, zone);

export function QuotaWindows({ rows, zone, history = false, now }: { rows: Quota[]; zone: string; history?: boolean; now: number }) {
  return <div className={history ? 'limit-list history-limits' : 'limit-list'}>{rows.map(row => {
    const left = Math.max(0, 100 - row.used);
    const label = windowLabel(row);
    const named = row.window.includes(':') && !row.window.startsWith('codex:') && row.name !== label;
    return <div className="limit-row" key={row.window} aria-label={label + (named ? ' · ' + row.name : '')}>
      <div className="limit-top"><strong>{label}{named && ' · ' + row.name}</strong>
        <span><b>{pct(left)}</b> {history ? 'left at reading' : 'left'}</span></div>
      <div className="limit-track" aria-hidden="true"><i style={{ width: pct(left) }}/></div>
      <div className="limit-details"><span aria-label={pct(row.used) + ' used'}>{pct(row.used)} used</span>
        <span>{row.reset ? (row.reset <= now ? 'Reset passed ' : 'Resets ') + readingTime(row.reset, zone) : 'Reset time unknown'}</span></div>
      {history && <small>Recorded {readingTime(row.at, zone)}</small>}
    </div>;
  })}</div>;
}
