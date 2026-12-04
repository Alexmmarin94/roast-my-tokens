import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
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
    const desktop = await _electron.launch({
      executablePath: appExecutable(),
      args: process.platform === 'linux' ? ['--ozone-platform=headless', '--no-sandbox'] : [],
      env: { ...process.env, ROAST_DATA_DIR: profile },
    });
    try {
      const window = await desktop.firstWindow();
      await window.getByRole('heading', { name: 'Your usage.' }).waitFor();
      assert.equal(await window.getByRole('combobox', { name: 'Data source' }).count(), 0);
      await window.getByRole('button', { name: 'Settings', exact: true }).click();
      await window.getByText('Local collector available.', { exact: false }).waitFor();
      assert.equal(await window.getByLabel('Read quota and available models from Codex').isChecked(), false);
    } finally { await desktop.close(); }
  } finally { await rm(profile, { recursive: true, force: true, maxRetries: 3 }); }
});
