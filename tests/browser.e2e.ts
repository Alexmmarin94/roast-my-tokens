import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { get } from 'node:http';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { rolloutFixtures, taskRolloutFixture } from '../fixtures/synthetic/contracts.ts';

async function localPort() {
  const server = createServer().listen(0, '127.0.0.1');
  return await new Promise<number>((resolve, reject) => {
    server.once('error', reject);
    server.once('listening', () => {
      const address = server.address();
      if (!address || typeof address === 'string') return reject(new Error('Invalid test address.'));
      server.close(error => error ? reject(error) : resolve(address.port));
    });
  });
}

test('production dashboard works across viewports with local and offline data', { timeout: 60_000 }, async () => {
  const directory = await mkdtemp(join(tmpdir(), 'roast-browser-'));
  const sessions = join(directory, 'sessions');
  await mkdir(sessions);
  const at = Date.now() - 10_000;
  const file = join(sessions, 'rollout-first.jsonl');
  await writeFile(file, taskRolloutFixture(at, 'synthetic-alpha').text());
  await writeFile(join(directory, 'session_index.jsonl'), JSON.stringify({ id: 'synthetic-alpha', thread_name: 'Translate the launch invitation' }) + '\n');
  await writeFile(join(sessions, 'rollout-second.jsonl'), rolloutFixtures(at - 500, 'synthetic-beta').text());
  await writeFile(join(sessions, 'rollout-third.jsonl'), rolloutFixtures(at - 800, 'synthetic-gamma').text());
  const port = await localPort();
  const url = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ['apps/collector/server.ts', '--port', String(port), '--sessions-home', directory,
    '--data-dir', join(directory, 'data'), '--codex-bin', resolve('fixtures/synthetic/codex-rpc.mjs')], { stdio: ['ignore', 'pipe', 'pipe'] });
  const ended = new Promise(resolve => child.once('close', resolve));
  try {
    await new Promise<void>((resolve, reject) => {
      child.stdout.once('data', () => resolve());
      child.once('error', reject);
      child.once('exit', code => reject(new Error('Collector exited before serving: ' + code)));
    });
    assert.equal((await fetch(url + '/api/data')).status, 403);
    const malformedHostStatus = await new Promise((resolve, reject) => {
      get(url + '/', { headers: { Host: 'stranger.example.test' } }, response => {
        response.resume(); resolve(response.statusCode);
      }).on('error', reject);
    });
    assert.equal(malformedHostStatus, 403);
    const browser = await chromium.launch({ executablePath: process.env.ROAST_CHROMIUM || undefined, args: ['--no-sandbox'] });
    try {
      const context = await browser.newContext({ viewport: { width: 1024, height: 600 } });
      const page = await context.newPage();
      const errors: string[] = [];
      page.on('pageerror', error => errors.push(error.message));
      page.on('console', message => {
        if (message.type() === 'error' && message.text().includes('violates the following Content Security Policy')) errors.push(message.text());
      });
      await page.goto(url + '/compact');
      await page.getByRole('heading', { name: 'Your usage.' }).waitFor();
      await page.getByRole('button', { name: 'Expand usage chart' }).waitFor();
      const roastButton = page.getByRole('button', { name: 'Roast my usage' });
      const button = await roastButton.boundingBox();
      assert.ok(button && button.y + button.height < 600);
      const cookie = (await context.cookies()).find(item => item.name.startsWith('rmt_'));
      assert.ok(cookie?.httpOnly);
      assert.equal((await fetch(url + '/api/clear', { method: 'POST', headers: {
        Cookie: `${cookie.name}=${cookie.value}`, Origin: 'https://stranger.example.test',
      } })).status, 403);
      await page.getByRole('button', { name: '30 days', exact: true }).click();
      await page.getByRole('button', { name: 'By conversation' }).click();
      await page.getByRole('button', { name: 'Hide conversation titles' }).click();
      await page.getByText('No usage recorded in this period.').waitFor();
      await roastButton.click();
      await page.getByRole('heading', { name: 'Roast me.' }).waitFor();
      await page.getByText('No recorded activity in this period').waitFor();
      assert.equal(await page.getByRole('combobox', { name: 'Data source' }).count(), 0);
      await page.getByRole('button', { name: 'Back to dashboard' }).click();

      await page.getByRole('button', { name: 'Settings', exact: true }).click();
      const settings = page.getByRole('dialog');
      await settings.locator('input[accept=".json,.jsonl"]').setInputFiles(file);
      await settings.getByText('Import saved in this browser.').waitFor();
      await settings.locator('input[name="used"]').fill('32');
      await settings.getByRole('button', { name: 'Save reading' }).click();
      await settings.getByText('Manual reading saved.').waitFor();
      await settings.getByRole('button', { name: 'Close settings' }).click();
      await page.getByLabel('32% used').waitFor();
      await page.locator('.rank-row').filter({ hasText: 'Session -ALPHA' }).waitFor();
      await page.reload();
      await page.getByLabel('32% used').waitFor();
      await page.getByRole('button', { name: 'Settings', exact: true }).click();
      await settings.getByRole('button', { name: 'Connect Codex' }).click();
      await settings.getByText(/Quota checked at/).waitFor();
      await settings.getByText(/Sessions checked at/).waitFor();
      await settings.getByRole('button', { name: 'Close settings' }).click();
      await page.getByRole('combobox', { name: 'Quota account' }).selectOption({ label: await page.getByRole('combobox', { name: 'Quota account' })
        .locator('option').filter({ hasText: 'Codex account' }).innerText() });
      await page.getByLabel('58% used').waitFor();
      await page.getByRole('button', { name: 'By conversation' }).click();
      await page.getByRole('button', { name: 'Show conversation titles' }).click();
      await page.locator('.rank-row').filter({ hasText: 'Translate the launch invitation' }).waitFor();
      if (Date.now() >= Date.parse('2026-12-05T00:00:00Z')) {
        await page.getByRole('button', { name: 'Roast my usage' }).click();
        assert.equal(await page.getByRole('button', { name: 'Analyze selected sessions' }).count(), 0);
        await page.getByRole('heading', { name: 'You put GPT-6.2 Astra on high effort to translate 4 words into French. Did each word need its own interpreter?' }).waitFor();
        await page.getByText('How we got this tip', { exact: true }).first().click();
        await page.getByText('Savings and quality are untested.', { exact: false }).first().waitFor();
        await page.getByRole('button', { name: 'Back to dashboard' }).click();
      }
      await page.evaluate(async () => { await navigator.serviceWorker.ready; });
      await context.setOffline(true);
      await page.reload();
      await page.getByRole('heading', { name: 'Your usage.' }).waitFor();
      await page.getByText('Last recorded quota', { exact: true }).waitFor();
      await context.setOffline(false);
      await page.getByRole('button', { name: 'Settings', exact: true }).click();
      await settings.getByText(/Local collector available/).waitFor();
      await settings.getByRole('button', { name: 'Clear history' }).click();
      await settings.getByRole('button', { name: 'Confirm deletion' }).click();
      await settings.getByText('History cleared.').waitFor();
      await settings.getByRole('button', { name: 'Close settings' }).click();
      await page.getByText('Quota unavailable', { exact: true }).waitFor();
      for (const [width, height] of [[1440, 900], [600, 1024], [480, 600], [390, 844]]) {
        await page.setViewportSize({ width, height });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Horizontal overflow at ${width} × ${height}`);
      }
      assert.deepEqual(errors, []);
      await context.close();
    } finally { await browser.close(); }
  } finally { child.kill(); await ended; await rm(directory, { recursive: true, force: true }); }
});

test('browser demo handles imports without collector or third-party requests', { timeout: 30_000 }, async () => {
  const port = await localPort();
  const origin = `http://127.0.0.1:${port}`;
  const server = await preview({
    mode: 'browser-demo', build: { outDir: resolve('dist-demo') },
    preview: { host: '127.0.0.1', port, strictPort: true },
  });
  try {
    const browser = await chromium.launch({ executablePath: process.env.ROAST_CHROMIUM || undefined, args: ['--no-sandbox'] });
    try {
      const page = await browser.newPage();
      const requests: string[] = [];
      const date = new Date('2026-12-05T20:24:00Z');
      page.on('request', request => requests.push(request.url()));
      await page.clock.setFixedTime(date);
      await page.goto(origin);
      assert.equal(await page.locator('html').getAttribute('lang'), 'en');
      await page.getByRole('button', { name: 'By conversation' }).click();
      const greeting = 'Translate a one-line greeting', edit = 'Clean up typos in a sentence';
      const row = (name: string) => page.locator('.rank-row').filter({ hasText: name });
      for (const name of [greeting, edit]) {
        assert.equal(await row(name).getAttribute('aria-expanded'), 'false');
        await page.getByRole('button', { name: 'Exclude ' + name, exact: true }).click();
        await page.getByRole('list', { name: 'Excluded conversations' }).getByRole('button', { name: 'Restore ' + name }).waitFor();
        assert.equal(await row(name).count(), 0);
      }
      await page.getByRole('button', { name: 'Hide conversation titles' }).click();
      assert.doesNotMatch(await page.getByRole('list', { name: 'Excluded conversations' }).innerText(), /greeting|typos/);
      await page.reload();
      await page.getByRole('button', { name: 'By conversation' }).click();
      await page.getByRole('button', { name: 'Restore excluded (2)' }).click();
      await page.getByRole('button', { name: 'Show conversation titles' }).click();
      await page.getByRole('button', { name: 'Restore ' + greeting, exact: true }).click();
      await row(greeting).waitFor();
      assert.equal(await row(edit).count(), 0);
      await page.getByRole('button', { name: 'Restore excluded (1)' }).waitFor();
      await page.getByRole('button', { name: 'Restore ' + edit, exact: true }).click();
      await row(edit).waitFor();
      assert.equal(await page.getByRole('button', { name: /Restore excluded/ }).count(), 0);
      await page.getByRole('button', { name: 'Roast my usage' }).click();
      await page.getByRole('heading', { name: 'You put GPT-6.2 Astra on high effort to translate 3 words into French. Did each word need its own interpreter?' }).waitFor();
      assert.equal(await page.locator('.finding').count(), 5);
      await page.getByRole('button', { name: 'Day', exact: true }).click();
      assert.equal(await page.locator('.finding').count(), 3);
      for (const range of ['Week', 'Month', 'Cycle']) {
        await page.getByRole('button', { name: range, exact: true }).click();
        assert.equal(await page.locator('.finding').count(), 5);
      }
      assert.equal(await page.getByRole('group', { name: 'Tone' }).count(), 0);
      await page.getByRole('button', { name: 'Settings', exact: true }).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByText('Browser-only mode. Imports and manual readings stay in this browser.').waitFor();
      assert.equal(await dialog.getByLabel('Read quota and available models from Codex').count(), 0);
      await dialog.locator('input[accept=".json,.jsonl"]').setInputFiles({
        name: 'synthetic-session.jsonl', mimeType: 'application/jsonl',
        buffer: Buffer.from(rolloutFixtures(+date - 10_000).text()),
      });
      await dialog.getByText('Import saved in this browser.').waitFor();
      await dialog.getByRole('button', { name: 'Close settings' }).click();
      await page.getByRole('button', { name: 'Back to dashboard' }).click();
      await page.getByText('Last 7 days · Imported metadata').waitFor();
      assert.ok(requests.length > 0);
      for (const request of requests) {
        const url = new URL(request);
        assert.equal(url.origin, origin);
        assert.ok(!url.pathname.startsWith('/api/'));
      }
    } finally { await browser.close(); }
  } finally { await server.close(); }
});

test('exclusion preserves period shares, recalculation is optional and a missing cycle can be adjusted in place', { timeout: 45_000 }, async () => {
  const port = await localPort();
  const server = await preview({ mode: 'browser-demo', build: { outDir: resolve('dist-demo') },
    preview: { host: '127.0.0.1', port, strictPort: true } });
  try {
    const browser = await chromium.launch({ executablePath: process.env.ROAST_CHROMIUM || undefined, args: ['--no-sandbox'] });
    try {
      const page = await browser.newPage({ viewport: { width: 1360, height: 900 } });
      await page.clock.setFixedTime(new Date('2026-12-05T12:15:00Z'));
      await page.goto('http://127.0.0.1:' + port);
      const button = (name: string) => page.getByRole('button', { name, exact: true });
      await button('Settings').click();
      const entry = (thread: string, day: string, count: number, parent: string | null = null) => ({
        id: thread + day, at: Date.parse(day + 'T09:30:00Z'), thread, parent, origin: parent ? 'agents' : 'codex',
        model: 'gpt-6.2-sol', effort: 'medium', speed: null, account: null, method: 'response', provenance: 'locally_observed',
        tokens: { input: count, output: 0, cached: null, reasoning: null },
      });
      const events = [entry('alpha', '2026-12-05', 100), entry('alpha', '2026-12-04', 300), entry('alpha', '2026-11-20', 1000),
        entry('beta', '2026-12-03', 400), entry('worker', '2026-12-05', 200, 'beta')];
      await page.getByRole('dialog').locator('input[accept=".json,.jsonl"]').setInputFiles({ name: 'shares.json',
        mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ version: 1, events, quotas: [] })) });
      await page.getByText('Import saved in this browser.').waitFor();
      await button('Close settings').click(); await button('By conversation').click();
      const alpha = page.locator('#thread-alpha'), beta = page.locator('#thread-beta');
      const rankShare = (row: typeof alpha) => row.locator('.rank-value small').innerText();
      const day = (label: string) => page.getByRole('group', { name: 'Observed token usage' })
        .getByRole('button', { name: new RegExp('^' + label + ',') });
      const caption = page.locator('.chart-value');
      assert.equal(await button('Full period').getAttribute('aria-pressed'), 'true');
      assert.equal(await rankShare(alpha), '40%'); assert.equal(await rankShare(beta), '60%');
      assert.equal(await beta.getAttribute('aria-expanded'), 'false');
      await button('Exclude Untitled conversation · beta').click();
      assert.equal(await rankShare(alpha), '40%');
      assert.equal(await alpha.locator('.rank-bar i').evaluate(el => (el as HTMLElement).style.width), '40%');
      await page.getByRole('list', { name: 'Excluded conversations' }).getByText('600 tokens · 60% of period total').waitFor();
      await alpha.click();
      await page.locator('.rank-detail').getByText(/40% of period total \(1,000 tokens\)/).waitFor();
      await day('Dec 4').hover(); await caption.getByText('Dec 4 · 300 tokens · 30% of period total').waitFor();
      assert.ok((await day('Dec 4').locator('.bar-track').boundingBox())!.height >= 200);
      await day('Dec 3').focus(); await caption.getByText('Dec 3 · 0 tokens · 0% of period total').waitFor();
      await day('Dec 2').focus(); await caption.getByText('Dec 2 · No recorded activity').waitFor();
      await page.getByText('View daily values', { exact: true }).click();
      await page.getByRole('row').filter({ has: page.getByRole('cell', { name: 'Dec 4', exact: true }) }).getByRole('cell', { name: '30%' }).waitFor();
      await page.getByText('View daily values', { exact: true }).click();
      await button('Today').click(); assert.equal(await rankShare(alpha), '33.3%');
      await button('30 days').click(); assert.equal(await rankShare(alpha), '70%');
      await day('Dec 4').click(); await caption.getByText('Dec 4 · 300 tokens · 15% of period total').waitFor();
      await button('7 days').click(); await button('Included only').click();
      assert.equal(await alpha.locator('.rank-value strong').innerText(), '400');
      assert.equal(await rankShare(alpha), '100%');
      await day('Dec 4').focus(); await caption.getByText('Dec 4 · 300 tokens · 75% of included tokens').waitFor();
      await button('Exclude Untitled conversation · alpha').click();
      await page.getByText('All conversations with activity in this period are excluded.').waitFor();
      assert.doesNotMatch(await page.locator('main').innerText(), /NaN|Infinity/);
      await button('Restore Untitled conversation · alpha').click();
      assert.equal(await rankShare(alpha), '100%');
      await page.reload(); await button('By conversation').click();
      assert.equal(await button('Included only').getAttribute('aria-pressed'), 'true');
      assert.equal(await rankShare(alpha), '100%');
      await button('Full period').click(); await button('Cycle').click();
      const cycle = page.getByRole('region', { name: 'Activity cycle' });
      await cycle.getByText('Showing the last 7 days').waitFor();
      assert.equal(await page.locator('.day-column').count(), 7);
      await button('Set cycle start').click(); await cycle.locator('input').fill('2026-12-04T00:00'); await button('Apply start').click();
      await cycle.getByText('Start set on this device.').waitFor();
      assert.equal(await page.locator('.day-column').count(), 2);
      assert.equal(await rankShare(alpha), '66.7%');
      await day('Dec 4').focus(); await caption.getByText('Dec 4 · 300 tokens · 50% of period total').waitFor();
      await button('Roast my usage').click(); await button('Cycle').click();
      await cycle.getByText('Start set on this device.').waitFor();
      await page.reload(); await button('Cycle').click(); await cycle.getByText('Start set on this device.').waitFor();
      await button('Back to dashboard').click(); await button('Cycle').click();
      await button('Use automatic dates').click();
      await cycle.getByText('Showing the last 7 days').waitFor();
      assert.equal(await page.locator('.day-column').count(), 7);
    } finally { await browser.close(); }
  } finally { await server.close(); }
});

test('one desktop connection uses the last recorded quota, completes sign-in and restores automatic tips on reopen', { timeout: 55_000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'roast-connect-'));
  const sessions = join(dir, 'sessions');
  await mkdir(sessions);
  const file = taskRolloutFixture(Date.now() - 10_000, 'local-session', '¿Puedes traducir al inglés: Nos vemos mañana?');
  file.row('event_msg', { type: 'token_count', info: null, rate_limits: { secondary: { used_percent: 67, window_minutes: 10080, resets_at: Math.floor(Date.now() / 1000) + 3600 } } });
  await writeFile(join(sessions, 'rollout-local.jsonl'), file.text());
  await writeFile(join(dir, 'session_index.jsonl'), JSON.stringify({ id: 'local-session', thread_name: 'Local invitation draft' }));
  const marker = join(dir, 'signed-in');
  const port = await localPort();
  const url = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, ['apps/collector/server.ts', '--port', String(port), '--sessions-home', dir,
    '--data-dir', join(dir, 'app'), '--codex-bin', resolve('fixtures/synthetic/codex-rpc.mjs')],
  { env: { ...process.env, ROAST_FIXTURE_LOGIN_MARKER: marker }, stdio: ['ignore', 'pipe', 'pipe'] });
  const ended = new Promise(resolve => server.once('close', resolve));
  try {
    await new Promise<void>((ready, reject) => { server.stdout.once('data', () => ready()); server.once('error', reject); server.once('exit', () => reject(new Error('Collector exited before startup.'))); });
    const browser = await chromium.launch({ executablePath: process.env.ROAST_CHROMIUM || undefined, args: ['--no-sandbox'] });
    try {
      const page = await browser.newPage();
      await page.goto(url);
      await page.getByRole('button', { name: 'Connect Codex' }).click();
      await page.getByLabel('67% used').waitFor();
      await page.getByText('Codex session log · account unknown').waitFor();
      await page.getByRole('button', { name: 'Sign in with ChatGPT' }).click();
      await page.getByRole('link', { name: 'Continue in browser' }).waitFor();
      assert.equal(await page.getByRole('link', { name: 'Continue in browser' }).getAttribute('href'), 'https://auth.openai.com/synthetic-login');
      await writeFile(marker, 'completed');
      await page.getByLabel('58% used').waitFor();
      await page.getByRole('button', { name: 'Roast my usage' }).click();
      const heading = page.getByRole('heading', { name: 'You put GPT-6.2 Astra on high effort to translate 3 words into English. Did each word need its own interpreter?' });
      await heading.waitFor();
      assert.match(await page.locator('.finding').first().innerText(), /Local invitation draft/);
      await page.reload(); await heading.waitFor();
      const metadata = await page.evaluate(async () => (await fetch('/api/data')).text());
      assert.doesNotMatch(metadata, /Local invitation draft|Nos vemos mañana|synthetic-login/);
    } finally { await browser.close(); }
  } finally { server.kill(); await ended; await rm(dir, { recursive: true, force: true, maxRetries: 3 }); }
});

test('dashboard shows daily bars, one-reading pace and the root conversation behind a delegated roast', { timeout: 55_000 }, async () => {
  const { conversationWeek } = await import('../fixtures/synthetic/contracts.ts');
  const dir = await mkdtemp(join(tmpdir(), 'roast-week-')), sessions = join(dir, 'sessions');
  await mkdir(sessions);
  const at = Date.now() - 15_000, fixture = conversationWeek(at), limitFile = join(dir, 'account.json');
  for (const [i, body] of fixture.files.entries()) await writeFile(join(sessions, 'rollout-' + i + '.jsonl'), body);
  await writeFile(join(dir, 'session_index.jsonl'), JSON.stringify({ id: fixture.root, thread_name: fixture.title }));
  const reset = Math.floor(at / 1000) + 4 * 86400;
  const limits = (percent: number, extra: boolean, resetsAt = reset) => ({ rateLimits: { limitId: 'codex',
    secondary: { usedPercent: percent, windowDurationMins: 10080, resetsAt } },
    rateLimitsByLimitId: extra ? { 'review-only': { primary: { usedPercent: 87, windowDurationMins: 300, resetsAt: reset } } } : {} });
  await writeFile(limitFile, JSON.stringify(limits(50, true)));
  const port = await localPort(), origin = 'http://127.0.0.1:' + port;
  const child = spawn(process.execPath, ['apps/collector/server.ts', '--port', String(port), '--sessions-home', dir,
    '--data-dir', join(dir, 'app'), '--codex-bin', resolve('fixtures/synthetic/codex-rpc.mjs')],
  { env: { ...process.env, ROAST_FIXTURE_LIMITS_FILE: limitFile }, stdio: ['ignore', 'pipe', 'pipe'] });
  const ended = new Promise(resolve => child.once('close', resolve));
  try {
    await new Promise<void>((ok, fail) => { child.stdout.once('data', () => ok()); child.once('error', fail); child.once('exit', () => fail(new Error('Collector exited before startup.'))); });
    const browser = await chromium.launch({ executablePath: process.env.ROAST_CHROMIUM || undefined, args: ['--no-sandbox'] });
    try {
      const page = await browser.newPage({ viewport: { width: 1024, height: 650 } });
      await page.goto(origin + '/compact'); await page.getByRole('button', { name: 'Connect Codex' }).click();
      await page.getByLabel('50% used', { exact: true }).waitFor();
      await page.getByText('To make it to reset, aim for about 12.5% of your full weekly allowance per day.').waitFor();
      await page.getByLabel('87% used').waitFor();
      await writeFile(limitFile, JSON.stringify(limits(56, false)));
      await page.getByRole('button', { name: 'Refresh', exact: true }).click();
      await page.getByLabel('56% used', { exact: true }).waitFor();
      assert.equal(await page.getByLabel('87% used').count(), 0);
      await page.getByRole('button', { name: 'Cycle', exact: true }).click();
      await page.getByText('Start estimated from the recorded reset and window length.').waitFor();
      assert.equal(await page.locator('.token-bar').count(), 3);
      await page.getByRole('button', { name: 'Set cycle start' }).click();
      await page.getByRole('button', { name: 'Apply start' }).click();
      await page.getByText('Start set on this device.').waitFor();
      await writeFile(limitFile, JSON.stringify(limits(56, false, reset + 3600)));
      await page.getByRole('button', { name: 'Refresh', exact: true }).click();
      await page.getByText('Start estimated from the recorded reset and window length.').waitFor();
      await page.getByRole('button', { name: '7 days', exact: true }).click();
      const columns = page.getByRole('group', { name: 'Observed token usage' }).getByRole('button');
      assert.equal(await columns.count(), 7); assert.equal(await page.locator('.token-bar').count(), 3);
      assert.equal(await page.locator('.no-record').count(), 4);
      for (const bar of await page.locator('.token-bar').all()) {
        const box = await bar.boundingBox(); assert.ok(box && box.width > 5 && box.height >= 2);
      }
      const day = columns.filter({ has: page.locator('.token-bar') }).first();
      await day.focus(); await page.locator('.chart-value').getByText(/2,080 tokens/).waitFor();
      await page.getByRole('button', { name: '30 days', exact: true }).click(); assert.equal(await columns.count(), 30);
      await page.getByRole('button', { name: '7 days', exact: true }).click();
      await page.getByRole('button', { name: 'By conversation' }).click();
      assert.equal(await page.locator('.rank-row').count(), 1);
      const row = page.getByRole('button').filter({ hasText: fixture.title });
      await row.click();
      await page.locator('.rank-detail').getByRole('heading', { name: fixture.title, exact: true }).waitFor();
      await page.getByText('Agent · Eastern routes · 7,400 tokens').waitFor();
      await page.getByText('Agent · Night handoffs · 4,600 tokens').waitFor();
      await page.getByRole('button', { name: 'Read full request' }).click();
      await page.locator('blockquote').getByText(fixture.opening, { exact: true }).waitFor();
      await page.getByRole('button', { name: 'Roast my usage' }).click();
      const agent = page.getByRole('article').filter({ has: page.getByRole('heading', { name: '2 agents used 85% of this chat’s tokens. Nice of the parent thread to put its name on the group project.' }) });
      await agent.getByText('2 linked agents accounted for 12,000 of this conversation’s 14,080 observed tokens (85%).').waitFor();
      await agent.getByRole('heading', { name: 'Why this matters' }).waitFor();
      const translation = page.getByRole('article').filter({ has: page.getByRole('heading', { name: /to translate 6 words into French/ }) });
      await translation.getByText(fixture.task, { exact: true }).waitFor();
      await agent.getByRole('button', { name: fixture.title }).click();
      await page.getByRole('heading', { name: fixture.title, exact: true }).waitFor();
      assert.equal(await row.getAttribute('aria-expanded'), 'true');
      await page.getByRole('button', { name: 'Exclude ' + fixture.title, exact: true }).click();
      await page.getByText('All conversations with activity in this period are excluded.').waitFor();
      await page.getByRole('button', { name: 'Restore ' + fixture.title, exact: true }).click();
      await page.getByText('Agent · Eastern routes · 7,400 tokens').waitFor();
      await page.getByText('Agent · Night handoffs · 4,600 tokens').waitFor();
      await page.getByRole('button', { name: 'Hide conversation titles' }).click();
      await page.getByRole('button', { name: 'Roast my usage' }).click();
      assert.doesNotMatch(await page.locator('main').innerText(), /weekend couriers|night dispatcher|parcel is ready for collection|Eastern routes/);
      const metadata = await page.evaluate(async () => (await fetch('/api/data')).text());
      assert.doesNotMatch(metadata, /weekend couriers|night dispatcher|parcel is ready for collection|Eastern routes/);
    } finally { await browser.close(); }
  } finally { child.kill(); await ended; await rm(dir, { recursive: true, force: true, maxRetries: 3 }); }
});

test('after a reset the dashboard recovers paginated conversations, removes old replayed usage, and grounds a batch tip in both requests', { timeout: 55_000 }, async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const { resetConversations } = await import('../fixtures/synthetic/contracts.ts');
  const dir = await mkdtemp(join(tmpdir(), 'roast-renewal-')), data = join(dir, 'data');
  const sessions = join(dir, 'sessions'), archive = join(dir, 'archived_sessions');
  await Promise.all([mkdir(data), mkdir(sessions), mkdir(archive)]);
  const now = Date.now() - 15000, sample = resetConversations(now);
  await Promise.all([writeFile(join(sessions, 'rollout-review.jsonl'), sample.review), writeFile(join(archive, 'rollout-next.jsonl'), sample.batch),
    writeFile(join(sessions, 'rollout-fork.jsonl'), sample.fork), writeFile(join(archive, 'rollout-idle.jsonl'), sample.idle), writeFile(join(sessions, 'rollout-replay.jsonl'), sample.replay)]);
  await writeFile(join(dir, 'session_index.jsonl'), Object.entries({ review: 'Review intent labels', fork: 'A separate user conversation',
    old: 'Inactive before reset', missing: 'Review without token readings' }).map(([id, thread_name]) => JSON.stringify({id, thread_name})).join('\n'));
  const history = new DatabaseSync(join(dir, 'thread_history_1.sqlite'));
  history.exec('CREATE TABLE thread_turns(thread_id TEXT, turn_id TEXT, first_user_item_id TEXT, started_at INTEGER)');
  history.prepare('INSERT INTO thread_turns VALUES (?,?,?,?)').run('missing', 'uncounted', 'user', Math.floor(now / 1000));
  history.close();
  // Simulate v0.7 having charged an old cumulative counter when the session was reopened.
  const db = new DatabaseSync(join(data, 'usage.sqlite'));
  db.exec('CREATE TABLE events (id TEXT PRIMARY KEY, thread TEXT NOT NULL, at INTEGER NOT NULL, body TEXT NOT NULL)');
  const replayAt = now - 1000, phantom = { id: 'codex:old:delta:' + replayAt + ':29000/300', at: replayAt, thread: 'old', origin: 'codex',
    parent: null, model: null, effort: null, speed: null, account: null, method: 'cumulative_delta', provenance: 'locally_observed',
    tokens: { input: 29000, output: 300, cached: null, reasoning: null } };
  db.prepare('INSERT INTO events VALUES (?,?,?,?)').run(phantom.id, phantom.thread, phantom.at, JSON.stringify(phantom)); db.close();
  const limitFile = join(dir, 'limits.json'), resetsAt = Math.floor(sample.start / 1000) + 7 * 86400;
  await writeFile(limitFile, JSON.stringify({rateLimits:{limitId:'codex',secondary:{usedPercent:6,windowDurationMins:10080,resetsAt}}}));
  const port = await localPort();
  const child = spawn(process.execPath, ['apps/collector/server.ts', '--port', String(port), '--sessions-home', dir,
    '--data-dir', data, '--codex-bin', resolve('fixtures/synthetic/codex-rpc.mjs')], { env: { ...process.env, ROAST_FIXTURE_LIMITS_FILE: limitFile }, stdio: ['ignore', 'pipe', 'pipe'] });
  const ended = new Promise(resolve => child.once('close', resolve));
  try {
    await new Promise<void>((ok, fail) => { child.stdout.once('data', () => ok()); child.once('error', fail); child.once('exit', () => fail(new Error('Collector exited before startup.'))); });
    const browser = await chromium.launch({ executablePath: process.env.ROAST_CHROMIUM || undefined, args: ['--no-sandbox'] });
    try {
      const page = await browser.newPage();
      const button = (name: string) => page.getByRole('button', { name, exact: true });
      await page.goto('http://127.0.0.1:' + port);
      await button('Settings').click();
      await page.getByRole('dialog').locator('input[accept=".json,.jsonl"]').setInputFiles({ name: 'previous-import.json', mimeType:'application/json',
        buffer: Buffer.from(JSON.stringify({version:1, events:[phantom], quotas:[]})) });
      await page.getByText('Import saved in this browser.').waitFor();
      await button('Close settings').click(); await button('Connect Codex').click();
      await page.getByLabel('6% used', {exact:true}).waitFor();
      await button('Cycle').click(); await button('By conversation').click();
      await page.getByText('2 conversations with measured tokens · Weekly').waitFor();
      const rows = page.locator('.rank-row');
      assert.equal(await rows.count(), 2);
      await rows.filter({hasText:'A separate user conversation'}).waitFor();
      assert.equal(await rows.filter({hasText:'Inactive before reset'}).count(), 0);
      await page.getByText('Conversations with activity but no measured tokens (1)').waitFor();
      await page.locator('.cycle-coverage li').getByText(/Review without token readings/).waitFor();
      await page.locator('#thread-review').click(); await page.locator('.rank-detail').getByText(/36,940 tokens across 3 records/).waitFor();
      await button('Exclude Review intent labels').click();
      await button('Included only').click(); await button('Restore Review intent labels').click();
      await page.getByText('2 conversations with measured tokens · Weekly').waitFor();
      await button('Roast my usage').click();
      const tip = page.getByRole('article').filter({ has: page.getByText('Earlier request that set the task', {exact:true}) });
      await tip.getByText(sample.earlier, {exact:true}).waitFor(); await tip.getByText('Otra tanda más.', {exact:true}).waitFor();
      await tip.getByText(/36,040 observed tokens/).waitFor(); await tip.getByText(/Next batch, same criteria/).waitFor();
      assert.doesNotMatch(await page.locator('main').innerText(), /write a handoff|relevant files|fresh thread/i);
      await button('Back to dashboard').click();
      await writeFile(limitFile, JSON.stringify({ rateLimits: { limitId: 'codex', primary: { usedPercent: 18, windowDurationMins: 300, resetsAt: Math.floor(Date.now()/1000) + 3600 } } }));
      await button('Refresh').click(); await page.getByLabel('18% used', { exact: true }).waitFor();
      assert.equal(await page.getByLabel('6% used', { exact: true }).count(), 0);
      await page.getByText('2 conversations with measured tokens · Weekly').waitFor();
      await button('Hide conversation titles').click();
      assert.doesNotMatch(await page.locator('main').innerText(), /Review intent labels|A separate user conversation|Review without token readings/);
      const exported = await page.evaluate(async () => (await fetch('/api/data')).text());
      assert.doesNotMatch(exported, /Otra tanda|primer lote|Review without token readings/);
    } finally { await browser.close(); }
  } finally { child.kill(); await ended; await rm(dir, {recursive:true, force:true, maxRetries:3}); }
});
