import { useState } from 'react';
import { Temporal } from '@js-temporal/polyfill';
import type { ActivityCycle } from '../../../packages/domain/analytics.ts';
import type { Quota } from '../../../packages/domain/data.ts';
import { formatDate, windowLabel } from './format.ts';

const descriptions: Record<ActivityCycle['source'], string> = {
  recorded: 'Recorded cycle start.',
  fixed: 'Start calculated from the confirmed fixed window.',
  estimated: 'Start estimated from the recorded reset and window length.',
  rolling: 'Rolling window ending now.',
  custom: 'Start set on this device.',
  recent: 'There are no usable cycle dates in your readings yet. You can set the start here.',
  last_reset: 'Counting from the last reported reset time.',
  after_change: 'Counting from the first reading after the allowance renewed. The exact reset time was not reported.',
};

function localMinute(at: number, zone: string) {
  return Temporal.Instant.fromEpochMilliseconds(at).toZonedDateTimeISO(zone).toPlainDateTime().toString({ smallestUnit: 'minute' });
}

export function CycleRange({ cycle, reading, choices, onWindow, zone, now, onStart }: {
  cycle: ActivityCycle; reading?: Quota; choices: Quota[]; onWindow: (id: string) => void; zone: string; now: number; onStart: (value: number | null) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState('');
  const date = formatDate(cycle.start, zone, { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  return <section className="cycle-range" aria-label="Activity cycle">
    {choices.length > 1 && <label className="cycle-window">Quota window <select value={reading?.window ?? ''} onChange={event => onWindow(event.target.value)}>
      {choices.map(q => <option key={q.window} value={q.window}>{windowLabel(q)}{!q.window.startsWith('codex:') && q.name !== windowLabel(q) ? ' · ' + q.name : ''}</option>)}</select></label>}
    <div className="cycle-summary"><div><strong>{cycle.source === 'recent' ? 'Showing the last 7 days'
      : (reading ? windowLabel(reading) + ' · ' : '') + 'From ' + date}</strong>
      <small>{descriptions[cycle.source]}</small></div>
      <button className="text-button" type="button" aria-expanded={editing} onClick={() => { setEditing(!editing); setError(''); }}>
        {editing ? 'Cancel' : cycle.source === 'custom' ? 'Edit cycle start' : 'Set cycle start'}
      </button></div>
    {editing && <form className="cycle-form" onSubmit={event => {
      event.preventDefault();
      const input = String(new FormData(event.currentTarget).get('start'));
      try {
        const start = Temporal.PlainDateTime.from(input).toZonedDateTime(zone, { disambiguation: 'reject' }).epochMilliseconds;
        if (start < 0 || start > now) throw new Error();
        onStart(start); setEditing(false); setError('');
      } catch { setError('Choose a past or current time that exists once in this time zone.'); }
    }}>
      <label>Cycle start ({zone})<input key={zone} autoFocus type="datetime-local" required name="start" min={localMinute(0, zone)}
        max={localMinute(now, zone)} defaultValue={localMinute(cycle.start, zone)}/></label>
      <button className="button secondary" type="submit">Apply start</button>
      {error && <span role="alert">{error}</span>}
    </form>}
    {cycle.source === 'custom' && <button className="text-button" type="button" onClick={() => { onStart(null); setEditing(false); setError(''); }}>Use automatic dates</button>}
  </section>;
}
