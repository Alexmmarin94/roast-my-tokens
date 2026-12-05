import { totalTokens } from './data.ts';
import type { Availability, UsageEvent } from './data.ts';
import type { Period } from './analytics.ts';
import type { TaskEvidence, TaskKind } from './tasks.ts';
import { modelName } from '../policies/catalog.ts';
import type { Catalog } from '../policies/catalog.ts';

export const roastLimit = (period: Period) => period === 'today' ? 3 : 5;
const turnKey = (thread: string, turn: string) => JSON.stringify([thread, turn]);

function activeAt(now: number) {
  const date = new Date(now).toISOString().slice(0, 10);
  return (row: Catalog['recommendation_rules'][number] | Catalog['roast_templates'][number]) =>
    row.status === 'active' && row.effective_from && row.effective_from <= date && (!row.effective_to || date < row.effective_to);
}

function taskByTurn(tasks: TaskEvidence[]) {
  const evidence = new Map<string, TaskKind | null>();
  for (const task of tasks) {
    const key = turnKey(task.thread, task.turn);
    if (!evidence.has(key)) evidence.set(key, task.kind);
    else if (evidence.get(key) !== task.kind) evidence.set(key, null);
  }
  return evidence;
}

export function findRoasts(bundle: Catalog, events: UsageEvent[], tasks: TaskEvidence[], available: Availability[], now: number, period: Period) {
  const active = activeAt(now);
  const rule = bundle.recommendation_rules.find(entry => entry.id === 'R01' && active(entry));
  if (!rule?.high_efforts || !rule.alternative_efforts) return [];
  const templates = new Map(bundle.roast_templates.flatMap(template => active(template) && template.task_kind && template.task_label
    ? [[template.task_kind, template] as const] : []));
  const evidence = taskByTurn(tasks);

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
      kind, id: rule.id + ':' + kind, version: rule.version, catalogVersion: bundle.bundle_version,
      topic: template.task_label!, observedModel: modelName(bundle, event.model, event.at), effort: event.effort!, tokens: group.total,
      exampleTokens: total, at: event.at, thread: event.thread, turn: event.turn, rationale: template.rationale, tasks: group.turns.size, records: group.records.size,
      punchline: template.punchline, alternative,
      advice: template.fallback_without_quality_evaluation.replace('{available_alternative}', alternative ?? 'a lower effort setting if your picker offers one'),
      sources: bundle.sources.filter(source => rule.source_ids.includes(source.id)),
    };
  });
}

export function findUsageTips(bundle: Catalog, events: UsageEvent[], now: number, slots: number, allowBaseline = true, roots = new Map<string, string>()) {
  const active = activeAt(now);
  const threads = new Map<string, UsageEvent[]>();
  for (const event of events) {
    if ((event.origin !== 'codex' && event.origin !== 'agents') || !totalTokens(event)) continue;
    const id = roots.get(event.thread) ?? event.thread;
    const group = threads.get(id) ?? [];
    group.push(event); threads.set(id, group);
  }
  const tips = [];
  for (const rule of bundle.recommendation_rules.filter(rule => rule.pattern && active(rule))) {
    const template = bundle.roast_templates.find(row => row.id === rule.roast_template_id && active(row));
    if (!template || !rule.minimum_tokens || !rule.minimum_records) continue;
    const groups = [...threads.entries()].map(([root, rows]) => {
      const metric = (row: UsageEvent) => {
        switch (rule.pattern) {
          case 'agent_branches': return row.thread !== root && row.origin === 'agents' ? totalTokens(row) : 0;
          case 'repeated_input': return row.tokens.input;
          case 'visible_output': return row.tokens.reasoning == null ? 0 : row.tokens.output - row.tokens.reasoning;
          case 'reasoning': return row.tokens.reasoning ?? 0;
          default: return totalTokens(row);
        }
      };
      const example = rows.reduce((a, b) => metric(b) > metric(a) ? b : a);
      const count = ['visible_output', 'reasoning'].includes(rule.pattern!) ? metric(example) : rows.reduce((n, row) => n + metric(row), 0);
      const total = rows.reduce((sum, row) => sum + totalTokens(row), 0);
      const agents = new Set(rows.filter(row => row.origin === 'agents' && row.thread !== root).map(row => row.thread)).size;
      return { rows, count, example, total, agents };
    }).filter(group => (rule.pattern !== 'agent_branches' || (group.agents >= (rule.minimum_agents ?? 2) && group.count >= group.total * (rule.minimum_token_share ?? 0)))
      && group.count >= rule.minimum_tokens! && group.rows.length >= rule.minimum_records!)
      .sort((a, b) => b.count - a.count || b.example.at - a.example.at);
    const group = groups[0];
    if (!group || (rule.pattern === 'baseline' && (tips.length || !slots || !allowBaseline))) continue;
    const { rows, count, example } = group;
    const quantity = new Intl.NumberFormat('en').format(count);
    let observation: string;
    switch (rule.pattern) {
      case 'agent_branches': observation = `${group.agents} linked agents accounted for ${quantity} of this conversation’s ${group.total.toLocaleString('en')} observed tokens (${Math.round(100 * count / group.total)}%).`; break;
      case 'repeated_input': {
        const cache = rows.every(row => row.tokens.cached != null) ? rows.reduce((n, row) => n + row.tokens.cached!, 0) : null;
        observation = `${quantity} input tokens across ${rows.length} usage records.` + (cache == null ? ' The cached share is unknown.' : ` ${cache.toLocaleString('en')} were recorded as cached input.`);
        break;
      }
      case 'visible_output': observation = `${quantity} output tokens outside the reasoning count in one usage record.`; break;
      case 'reasoning': observation = `${quantity} reasoning tokens in one usage record.`; break;
      default: observation = `${quantity} observed tokens across ${rows.length} usage ${rows.length === 1 ? 'record' : 'records'}, the highest conversation total for this period.`;
    }
    tips.push({ evidence: 'Usage pattern', id: rule.id, version: rule.version, catalogVersion: bundle.bundle_version, topic: template.task_label,
      thread: example.thread, turn: example.turn, observedModel: modelName(bundle, example.model, example.at), effort: example.effort, rationale: template.rationale, at: example.at, count, observation, punchline: template.punchline,
      advice: template.fallback_without_quality_evaluation, sources: bundle.sources.filter(source => rule.source_ids.includes(source.id)) });
  }
  return tips.sort((a, b) => b.count - a.count).slice(0, Math.max(0, slots));
}

export function findWorkflowTips(bundle: Catalog, events: UsageEvent[], tasks: TaskEvidence[], now: number, alreadyCovered: TaskKind[]) {
  const active = activeAt(now);
  const rule = bundle.recommendation_rules.find(entry => entry.id === 'R12' && active(entry));
  if (!rule) return [];
  const evidence = taskByTurn(tasks);
  const matches = new Map<TaskKind, { event: UsageEvent; tokens: number; total: number }>();
  for (const event of events) {
    if (!event.turn || event.origin !== 'codex') continue;
    const kind = evidence.get(turnKey(event.thread, event.turn));
    const tokens = totalTokens(event);
    if (!kind || alreadyCovered.includes(kind) || !tokens) continue;
    const prior = matches.get(kind);
    matches.set(kind, { event: prior && prior.tokens >= tokens ? prior.event : event,
      tokens: Math.max(prior?.tokens ?? 0, tokens), total: (prior?.total ?? 0) + tokens });
  }
  return [...matches].sort((a, b) => b[1].total - a[1].total).flatMap(([kind, { event, tokens }]) => {
    const template = bundle.roast_templates.find(row => row.workflow_kind === kind && active(row));
    if (!template) return [];
    const amount = new Intl.NumberFormat('en').format(tokens);
    return [{ evidence: 'Task request', id: rule.id + ':' + kind, version: rule.version, catalogVersion: bundle.bundle_version,
      topic: template.task_label, thread: event.thread, turn: event.turn, observedModel: modelName(bundle, event.model, event.at), effort: event.effort, rationale: template.rationale, at: event.at, count: tokens,
      observation: `${amount} tokens in a usage record from a turn requesting ${template.task_label?.toLowerCase()}.`,
      punchline: template.punchline, advice: template.fallback_without_quality_evaluation,
      sources: bundle.sources.filter(source => rule.source_ids.includes(source.id)) }];
  });
}
