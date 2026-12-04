import { DAY, HOUR, periodInterval } from '../../packages/domain/analytics.ts';
import type { Availability, Dataset, Experience, Quota, UsageEvent } from '../../packages/domain/data.ts';

export const demoAvailability: Availability[] = [
  { id: 'gpt-6.2-astra', name: 'GPT-6.2 Astra', efforts: ['low', 'medium', 'high', 'xhigh'] },
  { id: 'gpt-6.2-sol', name: 'GPT-6.2 Sol', efforts: ['low', 'medium', 'high'] },
  { id: 'gpt-6.1-terra', name: 'GPT-6.1 Terra', efforts: ['low', 'medium', 'high'] },
];
const sessions = [
  ['gpt-6.2-astra', 'Migración de la API', 'codex', 160, 'high'],
  ['gpt-6.2-astra', 'Revisión de la autenticación', 'codex', 103, 'high'],
  ['gpt-6.2-sol', 'Limpieza de componentes', 'work', 95, 'medium'],
  ['gpt-6.1-terra', 'Notas de la semana', 'chat', 52, 'low'],
  ['gpt-6.2-astra', 'Comparar dos implementaciones', 'agents', 53, 'xhigh'],
  ['gpt-6.2-sol', 'Documentación del proyecto', 'codex', 56, 'medium'],
] as const;

export function demoData(now: number, zone: string): Dataset {
  const today = periodInterval('today', now, zone, null)!.start;
  const weeklyReset = now + 31.7 * HOUR;
  const cycleStart = weeklyReset - 7 * DAY;
  const quotas: Quota[] = Array.from({ length: 241 }, (_, i) => ({
    id: 'demo-week-' + i, at: now - (240 - i) * 5 * 60_000, account: 'demo', window: 'weekly',
    name: 'Límite semanal', used: 64 - (240 - i) * 0.1, duration: 10080, reset: Math.round(weeklyReset), start: Math.round(cycleStart),
    provenance: 'synthetic', semantics: 'fixed',
  }));
  quotas.push({ ...quotas.at(-1)!, id: 'demo-short', window: 'short', name: 'Ventana de 5 horas',
    used: 42, duration: 300, reset: now + 2 * HOUR, start: now - 3 * HOUR });
  const multipliers = [0.78, 1.08, 0.62, 1.29, 0.94, 1.48, 0.88, 1.14, 0.54, 1.12, 0.45, 0.9];
  const events: UsageEvent[] = Array.from({ length: 30 }, (_, day) => sessions.map(([model, title, origin, weight, effort], index): UsageEvent => {
    const at = day === 0 ? today + Math.floor((now - today) * (index + 1) / 8) : today - day * DAY + index * (HOUR / 2) + 10 * HOUR;
    const total = Math.round(weight * multipliers[day % multipliers.length] * (1100 + ((day + index * 3) % 5) * 31));
    const input = Math.round(total * 0.82);
    return { id: `demo-${day}-${index}`, at, thread: 'demo-' + index, origin: origin as Experience, model, title,
      effort, speed: index === 4 ? 'fast' : 'standard', parent: index === 4 ? 'demo-0' : null,
      tokens: { input, cached: Math.round(input * 0.28), output: total - input, reasoning: null },
      provenance: 'synthetic', account: 'demo', method: 'synthetic' };
  })).flat();
  return { version: 1, quotas, events };
}
