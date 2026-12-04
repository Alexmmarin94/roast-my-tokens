import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron } from 'playwright';

test('installed app opens its own local dashboard with demo mode absent', { timeout: 45_000 }, async () => {
  const output = resolve('desktop-release');
  const bundles = readdirSync(output);
  const macDir = process.arch === 'arm64' ? 'mac-arm64' : 'mac';
  const platformBinary = process.platform === 'darwin'
    ? join(macDir, 'RoastMyTokens.app', 'Contents', 'MacOS', 'RoastMyTokens')
    : process.platform === 'win32' ? join('win-unpacked', 'RoastMyTokens.exe')
      : join(bundles.find(dir => dir.startsWith('linux') && dir.endsWith('unpacked')) ?? 'linux-unpacked', 'roast-my-tokens');
  const profile = await mkdtemp(join(tmpdir(), 'roast-desktop-'));
  try {
    const desktop = await _electron.launch({
      executablePath: join(output, platformBinary),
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
