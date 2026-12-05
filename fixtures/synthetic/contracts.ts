import type { Quota } from '../../packages/domain/data.ts';

export const when = Date.parse('2026-12-04T18:00:00Z');

export function quotaFixture(overrides: Partial<Quota> = {}): Quota {
  return {
    id: 'snapshot', at: when, account: 'fixture', window: 'weekly', name: 'Weekly', used: 60,
    duration: 10080, start: when - 72 * 3_600_000, reset: when + 48 * 3_600_000,
    provenance: 'user_entered', semantics: 'fixed', ...overrides,
  };
}

export const token = (input: number, output: number, cached = 0, reasoning = 0) => ({
  input_tokens: input, output_tokens: output, cached_input_tokens: cached, reasoning_output_tokens: reasoning,
  total_tokens: input + output,
});

export function rolloutFixtures(at = when - 1000, thread = 'synthetic-alpha', inherited = false) {
  const lines: object[] = [];
  let i = 0;
  const row = (type: string, payload: object) => lines.push({ type, ordinal: i, timestamp: new Date(at + i++ * 100).toISOString(), payload });
  row('session_meta', { id: thread, ...(inherited ? { forked_from_id: 'synthetic-parent' } : {}) });
  row('turn_context', { model: 'gpt-6.2-astra', effort: 'high' });
  row('event_msg', { type: 'thread_settings_applied', thread_settings: { service_tier: 'priority' } });
  row('response_item', { type: 'message', content: [{ type: 'input_text', text: 'SYNTHETIC PRIVATE SENTINEL' }] });
  row('event_msg', { type: 'token_count', info: { total_token_usage: token(1000, 100, 100, 15), last_token_usage: token(1000, 100, 100, 15) } });
  row('event_msg', { type: 'token_count', info: { total_token_usage: token(1000, 100, 100, 15), last_token_usage: token(1000, 100, 100, 15) } });
  row('turn_context', { model: 'gpt-6.2-sol', effort: 'medium' });
  row('event_msg', { type: 'token_count', info: { total_token_usage: token(1300, 230, 120, 45), last_token_usage: token(300, 130, 20, 30) } });
  return { lines, row, text: () => lines.map(value => JSON.stringify(value)).join('\n') + '\n' };
}

export function taskRolloutFixture(at: number, thread: string, instruction = 'Translate to French: See you tomorrow, team.', inherited = false) {
  const fixture = rolloutFixtures(at, thread, inherited);
  const turn = 'synthetic-task-turn';
  fixture.row('event_msg', { type: 'task_started', turn_id: turn });
  fixture.row('turn_context', { turn_id: turn, model: 'gpt-6.2-astra', effort: 'high' });
  fixture.row('event_msg', { type: 'user_message', kind: 'plain', message: instruction, images: [] });
  fixture.row('event_msg', { type: 'token_count', info: { total_token_usage: token(1800, 280, 120, 45),
    last_token_usage: token(500, 50) } });
  fixture.row('event_msg', { type: 'task_complete', turn_id: turn });
  return fixture;
}

export const serverRateFixture = {
  rateLimits: { limitId: 'codex', primary: { usedPercent: 42, windowDurationMins: 300, resetsAt: (when + 810_000) / 1000 } },
  rateLimitsByLimitId: {
    codex: { limitId: 'codex', primary: { usedPercent: 42, windowDurationMins: 300, resetsAt: (when + 810_000) / 1000 },
      secondary: { usedPercent: 70, windowDurationMins: 10080, resetsAt: (when + 810_000) / 1000 } },
    other: { limitId: 'other', primary: { usedPercent: 72.5, windowDurationMins: null, resetsAt: null } },
  },
};

export function conversationWeek(at: number) {
  const day = 86_400_000, root = 'parcel-main';
  const title = 'Investigate the parcel delivery bot and compare regional pickup schedules before changing the notification sent to weekend couriers';
  const opening = 'We need to update the parcel delivery bot for weekend handoffs. ' +
    'Keep the regional pickup windows visible to couriers and compare the old schedule with the new one. '.repeat(3) +
    'The final handoff goes to the night dispatcher.';
  const task = 'Translate to French: Your parcel is ready for collection.';
  const parent = taskRolloutFixture(at - 2 * day, root, task);
  parent.lines.splice(1, 0, { type: 'event_msg', timestamp: new Date(at - 2 * day).toISOString(),
    payload: { type: 'user_message', kind: 'plain', message: opening } });
  function worker(id: string, parentId: string, nickname: string, time: number, input: number) {
    return [{ type: 'session_meta', payload: { id, session_id: root, cwd: '/repos/parcel-bot',
      source: { subagent: { thread_spawn: { parent_thread_id: parentId, agent_nickname: nickname } } } } },
    { type: 'event_msg', timestamp: new Date(time).toISOString(), payload: { type: 'token_usage_record', thread_id: id,
      response_id: 'reply-' + id, turn_id: 'agent-turn', model: 'gpt-6.2-sol', usage: token(input, 200) } }]
      .map(row => JSON.stringify(row)).join('\n');
  }
  return { root, title, opening, task, files: [parent.text(), worker('parcel-east', root, 'Eastern routes', at - day, 7200),
    worker('parcel-night', 'parcel-east', 'Night handoffs', at, 4400)] };
}
