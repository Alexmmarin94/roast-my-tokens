import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { createHash } from 'node:crypto';
import { availabilitySchema, quotaSchema } from '../domain/data.ts';
import type { Availability, Quota } from '../domain/data.ts';

type ObjectData = Record<string, unknown>;
const object = (value: unknown): ObjectData => value && typeof value === 'object' ? value as ObjectData : {};
const string = (value: unknown) => typeof value === 'string' && value.length <= 120 ? value : null;

export function parseRateLimits(value: unknown, account: string, at: number): Quota[] {
  const data = object(value), legacy = object(data.rateLimits);
  const buckets = Object.entries(object(data.rateLimitsByLimitId));
  const legacyName = string(legacy.limitId) || 'codex';
  if (!buckets.length && data.rateLimits) buckets.push([legacyName, legacy]);
  const rows: Quota[] = [];
  for (const [fallback, raw] of buckets) {
    const bucket = object(raw), bucketId = string(bucket.limitId) || fallback;
    for (const slot of ['primary', 'secondary']) {
      const window = object(bucket[slot]);
      const duration = window.windowDurationMins ?? null;
      const reset = typeof window.resetsAt === 'number' ? window.resetsAt * 1000 : null;
      const windowId = `${bucketId}:${slot}:${duration ?? 'unknown'}`;
      const sample = quotaSchema.safeParse({
        id: `${account}:${windowId}:${at}`, at, account, window: windowId,
        name: string(bucket.limitName) || (bucketId === 'codex' ? 'Codex' : bucketId),
        used: window.usedPercent, duration, reset, start: null, semantics: 'unknown', provenance: 'provider_reported',
      });
      if (sample.success) rows.push(sample.data);
    }
  }
  return rows;
}

type Rpc = (method: string, params?: object) => Promise<unknown>;

export async function collectAccount(request: Rpc, salt: string, at = Date.now(), withModels = true) {
  const reply = object(await request('account/read', { refreshToken: false }));
  const account = object(reply.account);
  const identity = string(reply.userId) ?? string(account.email);
  if (account.type !== 'chatgpt' || !identity) throw new Error('ChatGPT sign-in was not detected.');
  // The documented protocol does not guarantee a stable workspace ID on every version.
  const key = createHash('sha256').update(salt + JSON.stringify([identity, account.workspaceName ?? null, account.planType ?? null])).digest('hex').slice(0, 24);
  let quotas: Quota[] = [];
  try {
    quotas = parseRateLimits(await request('account/rateLimits/read'), key, at);
  } catch { /* Model availability is still usable when quota is unavailable. */ }
  const models: Availability[] = [];
  let modelsAvailable = false;
  if (withModels) {
    try {
      let cursor: string | null = null;
      for (let page = 0; page < 8; page++) {
        const response = object(await request('model/list', { limit: 100, includeHidden: false, ...(cursor ? { cursor } : {}) }));
        if (!Array.isArray(response.data)) break;
        for (const raw of response.data) {
          const model = object(raw);
          if (model.hidden) continue;
          const efforts = Array.isArray(model.supportedReasoningEfforts)
            ? model.supportedReasoningEfforts.map(item => object(item).reasoningEffort).filter(effort => typeof effort === 'string') : [];
          const parsed = availabilitySchema.safeParse({ id: model.model ?? model.id, name: model.displayName, efforts });
          if (parsed.success) models.push(parsed.data);
        }
        cursor = string(response.nextCursor);
        if (!cursor) { modelsAvailable = true; break; }
      }
    } catch { /* Quota remains usable if model discovery is unavailable. */ }
  }
  if (!quotas.length && !modelsAvailable) throw new Error('No supported Codex account metadata was returned.');
  return { account: key, quotas, models, modelsAvailable };
}

export async function withCodex<T>(work: (request: Rpc) => Promise<T>, executable = 'codex'): Promise<T> {
  const child = spawn(executable, ['app-server'], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
  const reader = createInterface({ input: child.stdout });
  let nextId = 0;
  const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
  const fail = () => {
    for (const waiter of pending.values()) waiter.reject(new Error('Codex App Server is unavailable.'));
    pending.clear();
  };
  child.on('error', fail).on('exit', fail);
  child.stdin.on('error', fail);
  reader.on('line', line => {
    try {
      const reply = object(JSON.parse(line));
      if (typeof reply.id !== 'number') return;
      const waiter = pending.get(reply.id);
      if (!waiter) return;
      pending.delete(reply.id);
      if (reply.error) waiter.reject(new Error('Codex rejected the metadata request.'));
      else waiter.resolve(reply.result);
    } catch { /* Ignore non-protocol output. */ }
  });
  const request: Rpc = (method, params) => new Promise((resolve, reject) => {
    const id = ++nextId;
    const timeout = setTimeout(() => {
      pending.delete(id);
      reject(new Error('Codex metadata request timed out.'));
    }, 8500);
    pending.set(id, { resolve: value => { clearTimeout(timeout); resolve(value); }, reject: error => { clearTimeout(timeout); reject(error); } });
    child.stdin.write(JSON.stringify({ id, method, params }) + '\n');
  });
  try {
    await request('initialize', { clientInfo: { name: 'roast-my-tokens', title: 'RoastMyTokens', version: '0.1.0' } });
    child.stdin.write('{"method":"initialized"}\n');
    return await work(request);
  } finally {
    fail();
    reader.close();
    child.stdin.end();
    child.kill();
  }
}
