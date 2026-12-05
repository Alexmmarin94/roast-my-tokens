import { sessionLimits } from './limits.ts';
import { userRequest, displayTitle, savedTitle, previewTitle, projectName } from '../domain/conversations.ts';
import { usageSchema } from '../domain/data.ts';
import type { UsageEvent, Quota } from '../domain/data.ts';
import { describeTask } from '../domain/tasks.ts';
import type { TaskEvidence, TaskDetails } from '../domain/tasks.ts';

type Tokens = UsageEvent['tokens'];
type Row = Record<string, unknown>;
const object = (value: unknown): Row => value && typeof value === 'object' && !Array.isArray(value) ? value as Row : {};
const field = (value: unknown): string | null => typeof value === 'string' && value.length > 0 && value.length <= 120 ? value : null;
const number = (value: unknown): number | null => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;

function readTokens(raw: unknown): Tokens | null {
  const values = object(raw);
  const input = number(values.input_tokens), output = number(values.output_tokens);
  if (input == null || output == null || !Number.isSafeInteger(input + output)) return null;
  const cached = number(values.cached_input_tokens), reasoning = number(values.reasoning_output_tokens);
  return { input, output, cached: cached != null && cached <= input ? cached : null,
    reasoning: reasoning != null && reasoning <= output ? reasoning : null };
}

const key = (t: Tokens) => `${t.input}/${t.output}`;
const deltaPart = (a: number | null, b: number | null, max: number) => a != null && b != null && a >= b && a - b <= max ? a - b : null;
function difference(total: Tokens, prior: Tokens): Tokens | null {
  const input = total.input - prior.input, output = total.output - prior.output;
  return input >= 0 && output >= 0 ? { input, output, cached: deltaPart(total.cached, prior.cached, input),
    reasoning: deltaPart(total.reasoning, prior.reasoning, output) } : null;
}

function speedName(value: unknown) {
  switch (value) {
    case 'priority': case 'fast': return 'fast';
    case 'default': case 'standard': return 'standard';
    case 'ultrafast': case 'flex': return value;
    default: return null;
  }
}

import type { ThreadContext, TurnActivity } from '../domain/conversations.ts';

type RequestFact = { turn: string; at?: number; task: TaskDetails | null };
export type Rollout = { thread: string | null; events: UsageEvent[]; discarded: string[]; turns: TurnActivity[]; facts: RequestFact[]; gaps: number; owned: boolean; tasks: TaskEvidence[]; quotas: Quota[]; preview: string | null; context: ThreadContext; request: string | null };

function linkedTasks(thread: string | null, facts: RequestFact[]) {
  const tasks: TaskEvidence[] = [];
  let anchor: TaskEvidence | null = null;
  for (const { turn, task } of facts) {
    if (!thread || !task) { anchor = null; continue; }
    if (task.kind === 'batch_continuation') {
      if (anchor) tasks.push({ thread, turn, ...task, priorTurn: anchor.turn, priorKind: anchor.kind });
    } else {
      anchor = { thread, turn, ...task };
      tasks.push(anchor);
    }
  }
  return tasks;
}

export function createRolloutParser(inspectTasks = false, readNames = false, requestedTurn?: string | null) {
  let thread: string | null = null, parent: string | null = null, inherited = false, agent = false, boundary: number | null = null;
  let previous: Tokens | null = null, currentModel: string | null = null, effort: string | null = null, speed: string | null = null;
  let previousAt: number | undefined;
  let turn: string | null = null;
  let startedHere = false;
  const taskKinds = new Map<string, TaskDetails | null>();
  const alternateKinds = new Map<string, TaskDetails | null>();
  const requestOrder = new Set<string>();
  const quotas = new Map<string, Quota>(), turns = new Map<string, TurnActivity>();
  let preview: string | null = null;
  let explicitTitle: string | null = null;
  const context: ThreadContext = {};
  let requestedText: string | null = null;
  let gaps = 0;
  function recordMessage(text: string, attachments: boolean, source: Map<string, TaskDetails | null>, timestamp: unknown) {
    const request = userRequest(text);
    if (!request) return;
    if (readNames) preview ??= previewTitle(request);
    if (requestedTurn !== undefined && (requestedTurn === null || turn === requestedTurn)) requestedText ??= request;
    if (turn) {
      const at = Date.parse(field(timestamp) ?? '');
      if (thread && Number.isSafeInteger(at) && !turns.has(turn)) turns.set(turn, { thread, turn, at });
      requestOrder.add(turn);
      source.set(turn, !source.has(turn) && !attachments ? describeTask(request) : null);
    }
  }
  let ownerSeen = false;
  const ledger = new Map<string, UsageEvent>();
  const legacy: UsageEvent[] = [];
  const discarded = new Set<string>();
  const seen = new Set<string>();

  function push(line: string) {
    if (!line.trim()) return;
    let row: Row;
    try { row = object(JSON.parse(line)); } catch { gaps++; return; }
    const payload = object(row.payload);
    if (row.type === 'session_meta' && !thread) {
      thread = field(payload.id);
      if (readNames) explicitTitle = savedTitle(payload.thread_name ?? payload.name);
      const spawn = object(object(object(payload.source).subagent).thread_spawn);
      agent = payload.thread_source !== 'user' && Boolean(payload.thread_source === 'subagent' || object(payload.source).subagent != null
        || payload.subagent_history_start_ordinal != null || payload.agent_nickname || payload.agent_role || payload.agent_path || payload.source === 'subagent');
      parent = agent ? field(spawn.parent_thread_id) ?? field(payload.parent_thread_id) : null;
      if (parent) context.parent = parent;
      if (agent || payload.thread_source === 'user' || payload.forked_from_id) context.isAgent = agent;
      if (readNames) {
        context.project = projectName(payload.cwd);
        context.agent = displayTitle(payload.agent_nickname ?? spawn.agent_nickname ?? payload.agent_role ?? spawn.agent_role) ?? undefined;
      }
      const bounds = [payload.subagent_history_start_ordinal, payload.forked_from_ordinal_exclusive,
        object(payload.history_base).end_ordinal_exclusive].map(number).filter((value): value is number => value != null);
      boundary = bounds.length ? Math.max(...bounds) : null;
      inherited = Boolean(payload.forked_from_id || payload.history_base || agent);
      return;
    }
    const ordinal = number(row.ordinal);
    const response = row.type === 'token_usage_record' || (row.type === 'event_msg' && payload.type === 'token_usage_record');
    if (!thread) return;
    if (boundary != null && ordinal != null && ordinal < boundary) {
      // The copied prefix can establish the counter at the fork, but never a charge or a user turn.
      if (row.type === 'event_msg' && payload.type === 'token_count') {
        const total = readTokens(object(payload.info).total_token_usage);
        const at = Date.parse(field(row.timestamp) ?? '');
        if (total && Number.isSafeInteger(at) && at >= 0) { previous = total; previousAt = at; }
      }
      return;
    }
    if (boundary != null && ordinal == null && !(response && payload.thread_id === thread)) return;
    const ownHistory = !inherited || (boundary != null && ordinal != null && ordinal >= boundary);
    if (row.type === 'event_msg' && (payload.type === 'task_started' || payload.type === 'turn_started')) {
      turn = field(payload.turn_id);
      startedHere = turn != null && ownHistory;
      currentModel = null;
      effort = null;
      return;
    }
    if (row.type === 'event_msg' && (payload.type === 'task_complete' || payload.type === 'turn_complete' || payload.type === 'turn_aborted')) {
      turn = null;
      startedHere = false;
      return;
    }
    if (ownHistory && turn && ((row.type === 'event_msg' && payload.type === 'user_message')
      || (row.type === 'response_item' && payload.type === 'message' && payload.role === 'user'))) startedHere = true;
    if (inspectTasks && ownHistory) {
      if (row.type === 'event_msg' && payload.type === 'user_message' && typeof payload.message === 'string') {
        const attached = ['images', 'local_images', 'file_ids', 'text_elements', 'audio', 'local_audio'].some(key =>
          Array.isArray(payload[key]) && payload[key].length > 0);
        if (payload.kind == null || payload.kind === 'plain') recordMessage(payload.message, attached, taskKinds, row.timestamp);
        else if (turn) { requestOrder.add(turn); taskKinds.set(turn, null); }
        return;
      }
      if (row.type === 'response_item' && payload.type === 'message' && payload.role === 'user' && Array.isArray(payload.content)) {
        const parts = payload.content.map(object);
        const text = parts.filter(item => item.type === 'input_text' && typeof item.text === 'string').map(item => item.text).join('\n');
        recordMessage(text, parts.some(item => item.type !== 'input_text'), alternateKinds, row.timestamp);
        return;
      }
    }
    if (row.type === 'turn_context') {
      if (payload.turn_id && payload.turn_id !== turn) startedHere = false;
      turn = field(payload.turn_id) ?? turn;
      currentModel = field(payload.model);
      effort = field(payload.effort) ?? field(payload.reasoning_effort) ?? field(object(object(payload.collaboration_mode).settings).reasoning_effort);
      if ('service_tier' in payload) speed = speedName(payload.service_tier);
      return;
    }
    if (row.type === 'event_msg' && payload.type === 'thread_settings_applied') {
      speed = speedName(object(payload.thread_settings).service_tier);
      return;
    }
    const snapshot = row.type === 'event_msg' && payload.type === 'token_count';
    if (!response && !snapshot) return;
    const at = Date.parse(field(row.timestamp) ?? '');
    if (!Number.isSafeInteger(at) || at < 0) { gaps++; return; }
    if (snapshot && ownHistory && payload.rate_limits) {
      for (const sample of sessionLimits(payload.rate_limits, at)) {
        const segment = JSON.stringify([sample.window, sample.reset]);
        if (!quotas.has(segment + '/first')) quotas.set(segment + '/first', sample);
        quotas.set(segment + '/last', sample);
      }
    }
    const common = { at, thread, parent, origin: agent ? 'agents' : 'codex',
      model: currentModel, effort, speed, provenance: 'locally_observed', account: null } as const;

    if (response) {
      const owner = field(payload.thread_id), responseId = field(payload.response_id);
      if (owner !== thread || !responseId) { if (!owner || !responseId) gaps++; return; }
      const tokens = readTokens(payload.usage), total = readTokens(payload.thread_token_usage);
      if (!tokens) { gaps++; return; }
      const responseTurn = field(payload.turn_id);
      const event = usageSchema.safeParse({ ...common, id: `codex:${thread}:response:${responseId}`,
        turn: responseTurn, effort: responseTurn && responseTurn !== turn ? null : effort,
        model: field(payload.model) ?? (responseTurn && responseTurn !== turn ? null : currentModel), tokens, method: 'response',
        counter: total ? { input: total.input, output: total.output } : undefined });
      if (event.success) { ledger.set(event.data.id, event.data); ownerSeen = true; }
      return;
    }

    const info = object(payload.info);
    const total = readTokens(info.total_token_usage);
    if (!total) { if (info.last_token_usage) gaps++; return; }
    if (!ownHistory) { gaps++; return; }
    const identity = `${at}:${key(total)}`;
    const id = `codex:${thread}:delta:${identity}`;
    if (seen.has(identity)) return;
    seen.add(identity);
    // A decreasing legacy counter may be a reset or replay. Its first increment is ambiguous.
    const last = readTokens(info.last_token_usage);
    const priorAt = previousAt;
    const delta = previous ? difference(total, previous) : null;
    const first = previous == null;
    previous = total; previousAt = at;
    if (delta && !delta.input && !delta.output) { discarded.add(id); return; }
    // An opening cumulative snapshot can contain weeks of earlier work. Date only the measured request.
    const openingRequest = first && last && (startedHere || (!inherited && key(last) === key(total)));
    const dated = last && (last.input || last.output) && (openingRequest || delta) && difference(delta ?? total, last) ? last : null;
    const tokens = dated ?? (first ? null : delta);
    if (!tokens || (first && last && key(total) !== key(last)) || (dated && delta && key(dated) !== key(delta))) gaps++;
    if (!tokens) { discarded.add(id); return; }
    const event = usageSchema.safeParse({ ...common, id, turn: dated ? turn : null, tokens, method: 'cumulative_delta',
      openingSnapshot: first && !startedHere ? true : undefined,
      since: dated ? undefined : priorAt, counter: { input: total.input, output: total.output } });
    if (event.success) legacy.push(event.data);
  }

  function result(): Rollout {
    const events = mergeRolloutEvents(legacy, [...ledger.values()]);
    const recognized = new Map([...alternateKinds, ...taskKinds]);
    const facts = [...requestOrder].map(id => ({ turn: id, at: turns.get(id)?.at, task: recognized.get(id) ?? null }));
    const tasks = linkedTasks(thread, facts);
    const readings = new Map([...quotas.values()].map(q => [q.id, q]));
    return { thread, events, discarded: [...discarded], turns: [...turns.values()], facts, gaps, owned: ownerSeen, context, request: requestedText, tasks, quotas: [...readings.values()], preview: readNames ? explicitTitle ?? preview : null };
  }
  return { push, result, get requestedText() { return requestedText; } };
}

export function parseRollout(text: string, inspectTasks = false, readNames = false, requestedTurn?: string | null): Rollout {
  const parser = createRolloutParser(inspectTasks, readNames, requestedTurn);
  for (const line of text.split('\n')) parser.push(line);
  return parser.result();
}

export function rolloutPages(rollouts: Rollout[]) {
  const groups = new Map<string, Rollout[]>();
  for (const page of rollouts) {
    if (!page.thread) continue;
    const pages = groups.get(page.thread) ?? [];
    pages.push(page); groups.set(page.thread, pages);
  }
  return groups;
}

export function combinePages(pages: Rollout[]): Rollout {
  if (pages.length === 1) return pages[0];
  const ordered = [...pages].sort((a, b) => (a.events[0]?.at ?? Infinity) - (b.events[0]?.at ?? Infinity));
  const quotas = new Map(ordered.flatMap(page => page.quotas.map(row => [row.id, row] as const)));
  const context = Object.assign({}, ...ordered.map(page => page.context)) as ThreadContext;
  const parents = new Set(ordered.flatMap(page => page.context.parent ? [page.context.parent] : []));
  if (parents.size > 1 || context.isAgent === false) delete context.parent;
  const byTurn = new Map<string, RequestFact>();
  for (const page of ordered) for (const fact of page.facts) {
    const old = byTurn.get(fact.turn);
    if (!old) byTurn.set(fact.turn, fact);
    else if (JSON.stringify(old.task) !== JSON.stringify(fact.task)) byTurn.set(fact.turn, { ...old, task: null });
  }
  const facts = [...byTurn.values()].sort((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity));
  const tasks = facts.every(f => f.at != null) ? linkedTasks(ordered[0].thread, facts) : ordered.flatMap(page => page.tasks);
  const candidates = ordered.flatMap(page => page.events);
  const events = mergeRolloutEvents([], candidates);
  const kept = new Set(events.map(row => row.id));
  const discarded = new Set([...ordered.flatMap(page => page.discarded), ...candidates.filter(row => !kept.has(row.id)).map(row => row.id)]);
  return { ...ordered[0], context, events,
    discarded: [...discarded].filter(id => !kept.has(id)), turns: ordered.flatMap(page => page.turns), owned: ordered.some(page => page.owned),
    gaps: ordered.reduce((n, page) => n + page.gaps, 0), facts, tasks,
    quotas: [...quotas.values()], preview: ordered.find(page => page.preview)?.preview ?? null };
}

export function selectRollouts(rollouts: Rollout[]) {
  return [...rolloutPages(rollouts).values()].map(combinePages);
}

function firstAtOrAfter(rows: UsageEvent[], at: number) {
  let lo = 0, hi = rows.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (rows[mid].at < at) lo = mid + 1; else hi = mid;
  }
  return lo;
}

export function mergeRolloutEvents(base: UsageEvent[], incoming: UsageEvent[]) {
  const unique = new Map(base.map(row => [row.id, row]));
  for (const row of incoming) unique.set(row.id, row);
  const rows = [...unique.values()].sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
  const responses = new Map<string, UsageEvent[]>();
  for (const row of rows) {
    if (row.method !== 'response') continue;
    const list = responses.get(row.thread) ?? [];
    list.push(row); responses.set(row.thread, list);
  }
  const paired = new Set<string>();
  const lastCounter = new Map<string, string>();
  return rows.filter(row => {
    const suffix = row.id.match(/:delta:\d+:(\d+\/\d+)$/)?.[1];
    const counter = row.counter ? row.counter.input + '/' + row.counter.output : suffix;
    if (row.openingSnapshot && counter && lastCounter.get(row.thread) === counter) return false;
    if (counter) lastCounter.set(row.thread, counter);
    else lastCounter.delete(row.thread);
    const list = responses.get(row.thread);
    if (row.method !== 'cumulative_delta' || !list) return true;
    const index = firstAtOrAfter(list, row.at - 5000);
    for (let i = index; i < list.length && list[i].at <= row.at + 5000; i++) {
      const owned = list[i];
      if (paired.has(owned.id) || (row.turn && owned.turn && row.turn !== owned.turn)) continue;
      const sameCounter = owned.counter && counter === owned.counter.input + '/' + owned.counter.output;
      if (sameCounter || ((!counter || !owned.counter) && key(row.tokens) === key(owned.tokens))) {
        paired.add(owned.id); return false;
      }
    }
    // An undated cumulative difference overlapping an owned request cannot be added independently.
    const overlap = row.since != null ? list[firstAtOrAfter(list, row.since + 1)] : undefined;
    return !overlap || overlap.at > row.at;
  });
}
