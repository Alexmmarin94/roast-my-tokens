import { parseRateLimits } from './limits.ts';
export { parseRateLimits } from './limits.ts';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { createHash } from 'node:crypto';
import { availabilitySchema } from '../domain/data.ts';
import type { Availability, Quota } from '../domain/data.ts';

type ObjectData = Record<string, unknown>;
const object = (value: unknown): ObjectData => value && typeof value === 'object' ? value as ObjectData : {};
const string = (value: unknown) => typeof value === 'string' && value.length <= 120 ? value : null;

type Rpc = (method: string, params?: object) => Promise<unknown>;

export async function collectAccount(request: Rpc, salt: string, at = Date.now(), withModels = true) {
  const reply = object(await request('account/read', { refreshToken: false }));
  const account = object(reply.account);
  const identity = string(reply.userId) ?? string(account.email);
  if (!reply.account) throw new CodexError('signed_out');
  if (account.type !== 'chatgpt') throw new CodexError('other_account');
  if (!identity) throw new CodexError('unavailable');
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
  return { account: key, plan: string(account.planType), workspace: string(account.workspaceName), quotas, models, modelsAvailable };
}

export type AccountState = 'idle' | 'connected' | 'no_quota' | 'signed_out' | 'other_account' | 'missing_cli' | 'unavailable' | 'signing_in' | 'login_failed';
export class CodexError extends Error {
  state: AccountState;
  constructor(state: AccountState) { super(state); this.state = state; }
}

async function openCodex(executable: string, onMessage?: (method: string, params: ObjectData) => void) {
  const child = spawn(executable, ['app-server'], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
  const reader = createInterface({ input: child.stdout });
  let nextId = 0;
  const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
  let ended: CodexError | undefined;
  const completed = Promise.withResolvers<void>();
  function fail(error?: NodeJS.ErrnoException) {
    ended ??= new CodexError(error?.code === 'ENOENT' ? 'missing_cli' : 'unavailable');
    for (const waiter of pending.values()) waiter.reject(ended);
    pending.clear(); completed.resolve();
  }
  child.on('error', fail).on('exit', () => fail());
  child.stdin.on('error', fail);
  reader.on('line', line => {
    let reply: ObjectData;
    try { reply = object(JSON.parse(line)); } catch { return; }
    if (typeof reply.method === 'string' && reply.id == null) { onMessage?.(reply.method, object(reply.params)); return; }
    if (typeof reply.id !== 'number') return;
    const waiter = pending.get(reply.id);
    if (!waiter) return;
    pending.delete(reply.id);
    if (reply.error) waiter.reject(new CodexError('unavailable'));
    else waiter.resolve(reply.result);
  });
  const request: Rpc = (method, params) => new Promise((resolve, reject) => {
    if (ended) { reject(ended); return; }
    const id = ++nextId;
    const timeout = setTimeout(() => { pending.delete(id); reject(new CodexError('unavailable')); }, 12_000);
    pending.set(id, { resolve: value => { clearTimeout(timeout); resolve(value); }, reject: error => { clearTimeout(timeout); reject(error); } });
    child.stdin.write(JSON.stringify({ id, method, params }) + '\n');
  });
  function close() { reader.close(); child.stdin.end(); child.kill(); fail(); }
  try {
    await request('initialize', { clientInfo: { name: 'roast-my-tokens', title: 'RoastMyTokens', version: '0.8.0' } });
    child.stdin.write('{"method":"initialized"}\n');
    return { request, close, closed: completed.promise };
  } catch (error) { close(); throw error; }
}

export async function withCodex<T>(work: (request: Rpc) => Promise<T>, executable = 'codex'): Promise<T> {
  const rpc = await openCodex(executable);
  try { return await work(rpc.request); } finally { rpc.close(); }
}

export async function startCodexLogin(executable = 'codex') {
  const finished = Promise.withResolvers<boolean>();
  let loginId: string | null = null;
  const early = new Map<string, boolean>();
  const rpc = await openCodex(executable, (method, params) => {
    if (method !== 'account/login/completed' || typeof params.loginId !== 'string') return;
    if (loginId === params.loginId) finished.resolve(params.success === true);
    else if (!loginId) early.set(params.loginId, params.success === true);
  });
  try {
    const result = object(await rpc.request('account/login/start', { type: 'chatgpt' }));
    if (result.type !== 'chatgpt' || typeof result.authUrl !== 'string' || typeof result.loginId !== 'string') throw new CodexError('login_failed');
    const url = new URL(result.authUrl);
    if (url.origin !== 'https://auth.openai.com' || url.username || url.password) throw new CodexError('login_failed');
    loginId = result.loginId;
    if (early.has(loginId)) finished.resolve(early.get(loginId)!);
    const timeout = setTimeout(() => finished.resolve(false), 5 * 60_000);
    const done = Promise.race([finished.promise, rpc.closed.then(() => false)]).finally(() => { clearTimeout(timeout); rpc.close(); });
    return { url: url.href, done, cancel: () => finished.resolve(false) };
  } catch (error) { rpc.close(); throw error; }
}
