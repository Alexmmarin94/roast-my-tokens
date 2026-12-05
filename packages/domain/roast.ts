import { totalTokens } from './data.ts';
import type { Availability, UsageEvent } from './data.ts';
import type { Period } from './analytics.ts';
import type { TaskDetails, TaskEvidence, TaskKind } from './tasks.ts';
import { renderHeadline } from './headlines.ts';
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
  const evidence = new Map<string, TaskDetails | null>();
  for (const task of tasks) {
    const key = turnKey(task.thread, task.turn);
    const previous = evidence.get(key);
    if (previous === undefined) evidence.set(key, task);
    else if (previous?.kind !== task.kind) evidence.set(key, null);
    else if (previous.words !== task.words || previous.language !== task.language || previous.subject !== task.subject || previous.from !== task.from || previous.to !== task.to || previous.priorTurn !== task.priorTurn || previous.priorKind !== task.priorKind) {
      evidence.set(key, { kind: task.kind });
    }
  }
  return evidence;
}

function taskHeadline(bundle: Catalog, template: Catalog['roast_templates'][number], task: TaskDetails | null | undefined, event: UsageEvent, tokens: number) {
  const words = task?.words;
  return renderHeadline(bundle.roast_headlines[template.id + '/' + template.version], template.punchline, {
    model: event.model ? modelName(bundle, event.model, event.at) : undefined, effort: event.effort ?? undefined, tokens: tokens.toLocaleString('en'),
    words: words ? words + (words === 1 ? ' word' : ' words') : undefined,
    subject: task?.subject, language: task?.language, from: task?.from, to: task?.to,
  });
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
    const kind = evidence.get(key)?.kind;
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
      punchline: taskHeadline(bundle, template, evidence.get(turnKey(event.thread, event.turn!)), event, total), alternative,
      advice: template.fallback_without_quality_evaluation.replace('{available_alternative}', alternative ?? 'a lower effort setting if your picker offers one'),
      sources: bundle.sources.filter(source => rule.source_ids.includes(source.id)),
    };
  });
}

// A token total cannot establish what the user asked for or whether context was unnecessary.
// A measured delegation is actionable without the prompt because the child threads are identifiable.
export function findUsageTips(bundle: Catalog, events: UsageEvent[], now: number, slots: number,
  grouping: Map<string, string> | boolean = new Map(), legacyRoots = new Map<string, string>()) {
  const roots = typeof grouping === 'boolean' ? legacyRoots : grouping;
  const active = activeAt(now);
  const rule = bundle.recommendation_rules.find(entry => entry.pattern === 'agent_branches' && active(entry));
  const template = rule && bundle.roast_templates.find(row => row.id === rule.roast_template_id && active(row));
  if (slots < 1 || !rule || !template) return [];
  const groups = new Map<string, { total: number; count: number; records: number; agents: Set<string>; example?: UsageEvent }>();
  for (const event of events) {
    if (event.origin !== 'agents' && event.origin !== 'codex') continue;
    const tokens = totalTokens(event);
    if (!tokens) continue;
    const root = roots.get(event.thread) ?? event.thread;
    const group = groups.get(root) ?? { total: 0, count: 0, records: 0, agents: new Set<string>(), example: undefined };
    group.total += tokens; group.records++;
    if (event.thread !== root && event.origin === 'agents') {
      group.agents.add(event.thread); group.count += tokens;
      if (!group.example || tokens > totalTokens(group.example)) group.example = event;
    }
    groups.set(root, group);
  }
  const group = [...groups.values()].filter(g => g.example && g.agents.size >= (rule.minimum_agents ?? 2) && g.records >= (rule.minimum_records ?? 2)
    && g.count >= (rule.minimum_tokens ?? 1) && g.count >= g.total * (rule.minimum_token_share ?? 0))
    .sort((a, b) => b.count - a.count || b.example!.at - a.example!.at)[0];
  if (!group) return [];
  const example = group.example!, share = Math.round(100 * group.count / group.total);
  const punchline = renderHeadline(bundle.roast_headlines[template.id + '/' + template.version], template.punchline, {
    agents: group.agents.size + ' agents', share: String(share), tokens: group.count.toLocaleString('en'), records: group.records + ' usage records',
  });
  return [{ evidence: 'Usage pattern', id: rule.id, version: rule.version, catalogVersion: bundle.bundle_version, topic: template.task_label,
    thread: example.thread, turn: example.turn, priorTurn: null as string | null, observedModel: modelName(bundle, example.model, example.at), effort: example.effort,
    rationale: template.rationale, at: example.at, count: group.count, punchline, advice: template.fallback_without_quality_evaluation,
    observation: `${group.agents.size} linked agents accounted for ${group.count.toLocaleString('en')} of this conversation’s ${group.total.toLocaleString('en')} observed tokens (${share}%).`,
    sources: bundle.sources.filter(source => rule.source_ids.includes(source.id)) }];
}

export function findWorkflowTips(bundle: Catalog, events: UsageEvent[], tasks: TaskEvidence[], now: number, alreadyCovered: TaskKind[]) {
  const active = activeAt(now);
  const rule = bundle.recommendation_rules.find(entry => entry.id === 'R12' && active(entry));
  if (!rule) return [];
  const evidence = taskByTurn(tasks);
  const turns = new Map<string, { event: UsageEvent; tokens: number; details: TaskDetails }>();
  for (const event of events) {
    if (!event.turn || event.origin !== 'codex') continue;
    const key = turnKey(event.thread, event.turn), details = evidence.get(key);
    if (!details || alreadyCovered.includes(details.kind) || (details.kind === 'batch_continuation' && !details.priorTurn)) continue;
    const tokens = totalTokens(event);
    if (!tokens) continue;
    const turn = turns.get(key) ?? { event, tokens: 0, details };
    turn.tokens += tokens;
    if (tokens > totalTokens(turn.event)) turn.event = event;
    turns.set(key, turn);
  }
  const matches = new Map<TaskKind, { best: NonNullable<ReturnType<typeof turns.get>>; total: number }>();
  for (const turn of turns.values()) {
    const group = matches.get(turn.details.kind) ?? { best: turn, total: 0 };
    if (turn.tokens > group.best.tokens) group.best = turn;
    group.total += turn.tokens; matches.set(turn.details.kind, group);
  }
  return [...matches].sort((a, b) => b[1].total - a[1].total).flatMap(([kind, { best: { event, tokens, details } }]) => {
    const eligible = bundle.roast_templates.filter(row => row.workflow_kind === kind && active(row));
    const template = eligible.find(row => row.prior_kind && row.prior_kind === details.priorKind) ?? eligible.find(row => !row.prior_kind);
    if (!template) return [];
    const amount = new Intl.NumberFormat('en').format(tokens);
    const observation = kind === 'batch_continuation'
      ? `The follow-up asked for another batch in the same conversation. Its turn used ${amount} observed tokens.`
      : `${amount} tokens in the turn requesting ${template.task_label?.toLowerCase()}.`;
    return [{ evidence: 'Task request', id: rule.id + ':' + kind, version: rule.version, catalogVersion: bundle.bundle_version,
      topic: template.task_label, thread: event.thread, turn: event.turn, priorTurn: details.priorTurn ?? null, observedModel: modelName(bundle, event.model, event.at), effort: event.effort,
      rationale: template.rationale, at: event.at, count: tokens, observation,
      punchline: taskHeadline(bundle, template, details, event, tokens), advice: template.fallback_without_quality_evaluation,
      sources: bundle.sources.filter(source => rule.source_ids.includes(source.id)) }];
  });
}
