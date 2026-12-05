#!/usr/bin/env node
import { existsSync, readFileSync } from 'node:fs';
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
  if (request.method === 'account/rateLimits/read' && process.env.ROAST_FIXTURE_LIMITS_FILE) {
    console.log(JSON.stringify({ id: request.id, result: JSON.parse(readFileSync(process.env.ROAST_FIXTURE_LIMITS_FILE, 'utf8')) })); continue;
  }
  const marker = process.env.ROAST_FIXTURE_LOGIN_MARKER;
  if (marker && request.method === 'account/read' && !existsSync(marker)) {
    console.log(JSON.stringify({ id: request.id, result: { account: null } })); continue;
  }
  if (marker && request.method === 'account/login/start') {
    if (request.params.type !== 'chatgpt') throw new Error('Expected browser sign-in.');
    console.log(JSON.stringify({ id: request.id, result: { type: 'chatgpt', loginId: 'fixture-login', authUrl: 'https://auth.openai.com/synthetic-login' } }));
    const timer = setInterval(() => {
      if (!existsSync(marker)) return;
      clearInterval(timer);
      console.log(JSON.stringify({ method: 'account/login/completed', params: { loginId: 'fixture-login', success: true } }));
    }, 40);
    continue;
  }
  if (!Object.hasOwn(replies, request.method)) throw new Error('Unexpected request.');
  console.log(JSON.stringify({ id: request.id, result: replies[request.method] }));
}
