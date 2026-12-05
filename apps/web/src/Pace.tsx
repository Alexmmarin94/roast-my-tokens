import { Activity } from 'lucide-react';
import type { Quota } from '../../../packages/domain/data.ts';
import { dailyPace, DAY, HOUR } from '../../../packages/domain/analytics.ts';
import type { ActivityCycle } from '../../../packages/domain/analytics.ts';
import { decimal, formatDate, pct, until } from './format.ts';

export function Pace({ quota, now, zone, cycle, historical = false }: { quota?: Quota; now: number; zone: string; cycle?: ActivityCycle; historical?: boolean }) {
  if (!quota) return null;
  const at = historical ? quota.at : now;
  const remaining = Math.max(0, 100 - quota.used);
  const left = (quota.reset ?? at) - at;
  const pace = dailyPace(cycle?.source === 'last_reset' && cycle.start < quota.at ? { ...quota, start: cycle.start } : quota, at);
  const comparison = cycle?.source === 'after_change' ? null : pace?.comparison;
  const resetDate = quota.reset ? formatDate(quota.reset, zone, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
  const allowance = quota.duration === 10080 ? 'weekly allowance' : quota.duration === 300 ? 'five-hour allowance' : 'allowance for this window';
  const unit = pace?.per === 'day' ? DAY : HOUR;
  const rate = (n: number) => n > 0 && n < 0.1 ? 'under 0.1%' : pct(n);
  let title = 'Planning until reset';
  let action = 'A reset time is needed to work out how long the remaining allowance has to last.';
  if (quota.semantics === 'sliding') {
    title = pct(remaining) + ' available at this reading';
    action = 'Earlier usage rolls out of this window over time. Check the latest reading before starting a large job.';
  } else if (quota.reset && left > 0) {
    title = pct(remaining) + (historical ? ' was left for ' : ' left for ') + until(quota.reset, at);
    if (!remaining) action = historical ? 'This allowance was used up at the time of the reading.' : 'Schedule the next large job after the reset on ' + resetDate + '.';
    else if (!pace || left < unit) action = (historical ? 'The remaining budget was ' : 'You can use up to ') + pct(remaining) + ' of your ' + allowance + ' before ' + resetDate + '.';
    else action = (historical ? 'The remaining budget was about ' : 'To make it to reset, aim for about ') + rate(pace.leftPerUnit) + ' of your full ' + allowance + ' per ' + pace.per + '.';
  } else if (quota.reset) {
    action = 'This reset has passed. Refresh the quota to plan the new window.';
  }
  return <section className="pace"><span className="pace-icon"><Activity size={17}/></span><div>
    {historical && <small>As of {formatDate(quota.at, zone, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</small>}
    <strong>{title}</strong><p>{action}</p>
    {pace && comparison?.average != null && quota.semantics !== 'sliding' && remaining > 0 && left >= unit &&
      <p>Your average by this reading was {rate(comparison.average)} per {pace.per}.
        {comparison.average > pace.leftPerUnit + .05
          ? historical ? ' That was faster than the remaining budget allowed.' : ' Slow down to stay within that budget.'
          : historical ? ' That fit within the remaining budget.' : ' That fits within this budget.'}</p>}
    {comparison && <details><summary>How this is calculated</summary>
      <p>The estimate spreads the remaining {pct(remaining)} across the time until {resetDate}. At this reading you had used {pct(quota.used)}.
        Using the allowance evenly from the start would have used {decimal.format(comparison.expected)}% by then.</p></details>}
  </div></section>;
}
