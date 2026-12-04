import { totalTokens } from './data.ts';
import type { Availability, UsageEvent } from './data.ts';
import type { Period } from './analytics.ts';
import type { TaskEvidence, TaskKind } from './tasks.ts';
import { modelName } from '../policies/catalog.ts';
import type { Catalog } from '../policies/catalog.ts';

export const roastLimit = (period: Period) => period === 'today' ? 3 : 5;
const turnKey = (thread: string, turn: string) => JSON.stringify([thread, turn]);

export function findRoasts(bundle: Catalog, events: UsageEvent[], tasks: TaskEvidence[], available: Availability[], now: number, period: Period) {
  const date = new Date(now).toISOString().slice(0, 10);
  const active = (entry: { status: string; effective_from: string | null; effective_to: string | null }) =>
    entry.status === 'active' && entry.effective_from && entry.effective_from <= date && (!entry.effective_to || date < entry.effective_to);
  const rule = bundle.recommendation_rules.find(entry => entry.id === 'R01' && active(entry));
  if (!rule?.high_efforts || !rule.alternative_efforts) return [];
  const templates = new Map(bundle.roast_templates.flatMap(template => active(template) && template.task_kind && template.task_label
    ? [[template.task_kind, template] as const] : []));
  const evidence = new Map<string, TaskKind | null>();
  for (const task of tasks) {
    const key = turnKey(task.thread, task.turn);
    if (!evidence.has(key)) evidence.set(key, task.kind);
    else if (evidence.get(key) !== task.kind) evidence.set(key, null);
  }

  const matched = new Map<TaskKind, { total: number; turns: Set<string>; examples: Map<string, { event: UsageEvent; total: number }>; records: Set<string> }>();
  for (const event of events) {
    if (!event.turn || !event.model || !event.effort || !rule.high_efforts.includes(event.effort)
      || (event.provenance !== 'synthetic' && event.origin !== 'codex')) continue;
    const key = turnKey(event.thread, event.turn);
    const kind = evidence.get(key);
    if (!kind || !templates.has(kind)) continue;
    const group = matched.get(kind) ?? { total: 0, turns: new Set<string>(), examples: new Map(), records: new Set<string>() };
    if (group.records.has(event.id)) continue;
    group.records.add(event.id);
    const tokens = totalTokens(event);
    const exampleKey = JSON.stringify([key, event.model, event.effort]);
    const representative = group.examples.get(exampleKey) ?? { event, total: 0 };
    representative.total += tokens;
    group.turns.add(key);
    group.examples.set(exampleKey, representative);
    group.total += tokens;
    matched.set(kind, group);
  }

  return [...matched].sort((a, b) => b[1].total - a[1].total).slice(0, roastLimit(period)).map(([kind, group]) => {
    const template = templates.get(kind)!;
    const { event, total } = [...group.examples.values()].sort((a, b) => b.total - a.total || b.event.at - a.event.at)[0];
    const candidates = [...(rule.lighter_models?.[event.model!] ?? []), event.model!];
    const match = candidates.flatMap(id => {
      const model = available.find(item => item.id === id);
      const effort = rule.alternative_efforts!.find(level => model?.efforts.includes(level));
      return model && effort ? [{ model: model.name, effort }] : [];
    })[0];
    const alternative = match ? `${match.model} at ${match.effort} effort` : null;
    return {
      id: rule.id + ':' + kind, version: rule.version, catalogVersion: bundle.bundle_version,
      topic: template.task_label!, observedModel: modelName(bundle, event.model, event.at), effort: event.effort!, tokens: group.total,
      exampleTokens: total, at: event.at, thread: event.thread, tasks: group.turns.size, records: group.records.size,
      punchline: template.punchline, alternative,
      advice: template.fallback_without_quality_evaluation.replace('{available_alternative}', alternative ?? 'a lower effort setting if your picker offers one'),
      sources: bundle.sources.filter(source => rule.source_ids.includes(source.id)),
    };
  });
}
