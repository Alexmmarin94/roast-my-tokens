import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { taskRolloutFixture } from '../fixtures/synthetic/contracts.ts';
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
    const fixture = taskRolloutFixture(Date.now() - 10_000, 'smoke-thread');
    fixture.row('event_msg', { type: 'token_count', info: null, rate_limits: { secondary: { used_percent: 67, window_minutes: 10080, resets_at: Math.floor(Date.now() / 1000) + 3600 } } });
    await writeFile(join(sessionsHome, 'sessions', 'rollout-test.jsonl'), fixture.text());
    await writeFile(join(sessionsHome, 'session_index.jsonl'), JSON.stringify({ id: 'smoke-thread', thread_name: 'Synthetic release invitation' }));
    const exe = appExecutable();
    const helper = process.platform === 'win32' ? join(dirname(exe), 'resources', 'codex', 'codex.exe')
      : process.platform === 'darwin' ? join(dirname(exe), '..', 'Resources', 'codex', 'codex') : undefined;
    if (helper) assert.match(execFileSync(helper, ['--version'], { encoding: 'utf8', env: { ...process.env, CODEX_HOME: sessionsHome } }), /codex-cli 0\.174\.0/);
    const desktop = await _electron.launch({
      executablePath: exe,
      args: process.platform === 'linux' ? ['--ozone-platform=headless', '--no-sandbox'] : [],
      env: { ...process.env, ROAST_DATA_DIR: profile, CODEX_HOME: sessionsHome, ...(helper ? { ROAST_CODEX_BIN: helper } : {}) },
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
      await window.getByRole('button', { name: 'By conversation' }).click();
      await window.getByRole('button', { name: /Synthetic release invitation/ }).waitFor();
      await window.getByRole('button', { name: 'Roast my usage' }).click();
      await window.getByRole('heading', { name: 'You assembled a scientific committee for a quick translation.' }).waitFor();
    } finally { await desktop.close(); }
  } finally { await rm(profile, { recursive: true, force: true, maxRetries: 3 }); }
});
