import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { conversationWeek } from '../fixtures/synthetic/contracts.ts';
import { readdirSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { _electron } from 'playwright';

function appExecutable() {
  const output = resolve('desktop-release');
  if (process.platform === 'darwin') {
    const installedApp = process.env.ROAST_TEST_MAC_APP;
    assert.ok(installedApp, 'Pass the app copied from the mounted release DMG.');
    return join(installedApp, 'Contents', 'MacOS', 'RoastMyTokens');
  }
  if (process.platform === 'win32') return join(output, 'win-unpacked', 'RoastMyTokens.exe');
  const linuxDir = readdirSync(output).find(dir => dir.startsWith('linux') && dir.endsWith('unpacked'));
  return join(output, linuxDir ?? 'linux-unpacked', 'roast-my-tokens');
}

test('installed app opens its own local dashboard with demo mode absent', { timeout: 60_000 }, async () => {
  const profile = await mkdtemp(join(tmpdir(), 'roast-desktop-'));
  try {
    const sessionsHome = join(profile, 'codex-home');
    await mkdir(join(sessionsHome, 'sessions'), { recursive: true });
    const at = Date.now() - 15_000, fixture = conversationWeek(at);
    const rate = { type: 'event_msg', timestamp: new Date(at).toISOString(), payload: { type: 'token_count', info: null,
      rate_limits: { secondary: { used_percent: 67, window_minutes: 10080, resets_at: Math.floor(at / 1000) + 4 * 86400 } } } };
    for (const [index, body] of fixture.files.entries()) await writeFile(join(sessionsHome, 'sessions', 'rollout-' + index + '.jsonl'),
      index === 0 ? body + JSON.stringify(rate) + '\n' : body);
    await writeFile(join(sessionsHome, 'session_index.jsonl'), JSON.stringify({ id: fixture.root, thread_name: fixture.title }));
    const exe = appExecutable();
    const helper = process.platform === 'win32' ? join(dirname(exe), 'resources', 'codex', 'codex.exe')
      : process.platform === 'darwin' ? join(dirname(exe), '..', 'Resources', 'codex', 'codex') : undefined;
    if (helper) assert.match(execFileSync(helper, ['--version'], { encoding: 'utf8', env: { ...process.env, CODEX_HOME: sessionsHome } }), /codex-cli 0\.174\.0/);
    const desktop = await _electron.launch({
      executablePath: exe,
      args: process.platform === 'linux' ? ['--ozone-platform=headless', '--no-sandbox'] : [],
      env: { ...process.env, ROAST_DATA_DIR: profile, CODEX_HOME: sessionsHome, ROAST_CODEX_BIN: '' },
    });
    try {
      const window = await desktop.firstWindow();
      await window.getByRole('heading', { name: 'Your usage.' }).waitFor();
      assert.equal(await window.getByRole('combobox', { name: 'Data source' }).count(), 0);
      await window.getByRole('button', { name: 'Settings', exact: true }).click();
      await window.getByText('Local collector available.', { exact: false }).waitFor();
      assert.equal(await window.getByLabel('Read quota and available models from Codex').isChecked(), false);
      await window.getByRole('dialog').getByRole('button', { name: 'Connect Codex' }).click();
      if (helper) await window.getByRole('dialog').getByRole('button', { name: 'Sign in with ChatGPT' }).waitFor();
      await window.getByRole('button', { name: 'Close settings' }).click();
      await window.getByLabel('67% used').waitFor();
      await window.getByText(/of your full weekly allowance per day/).waitFor();
      await window.getByRole('button', { name: 'Cycle', exact: true }).click();
      await window.getByText('Start estimated from the recorded reset and window length.').waitFor();
      await window.getByRole('button', { name: 'By conversation' }).click();
      await window.getByText('1 conversation with measured tokens · Weekly').waitFor();
      await window.getByRole('button', { name: '7 days', exact: true }).click();
      await window.getByRole('button', { name: 'By conversation' }).click();
      assert.equal(await window.locator('.day-column').count(), 7);
      assert.equal(await window.locator('.token-bar').count(), 3);
      await window.locator('.day-column').filter({ has: window.locator('.token-bar') }).first().focus();
      await window.locator('.chart-value').getByText(/2,080 tokens · 14.8% of period total/).waitFor();
      assert.equal(await window.locator('.rank-row').filter({ hasText: fixture.title }).getAttribute('aria-expanded'), 'false');
      await window.getByRole('button', { name: 'Exclude ' + fixture.title, exact: true }).click();
      await window.getByText('14,080 tokens · 100% of period total').waitFor();
      await window.getByRole('button', { name: 'Restore ' + fixture.title, exact: true }).click();
      await window.getByText('Agent · Night handoffs · 4,600 tokens').waitFor();
      await window.getByRole('button', { name: 'Roast my usage' }).click();
      await window.getByRole('heading', { name: 'You put GPT-6.2 Astra on high effort to translate 6 words into French. Did each word need its own interpreter?' }).waitFor();
      await window.getByText(fixture.task, { exact: true }).waitFor();
      await window.getByText('2 linked agents accounted for 12,000 of this conversation’s 14,080 observed tokens (85%).').waitFor();
    } finally { await desktop.close(); }
  } finally { await rm(profile, { recursive: true, force: true, maxRetries: 3 }); }
});
