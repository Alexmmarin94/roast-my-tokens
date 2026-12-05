import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { randomBytes } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { extname, resolve, sep } from 'node:path';
import { catalog } from '../../packages/policies/catalog.ts';
import { CodexError, collectAccount, startCodexLogin, withCodex } from '../../packages/adapters/app-server.ts';
import type { Availability, Quota } from '../../packages/domain/data.ts';
import { DAY } from '../../packages/domain/analytics.ts';
import { codexExecutable } from './codex.ts';
import type { AccountState } from '../../packages/adapters/app-server.ts';
import { createScanner } from './scan.ts';
import { openStorage } from './storage.ts';


async function requestedIds(request: IncomingMessage): Promise<string[] | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 4096) return null;
    chunks.push(chunk);
  }
  try {
    const input: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!Array.isArray(input) || input.length === 0 || input.length > 20
      || input.some(id => typeof id !== 'string' || id.length === 0 || id.length > 120)) return null;
    return input;
  } catch { return null; }
}

export function startCollector({ port, dist, dataDir, sessionsHome, codexBin, bundledCodex, openLoginUrl, chooseSessionsHome }: {
  port: number; dist: string; dataDir: string; sessionsHome?: string; codexBin?: string; bundledCodex?: string; openLoginUrl?: (url: string) => Promise<void>; chooseSessionsHome?: () => Promise<string | null>;
}) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid loopback port.');
  if (!existsSync(resolve(dist, 'index.html'))) throw new Error('Build the dashboard with npm run build before starting the collector.');
  let codexDirectory = sessionsHome || process.env.CODEX_HOME || resolve(homedir(), '.codex');
  const executable = () => codexExecutable(codexBin, bundledCodex);
  let scan = createScanner(codexDirectory);
  const db = openStorage(dataDir);
  const saltPath = resolve(dataDir, 'account-salt');
  try { writeFileSync(saltPath, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 }); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
  const salt = readFileSync(saltPath, 'utf8');
  const session = randomBytes(32).toString('hex');
  const cookieName = 'rmt_' + port;
  const origins = new Set([`http://127.0.0.1:${port}`, `http://localhost:${port}`]);
  const types: Record<string, string> = {
    '.html': 'text/html;charset=utf-8', '.js': 'text/javascript;charset=utf-8', '.css': 'text/css;charset=utf-8',
    '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2',
  };
  const status = { canChooseFolder: Boolean(chooseSessionsHome), files: 0, gaps: 0, scanAt: null as number | null, account: null as string | null, accountAt: null as number | null,
    plan: null as string | null, workspace: null as string | null, accountState: 'idle' as AccountState, accountError: false, models: [] as Availability[], modelsAt: null as number | null };
  let scanRunning: Promise<Awaited<ReturnType<typeof scan>>['insights']> | null = null;
  let scanningDetails = false;
  let signingIn: Awaited<ReturnType<typeof startCodexLogin>> | null = null;
  let startingLogin: Promise<string> | null = null;
  let accountRunning: Promise<void> | null = null;
  let accountAttempt = 0;
  let retryAfter = 0;
  let accountDelay = 90_000;
  const cutoff = () => Date.now() - catalog.app_defaults.metadata_retention_days * DAY;
  db.save([], [], cutoff());

  async function syncFiles(details: boolean): Promise<Awaited<ReturnType<typeof scan>>['insights']> {
    if (scanRunning && details !== scanningDetails) { await scanRunning.catch(() => {}); return syncFiles(details); }
    scanningDetails = details;
    scanRunning ??= (async () => {
      const next = await scan(details, cutoff());
      db.save(next.rollouts, next.quotas, cutoff());
      next.commit();
      Object.assign(status, { files: next.files, gaps: next.gaps, scanAt: Date.now() });
      return next.insights;
    })().finally(() => { scanRunning = null; });
    return scanRunning;
  }

  function syncAccount(force = false) {
    if (accountRunning) return accountRunning;
    if (startingLogin || signingIn || (!force && (Date.now() < retryAfter || Date.now() - accountAttempt < 90_000))) return Promise.resolve();
    accountAttempt = Date.now();
    accountRunning = (async () => {
      try {
        const update = await withCodex(rpc => collectAccount(rpc, salt, accountAttempt), executable());
        const quotas: Quota[] = update.quotas;
        db.save([], quotas, cutoff());
        if (update.account !== status.account || !update.modelsAvailable) {
          status.models = [];
          status.modelsAt = null;
        }
        if (update.modelsAvailable) {
          status.models = update.models;
          status.modelsAt = accountAttempt;
        }
        Object.assign(status, { account: update.account, plan: update.plan, workspace: update.workspace, accountAt: quotas.length ? accountAttempt : null, accountState: quotas.length ? 'connected' : 'no_quota', accountError: !quotas.length });
        accountDelay = 90_000; retryAfter = 0;
      } catch (error) {
        Object.assign(status, { accountState: error instanceof CodexError ? error.state : 'unavailable', accountError: true, account: null, accountAt: null, plan: null, workspace: null, models: [], modelsAt: null });
        retryAfter = Date.now() + accountDelay;
        accountDelay = Math.min(accountDelay * 2, 15 * 60_000);
      }
    })().finally(() => { accountRunning = null; });
    return accountRunning;
  }

  function beginLogin() {
    if (signingIn) return Promise.resolve(signingIn.url);
    if (startingLogin) return startingLogin;
    if (!['signed_out', 'other_account', 'login_failed'].includes(status.accountState)) throw new Error('Check the current account before signing in.');
    status.accountState = 'signing_in';
    startingLogin = (async () => {
      const login = await startCodexLogin(executable());
      signingIn = login;
      void login.done.then(async success => {
        if (signingIn !== login) return;
        signingIn = null;
        if (success) { await startingLogin; await syncAccount(true); }
        else status.accountState = 'login_failed';
      });
      if (openLoginUrl) await openLoginUrl(login.url).catch(() => undefined);
      return login.url;
    })().catch(error => { status.accountState = 'login_failed'; throw error; }).finally(() => { startingLogin = null; });
    return startingLogin;
  }

  function json(response: ServerResponse, code: number, body: unknown) {
    response.writeHead(code, { 'Content-Type': 'application/json;charset=utf-8', 'Cache-Control': 'no-store' }).end(JSON.stringify(body));
  }
  function authorized(request: IncomingMessage) {
    return request.headers.cookie?.split(';').some(value => value.trim() === `${cookieName}=${session}`);
  }

  const server = createServer(async (request, response) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    try {
      const origin = 'http://' + (request.headers.host ?? '');
      if (!origins.has(origin)) return json(response, 403, { error: 'Invalid host.' });
      if (request.headers.origin && request.headers.origin !== origin) return json(response, 403, { error: 'Invalid origin.' });
      const url = new URL(request.url ?? '/', origin);
      const path = url.pathname;
      if (path.startsWith('/api/')) {
        if (!authorized(request)) return json(response, 403, { error: 'A local dashboard session is required.' });
        if (path === '/api/data' && request.method === 'GET') return json(response, 200, { data: db.read(), status });
        if (request.method !== 'POST' || request.headers.origin !== origin) return json(response, 403, { error: 'A same-origin post is required.' });
        if (path === '/api/scan') {
          const details = url.searchParams.get('insights') === '1';
          const insights = await syncFiles(details);
          return json(response, 200, { data: db.read(), status, ...(details ? { insights } : {}),
            ...(url.searchParams.get('reconcile') === '1' ? { discarded: scan.discardedReadings() } : {}) });
        }
        if (path === '/api/account') { await syncAccount(url.searchParams.get('retry') === '1'); return json(response, 200, { data: db.read(), status }); }
        if (path === '/api/login') return json(response, 200, { url: await beginLogin() });
        if (path === '/api/login/cancel') { const login = signingIn; login?.cancel(); return json(response, 200, { ok: true }); }
        if (path === '/api/folder' && chooseSessionsHome) {
          const folder = await chooseSessionsHome();
          if (folder && folder !== codexDirectory) {
            if (scanRunning) await scanRunning;
            codexDirectory = folder; scan = createScanner(folder);
            Object.assign(status, { scanAt: null, files: 0, gaps: 0 });
          }
          return json(response, 200, { data: db.read(), status, selected: Boolean(folder) });
        }
        if (path === '/api/request') {
          const ids = await requestedIds(request);
          if (!ids || ids.length > 2) return json(response, 400, { error: 'Select a conversation and optional turn.' });
          return json(response, 200, { text: await scan.requestText(ids[0], ids[1] ?? null) });
        }
        if (path === '/api/analyze') {
          const threads = await requestedIds(request);
          if (!threads) return json(response, 400, { error: 'Select up to 20 known sessions.' });
          return json(response, 200, await scan.analyze([...new Set(threads)]));
        }
        if (path === '/api/clear') {
          if (scanRunning || accountRunning || startingLogin) return json(response, 409, { error: 'Collection is still running.' });
          const login = signingIn; signingIn = null; login?.cancel();
          scan = createScanner(codexDirectory);
          accountAttempt = 0;
          retryAfter = 0;
          accountDelay = 90_000;
          Object.assign(status, { files: 0, gaps: 0, scanAt: null, account: null, accountAt: null, plan: null, workspace: null, accountState: 'idle', accountError: false, models: [], modelsAt: null });
          return json(response, 200, { data: db.clear(), status });
        }
        return json(response, 404, { error: 'Unknown route.' });
      }
      if (request.method !== 'GET' && request.method !== 'HEAD') return json(response, 405, { error: 'Method not allowed.' });
      const shell = ['/', '/compact', '/roast'].includes(path);
      const target = resolve(dist, '.' + (shell ? '/index.html' : decodeURIComponent(path)));
      if (!target.startsWith(dist + sep)) return json(response, 404, { error: 'Unknown file.' });
      const meta = await stat(target).catch(() => null);
      if (!meta?.isFile()) return json(response, 404, { error: 'Unknown file.' });
      if (shell) response.setHeader('Set-Cookie', `${cookieName}=${session}; Path=/; HttpOnly; SameSite=Strict`);
      response.writeHead(200, {
        'Content-Type': types[extname(target)] ?? 'application/octet-stream',
        'Content-Length': meta.size,
        'Cache-Control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      });
      if (request.method === 'HEAD') return response.end();
      createReadStream(target).pipe(response);
    } catch {
      if (!response.headersSent) json(response, 500, { error: 'Local collection could not complete.' });
      else response.end();
    }
  });

  return new Promise<typeof server>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}
