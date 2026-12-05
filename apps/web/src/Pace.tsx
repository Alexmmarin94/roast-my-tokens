import { Activity } from 'lucide-react';
import type { Quota } from '../../../packages/domain/data.ts';
import { dailyPace } from '../../../packages/domain/analytics.ts';
import { decimal, pct } from './format.ts';

export function Pace({ quota, now, historical = false }: { quota?: Quota; now: number; historical?: boolean }) {
  const pace = quota && dailyPace(quota, now);
  if (!quota) return null;
  const delta = pace?.comparison?.difference;
  return <section className="pace"><span className="pace-icon"><Activity size={17}/></span><div>
    {historical && <small>At the recorded time</small>}
    <strong>{delta == null ? 'Pace until reset' : Math.abs(delta) < .05 ? 'On the even-use baseline'
      : decimal.format(Math.abs(delta)) + ' points ' + (delta > 0 ? 'above' : 'below') + ' the even-use baseline'}</strong>
    {pace ? <>
      {pace.comparison && <p>{pct(quota.used)} used at this reading. An even pace would use {pct(pace.comparison.expected)} by then.</p>}
      <dl className="pace-metrics">
        {pace.comparison?.average != null && <div><dt>Your average</dt><dd>{decimal.format(pace.comparison.average)} <small>pts/{pace.per}</small></dd></div>}
        <div><dt>Even pace</dt><dd>{decimal.format(pace.reference)} <small>pts/{pace.per}</small></dd></div>
        <div><dt>Left until reset</dt><dd>{decimal.format(pace.leftPerUnit)} <small>pts/{pace.per}</small></dd></div>
      </dl>
      <small>Even-use reference across the reported window. One point is 1% of its allowance.</small>
    </> : <p>A reset time and a window duration are needed for a daily comparison.</p>}
  </div></section>;
}
