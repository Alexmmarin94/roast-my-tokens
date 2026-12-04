import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { randomBytes } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { extname, resolve, sep } from 'node:path';
import { catalog } from '../../packages/policies/catalog.ts';
import { collectAccount, withCodex } from '../../packages/adapters/app-server.ts';
import type { Availability, Quota } from '../../packages/domain/data.ts';
import { DAY } from '../../packages/domain/analytics.ts';
import { createScanner } from './scan.ts';
import { openStorage } from './storage.ts';


async function requestedThreads(request: IncomingMessage): Promise<string[] | null> {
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
    return [...new Set(input)];
  } catch { return null; }
}

export function startCollector({ port, dist, dataDir, sessionsHome, codexBin }: {
  port: number; dist: string; dataDir: string; sessionsHome?: string; codexBin?: string;
}) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid loopback port.');
  if (!existsSync(resolve(dist, 'index.html'))) throw new Error('Build the dashboard with npm run build before starting the collector.');
  const codexDirectory = sessionsHome || process.env.CODEX_HOME || resolve(homedir(), '.codex');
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
  const status = { files: 0, gaps: 0, scanAt: null as number | null, account: null as string | null, accountAt: null as number | null,
    accountError: false, models: [] as Availability[], modelsAt: null as number | null };
  let scanRunning: Promise<void> | null = null;
  let accountRunning: Promise<void> | null = null;
  let accountAttempt = 0;
  let retryAfter = 0;
  let accountDelay = 90_000;
  const cutoff = () => Date.now() - catalog.app_defaults.metadata_retention_days * DAY;
  db.save([], [], cutoff());

  function syncFiles() {
    scanRunning ??= (async () => {
      const next = await scan();
      db.save(next.rollouts, [], cutoff());
      next.commit();
      Object.assign(status, { files: next.files, gaps: next.gaps, scanAt: Date.now() });
    })().finally(() => { scanRunning = null; });
    return scanRunning;
  }

  function syncAccount() {
    if (accountRunning) return accountRunning;
    if (Date.now() < retryAfter || Date.now() - accountAttempt < 90_000) return Promise.resolve();
    accountAttempt = Date.now();
    accountRunning = (async () => {
      try {
        const update = await withCodex(rpc => collectAccount(rpc, salt, accountAttempt), codexBin);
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
        Object.assign(status, { account: update.account, accountAt: quotas.length ? accountAttempt : null, accountError: !quotas.length });
        accountDelay = 90_000;
      } catch {
        Object.assign(status, { accountError: true, account: null, models: [], modelsAt: null });
        retryAfter = Date.now() + accountDelay;
        accountDelay = Math.min(accountDelay * 2, 15 * 60_000);
      }
    })().finally(() => { accountRunning = null; });
    return accountRunning;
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
      const path = new URL(request.url ?? '/', origin).pathname;
      if (path.startsWith('/api/')) {
        if (!authorized(request)) return json(response, 403, { error: 'A local dashboard session is required.' });
        if (path === '/api/data' && request.method === 'GET') return json(response, 200, { data: db.read(), status });
        if (request.method !== 'POST' || request.headers.origin !== origin) return json(response, 403, { error: 'A same-origin post is required.' });
        if (path === '/api/scan') { await syncFiles(); return json(response, 200, { data: db.read(), status }); }
        if (path === '/api/account') { await syncAccount(); return json(response, 200, { data: db.read(), status }); }
        if (path === '/api/analyze') {
          const threads = await requestedThreads(request);
          if (!threads) return json(response, 400, { error: 'Select up to 20 known sessions.' });
          return json(response, 200, await scan.analyze(threads));
        }
        if (path === '/api/clear') {
          if (scanRunning || accountRunning) return json(response, 409, { error: 'Collection is still running.' });
          scan = createScanner(codexDirectory);
          accountAttempt = 0;
          retryAfter = 0;
          accountDelay = 90_000;
          Object.assign(status, { files: 0, gaps: 0, scanAt: null, account: null, accountAt: null, accountError: false, models: [], modelsAt: null });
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
