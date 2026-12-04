import type { Experience, Quota } from '../../../packages/domain/data.ts';
import { HOUR } from '../../../packages/domain/analytics.ts';

export const integer = new Intl.NumberFormat('es-ES');
export const decimal = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });
export const short = new Intl.NumberFormat('es-ES', { notation: 'compact', maximumFractionDigits: 1 });
export const pct = (number: number) => decimal.format(number) + ' %';
export const formatTokens = (value: number) => short.format(value).replace(' ', ' ');
export const productLabels: Record<Experience, string> = { codex: 'Codex', work: 'Work', chat: 'Chat', agents: 'Agentes', unattributed: 'Sin atribuir' };
export const formatDate = (at: number, zone: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('es-ES', { ...options, timeZone: zone }).format(at);
export const clock = (at: number, zone: string) => formatDate(at, zone, { hour: '2-digit', minute: '2-digit' });
export function until(at: number, now: number) {
  const minutes = Math.max(0, Math.ceil((at - now) / 60_000));
  const hours = Math.floor(minutes / 60);
  return hours > 0 ? `${hours} h ${minutes % 60} min` : `${minutes} min`;
}
export function windowLabel(quota: Quota) {
  if (quota.duration === 10080) return 'Semanal';
  if (quota.duration === 300) return '5 horas';
  if (quota.duration === 43200) return 'Mensual';
  if (quota.duration && quota.duration % 1440 === 0) return `${quota.duration / 1440} días`;
  if (quota.duration && quota.duration % 60 === 0) return `${quota.duration / 60} horas`;
  return quota.duration ? `${quota.duration} min` : quota.name;
}
export function coverageHours(hours: number) { return hours >= 1 ? decimal.format(hours) + ' h' : Math.round(hours * HOUR / 60_000) + ' min'; }
