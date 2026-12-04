import { totalTokens } from './data.ts';
import type { Availability, UsageEvent } from './data.ts';
import type { Catalog } from '../policies/catalog.ts';

export function findRoasts(bundle: Catalog, events: UsageEvent[], available: Availability[], now: number) {
  const date = new Date(now).toISOString().slice(0, 10);
  const total = events.reduce((sum, event) => sum + totalTokens(event), 0);
  if (!total || !available.length) return [];
  const active = (entry: { status: string; effective_from: string | null; effective_to: string | null }) =>
    entry.status === 'active' && entry.effective_from && entry.effective_from <= date && (!entry.effective_to || date < entry.effective_to);
  const reports = [];
  for (const rule of bundle.recommendation_rules.filter(active)) {
    const template = bundle.roast_templates_es.find(entry => entry.id === rule.roast_template_id && active(entry));
    if (!template || !rule.high_efforts || !rule.alternative_efforts || rule.minimum_sessions == null || rule.minimum_token_share == null) continue;
    const matched = new Map<string, { tokens: number; threads: Set<string>; eventIds: string[]; efforts: Set<string> }>();
    for (const event of events) {
      if (!event.model || !event.effort || !rule.high_efforts.includes(event.effort)
        || (event.provenance !== 'synthetic' && event.origin !== 'codex' && event.origin !== 'agents')) continue;
      const bucket = matched.get(event.model) ?? { tokens: 0, threads: new Set<string>(), eventIds: [], efforts: new Set<string>() };
      bucket.tokens += totalTokens(event);
      bucket.threads.add(event.thread);
      bucket.eventIds.push(event.id);
      bucket.efforts.add(event.effort);
      matched.set(event.model, bucket);
    }
    for (const model of available) {
      const bucket = matched.get(model.id);
      const alternative = rule.alternative_efforts.find(effort => model.efforts.includes(effort));
      if (!bucket || !alternative || bucket.threads.size < rule.minimum_sessions || bucket.tokens / total < rule.minimum_token_share) continue;
      reports.push({
        id: rule.id + ':' + model.id, version: rule.version, templateVersion: template.version, catalogVersion: bundle.bundle_version,
        model: model.name, tokens: bucket.tokens, share: bucket.tokens / total, threads: bucket.threads.size,
        evidence: bucket.eventIds, effort: [...bucket.efforts].join(' / '), alternative,
        punchline: template.punchline, spicyPunchline: template.spicy_punchline ?? template.punchline,
        advice: template.fallback_without_quality_evaluation.replace('{available_alternative}', `${model.name} con esfuerzo ${alternative}`),
        sources: bundle.sources.filter(source => rule.source_ids.includes(source.id)),
      });
    }
  }
  return reports.sort((a, b) => b.tokens - a.tokens).slice(0, 3);
}
