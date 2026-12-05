import { DAY, HOUR, periodInterval } from '../../packages/domain/analytics.ts';
import type { Availability, Dataset, Experience, Quota, UsageEvent } from '../../packages/domain/data.ts';
import type { TaskEvidence } from '../../packages/domain/tasks.ts';
import { describeTask } from '../../packages/domain/tasks.ts';

export const demoAvailability: Availability[] = [
  { id: 'gpt-6.2-astra', name: 'GPT-6.2 Astra', efforts: ['low', 'medium', 'high', 'xhigh'] },
  { id: 'gpt-6.2-sol', name: 'GPT-6.2 Sol', efforts: ['low', 'medium', 'high'] },
  { id: 'gpt-6.1-terra', name: 'GPT-6.1 Terra', efforts: ['low', 'medium', 'high'] },
];
const sessions = [
  ['gpt-6.2-astra', 'Translate a one-line greeting', 'codex', 160, 'high', 'Translate to French: See you tomorrow.'],
  ['gpt-6.2-astra', 'Clean up typos in a sentence', 'codex', 103, 'high', 'Fix only the spelling: The invitaton is ready.'],
  ['gpt-6.2-astra', 'Change the sign-in button label', 'codex', 95, 'high', 'Change the button label from "Continue" to "Sign in".'],
  ['gpt-6.2-astra', 'Convert a tiny CSV to JSON', 'work', 78, 'xhigh', 'Convert this CSV to JSON: name,quantity\nPlum,2'],
  ['gpt-6.2-astra', 'Summarize a project note', 'chat', 52, 'high', 'Summarize this note in one sentence: The workshop moved to Thursday so the whole team can attend.'],
  ['gpt-6.2-astra', 'Extract headings from a note', 'codex', 43, 'high', 'Extract only headings from this note: Schedule and Agenda'],
  ['gpt-6.2-sol', 'Review the authentication design', 'codex', 120, 'medium', null],
  ['gpt-6.1-terra', 'Plan the next sprint', 'work', 52, 'low', null],
  ['gpt-6.2-sol', 'Compare two migration strategies', 'agents', 53, 'xhigh', null],
] as const;

const tasks = sessions.map(session => session[5] && describeTask(session[5]));
export function demoRequest(thread: string) {
  const index = /^demo-(\d+)$/.exec(thread)?.[1];
  return index === undefined ? null : sessions[Number(index)]?.[5] ?? null;
}

export function demoTasks(events: UsageEvent[]): TaskEvidence[] {
  return events.flatMap(event => {
    const task = tasks[Number(event.thread.split('-').at(-1))];
    return task && event.turn ? [{ thread: event.thread, turn: event.turn, ...task }] : [];
  });
}

export function demoData(now: number, zone: string): Dataset {
  const today = periodInterval('today', now, zone, null)!.start;
  const weeklyReset = now + 31.7 * HOUR;
  const cycleStart = weeklyReset - 7 * DAY;
  const quotas: Quota[] = Array.from({ length: 241 }, (_, i) => ({
    id: 'demo-week-' + i, at: now - (240 - i) * 5 * 60_000, account: 'demo', window: 'weekly',
    name: 'Weekly limit', used: 64 - (240 - i) * 0.1, duration: 10080, reset: Math.round(weeklyReset), start: Math.round(cycleStart),
    provenance: 'synthetic', semantics: 'fixed',
  }));
  quotas.push({ ...quotas.at(-1)!, id: 'demo-short', window: 'short', name: '5-hour window',
    used: 42, duration: 300, reset: now + 2 * HOUR, start: now - 3 * HOUR });
  const multipliers = [0.78, 1.08, 0.62, 1.29, 0.94, 1.48, 0.88, 1.14, 0.54, 1.12, 0.45, 0.9];
  const events: UsageEvent[] = Array.from({ length: 30 }, (_, day) => sessions.map(([model, title, origin, weight, effort], index): UsageEvent => {
    const at = day === 0 ? today + Math.floor((now - today) * (index + 1) / (sessions.length + 2)) : today - day * DAY + index * (HOUR / 2) + 10 * HOUR;
    const total = Math.round(weight * multipliers[day % multipliers.length] * (1100 + ((day + index * 3) % 5) * 31));
    const input = Math.round(total * 0.82);
    return { id: `demo-${day}-${index}`, at, thread: 'demo-' + index, turn: 'sample-turn-' + day, origin: origin as Experience, model, title,
      effort, speed: index === 8 ? 'fast' : 'standard', parent: index === 8 ? 'demo-6' : null,
      tokens: { input, cached: Math.round(input * 0.28), output: total - input, reasoning: null },
      provenance: 'synthetic', account: 'demo', method: 'synthetic' };
  })).flat();
  return { version: 1, quotas, events };
}
