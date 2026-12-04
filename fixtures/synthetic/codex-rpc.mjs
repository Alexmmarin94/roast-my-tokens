#!/usr/bin/env node
import { createInterface } from 'node:readline';

const reset = Math.floor(Date.now() / 1000) + 3600;
const replies = {
  initialize: { userAgent: 'synthetic fixture' },
  'account/read': { account: { type: 'chatgpt', email: 'synthetic@example.test', planType: 'plus' }, userId: 'synthetic-user' },
  'account/rateLimits/read': { rateLimits: { limitId: 'codex', secondary: { usedPercent: 58, windowDurationMins: 10080, resetsAt: reset } } },
  'model/list': { data: [{
    model: 'gpt-6.2-astra', displayName: 'GPT-6.2 Astra',
    supportedReasoningEfforts: [{ reasoningEffort: 'high' }, { reasoningEffort: 'medium' }],
  }], nextCursor: null },
};
for await (const line of createInterface({ input: process.stdin })) {
  const request = JSON.parse(line);
  if (request.method === 'initialized') continue;
  if (!Object.hasOwn(replies, request.method)) throw new Error('Unexpected request.');
  console.log(JSON.stringify({ id: request.id, result: replies[request.method] }));
}
