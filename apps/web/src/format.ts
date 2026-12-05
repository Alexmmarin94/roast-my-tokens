import type { Experience, Quota } from '../../../packages/domain/data.ts';
import { HOUR } from '../../../packages/domain/analytics.ts';

export const integer = new Intl.NumberFormat('en-US');
export const decimal = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });
export const short = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
export const pct = (number: number) => decimal.format(number) + '%';
export function tokenShare(tokens: number, denominator: number) {
  if (denominator <= 0) return '—';
  const percentage = 100 * tokens / denominator;
  return percentage > 0 && percentage < 0.1 ? '<0.1%' : pct(percentage);
}
export const formatTokens = (value: number) => short.format(value);
export const productLabels: Record<Experience, string> = { codex: 'Codex', work: 'Work', chat: 'Chat', agents: 'Agents', unattributed: 'Unattributed' };
export const formatDate = (at: number, zone: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-US', { ...options, timeZone: zone }).format(at);
export const clock = (at: number, zone: string) => formatDate(at, zone, { hour: '2-digit', minute: '2-digit' });
export function until(at: number, now: number) {
  const minutes = Math.max(1, Math.ceil((at - now) / 60_000));
  const days = Math.floor(minutes / 1440), hours = Math.floor(minutes % 1440 / 60);
  if (days) return days + (days === 1 ? ' day' : ' days') + (hours ? ' ' + hours + (hours === 1 ? ' hour' : ' hours') : '');
  if (hours) return hours + (hours === 1 ? ' hour' : ' hours') + (minutes % 60 ? ' ' + minutes % 60 + ' min' : '');
  return minutes + ' min';
}

export function windowLabel(quota: Quota) {
  if (quota.duration === 10080) return 'Weekly';
  if (quota.duration === 300) return '5 hours';
  if (quota.duration === 43200) return 'Monthly';
  if (quota.duration && quota.duration % 1440 === 0) return `${quota.duration / 1440} days`;
  if (quota.duration && quota.duration % 60 === 0) return `${quota.duration / 60} hours`;
  return quota.duration ? `${quota.duration} min` : quota.name;
}
export function coverageHours(hours: number) { return hours >= 1 ? decimal.format(hours) + ' h' : Math.round(hours * HOUR / 60_000) + ' min'; }
