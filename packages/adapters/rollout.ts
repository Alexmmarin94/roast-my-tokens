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

const zero: Tokens = { input: 0, cached: 0, output: 0, reasoning: 0 };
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

import type { ThreadContext } from '../domain/conversations.ts';

export type Rollout = { thread: string | null; events: UsageEvent[]; gaps: number; owned: boolean; tasks: TaskEvidence[]; quotas: Quota[]; preview: string | null; context: ThreadContext; request: string | null };

export function createRolloutParser(inspectTasks = false, readNames = false, requestedTurn?: string | null) {
  let thread: string | null = null, parent: string | null = null, inherited = false, agent = false, boundary: number | null = null;
  let previous: Tokens | null = null, currentModel: string | null = null, effort: string | null = null, speed: string | null = null;
  let turn: string | null = null;
  const taskKinds = new Map<string, TaskDetails | null>();
  const alternateKinds = new Map<string, TaskDetails | null>();
  const quotas = new Map<string, Quota>();
  let preview: string | null = null;
  let explicitTitle: string | null = null;
  const context: ThreadContext = {};
  let requestedText: string | null = null;
  let gaps = 0;
  function recordMessage(text: string, attachments: boolean, source: Map<string, TaskDetails | null>) {
    const request = userRequest(text);
    if (!request) return;
    if (readNames) preview ??= previewTitle(request);
    if (requestedTurn !== undefined && (requestedTurn === null || turn === requestedTurn)) requestedText ??= request;
    if (turn) source.set(turn, !source.has(turn) && !attachments ? describeTask(request) : null);
  }
  let ownerSeen = false;
  const ledger = new Map<string, { event: UsageEvent; counter: string | null }>();
  const legacy: { event: UsageEvent; counter: string }[] = [];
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
      parent = field(payload.parent_thread_id) ?? field(spawn.parent_thread_id);
      agent = Boolean(parent || object(payload.source).subagent != null || payload.subagent_history_start_ordinal != null);
      const sessionRoot = field(payload.session_id);
      agent ||= Boolean(payload.agent_nickname || payload.agent_role || payload.agent_path || payload.source === 'subagent');
      if (!parent && agent && sessionRoot !== thread) parent = sessionRoot;
      if (parent) context.parent = parent;
      if (agent) context.isAgent = true;
      if (readNames) {
        context.project = projectName(payload.cwd);
        context.agent = displayTitle(payload.agent_nickname ?? spawn.agent_nickname ?? payload.agent_role ?? spawn.agent_role) ?? undefined;
      }
      boundary = number(payload.subagent_history_start_ordinal);
      inherited = Boolean(payload.forked_from_id || payload.history_base || agent);
      if (payload.history_base || payload.forked_from_id) boundary = null;
      return;
    }
    const ordinal = number(row.ordinal);
    if (!thread || (boundary != null && (ordinal == null || ordinal < boundary))) return;
    if (row.type === 'event_msg' && (payload.type === 'task_started' || payload.type === 'turn_started')) {
      turn = field(payload.turn_id);
      currentModel = null;
      effort = null;
      return;
    }
    if (row.type === 'event_msg' && (payload.type === 'task_complete' || payload.type === 'turn_complete' || payload.type === 'turn_aborted')) {
      turn = null;
      return;
    }
    if (inspectTasks && !inherited) {
      if (row.type === 'event_msg' && payload.type === 'user_message' && typeof payload.message === 'string') {
        const attached = ['images', 'local_images', 'file_ids', 'text_elements', 'audio', 'local_audio'].some(key =>
          Array.isArray(payload[key]) && payload[key].length > 0);
        if (payload.kind == null || payload.kind === 'plain') recordMessage(payload.message, attached, taskKinds);
        else if (turn) taskKinds.set(turn, null);
        return;
      }
      if (row.type === 'response_item' && payload.type === 'message' && payload.role === 'user' && Array.isArray(payload.content)) {
        const parts = payload.content.map(object);
        const text = parts.filter(item => item.type === 'input_text' && typeof item.text === 'string').map(item => item.text).join('\n');
        recordMessage(text, parts.some(item => item.type !== 'input_text'), alternateKinds);
        return;
      }
    }
    if (row.type === 'turn_context') {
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
    const response = row.type === 'token_usage_record' || (row.type === 'event_msg' && payload.type === 'token_usage_record');
    const snapshot = row.type === 'event_msg' && payload.type === 'token_count';
    if (!response && !snapshot) return;
    const at = Date.parse(field(row.timestamp) ?? '');
    if (!Number.isSafeInteger(at) || at < 0) { gaps++; return; }
    if (snapshot && !inherited && payload.rate_limits) {
      for (const sample of sessionLimits(payload.rate_limits, at)) {
        const previous = quotas.get(sample.window);
        if (!previous || sample.at >= previous.at) quotas.set(sample.window, sample);
      }
    }
    const common = { at, thread, parent, origin: agent ? 'agents' : 'codex',
      model: currentModel, effort, speed, provenance: 'locally_observed', account: null } as const;

    if (response) {
      const owner = field(payload.thread_id), responseId = field(payload.response_id);
      if (owner !== thread || !responseId) { if (!owner || !responseId) gaps++; return; }
      ownerSeen = true;
      const tokens = readTokens(payload.usage), total = readTokens(payload.thread_token_usage);
      if (!tokens) { gaps++; return; }
      const responseTurn = field(payload.turn_id);
      const event = usageSchema.safeParse({ ...common, id: `codex:${thread}:response:${responseId}`,
        turn: responseTurn, effort: responseTurn && responseTurn !== turn ? null : effort,
        model: field(payload.model) ?? (responseTurn && responseTurn !== turn ? null : currentModel), tokens, method: 'response' });
      if (event.success) ledger.set(event.data.id, { event: event.data, counter: total ? key(total) : null });
      return;
    }

    const info = object(payload.info);
    const total = readTokens(info.total_token_usage);
    if (!total) { if (info.last_token_usage) gaps++; return; }
    if (inherited && boundary == null) { gaps++; return; }
    const identity = `${at}:${key(total)}`;
    if (seen.has(identity)) return;
    seen.add(identity);
    // A decreasing legacy counter may be a reset or replay. Its first increment is ambiguous.
    const tokens = difference(total, previous ?? (inherited ? total : zero));
    if (!tokens) gaps++;
    if (inherited && !previous) gaps++;
    previous = total;
    if (!tokens || tokens.input + tokens.output === 0) return;
    const last = readTokens(info.last_token_usage);
    const provenTurn = turn && last && key(last) === key(tokens) ? turn : null;
    const event = usageSchema.safeParse({ ...common, id: `codex:${thread}:delta:${identity}`,
      turn: provenTurn, tokens, method: 'cumulative_delta' });
    if (event.success) legacy.push({ event: event.data, counter: key(total) });
  }

  function result(): Rollout {
    // When both formats exist, retain the owned ledger and the provably earlier legacy prefix.
    // Later unmatched deltas can overlap ledger responses, so keep that coverage partial.
    const owned = [...ledger.values()];
    const first = owned.reduce((at, row) => Math.min(at, row.event.at), Infinity);
    const counters = new Set(owned.flatMap(row => row.counter ? [row.counter] : []));
    const prefix = legacy.filter(row => !ownerSeen || (owned.length > 0 && row.event.at < first - 5000 && !counters.has(row.counter)));
    const unexplained = ownerSeen ? legacy.filter(row => row.event.at >= first - 5000 && !counters.has(row.counter)).length : 0;
    const recognized = new Map([...alternateKinds, ...taskKinds]);
    const tasks = thread ? [...recognized].flatMap(([turn, details]) => details ? [{ thread: thread!, turn, ...details }] : []) : [];
    return { thread, events: [...prefix.map(row => row.event), ...owned.map(row => row.event)], gaps: gaps + unexplained, owned: ownerSeen, context, request: requestedText, tasks, quotas: [...quotas.values()], preview: readNames && !inherited ? explicitTitle ?? preview : null };
  }
  return { push, result, get requestedText() { return requestedText; } };
}

export function parseRollout(text: string, inspectTasks = false, readNames = false, requestedTurn?: string | null): Rollout {
  const parser = createRolloutParser(inspectTasks, readNames, requestedTurn);
  for (const line of text.split('\n')) parser.push(line);
  return parser.result();
}

export function selectRollouts(rollouts: Rollout[]): Rollout[] {
  const selected = new Map<string, Rollout>();
  for (const rollout of rollouts) {
    if (!rollout.thread) continue;
    const other = selected.get(rollout.thread);
    if (!other || Number(rollout.owned) > Number(other.owned)
      || (rollout.owned === other.owned && rollout.events.length > other.events.length)) selected.set(rollout.thread, rollout);
  }
  return [...selected.values()];
}

export function mergeRolloutEvents(base: UsageEvent[], incoming: UsageEvent[]) {
  const groups = new Map<string, Map<string, UsageEvent>>();
  for (const event of [...base, ...incoming]) {
    const group = groups.get(event.thread) ?? new Map<string, UsageEvent>();
    group.set(event.id, event);
    groups.set(event.thread, group);
  }
  return [...groups.values()].flatMap(group => {
    const events = [...group.values()];
    const firstOwned = events.reduce((first, event) => event.method === 'response' ? Math.min(first, event.at) : first, Infinity);
    return events.filter(event => event.method !== 'cumulative_delta' || event.at < firstOwned - 5000);
  });
}
