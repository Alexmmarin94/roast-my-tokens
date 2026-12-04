import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { get } from 'node:http';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { rolloutFixtures } from '../fixtures/synthetic/contracts.ts';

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
  const fixture = rolloutFixtures(at);
  const file = join(sessions, 'rollout-first.jsonl');
  await writeFile(file, fixture.text());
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
      await page.getByRole('heading', { name: 'Tu consumo.' }).waitFor();
      await page.getByRole('button', { name: 'Desplegar evolución' }).waitFor();
      const roastButton = page.getByRole('button', { name: 'Ver mi roast' });
      const button = await roastButton.boundingBox();
      assert.ok(button && button.y + button.height < 600);
      const cookie = (await context.cookies()).find(item => item.name.startsWith('rmt_'));
      assert.ok(cookie?.httpOnly);
      assert.equal((await fetch(url + '/api/clear', { method: 'POST', headers: {
        Cookie: `${cookie.name}=${cookie.value}`, Origin: 'https://stranger.example.test',
      } })).status, 403);
      await page.getByRole('button', { name: '30 días', exact: true }).click();
      await page.getByRole('button', { name: 'Por conversación' }).click();
      await page.getByRole('button', { name: 'Ocultar nombres de conversaciones' }).click();
      assert.ok(!(await page.locator('.ranking-list').innerText()).includes('Migración de la API'));
      await roastButton.click();
      await page.getByRole('heading', { name: 'Roast me.' }).waitFor();
      await page.getByRole('button', { name: 'Picante' }).click();
      if (Date.now() >= Date.parse('2026-12-04T00:00:00Z')) await page.getByRole('heading', { name: /El turbo se ha empadronado/ }).waitFor();
      await page.getByRole('button', { name: 'Volver al panel' }).click();

      await page.getByRole('button', { name: 'Ajustes', exact: true }).click();
      const settings = page.getByRole('dialog');
      await settings.locator('input[accept=".json,.jsonl"]').setInputFiles(file);
      await settings.getByText('Importación guardada en datos locales.').waitFor();
      await settings.locator('input[name="used"]').fill('32');
      await settings.getByRole('button', { name: 'Guardar lectura' }).click();
      await settings.getByText('Lectura manual guardada.').waitFor();
      await settings.getByRole('button', { name: 'Cerrar ajustes' }).click();
      await page.getByLabel('32 % consumido').waitFor();
      await page.reload();
      await page.getByLabel('32 % consumido').waitFor();
      await page.getByRole('button', { name: 'Ajustes', exact: true }).click();
      await settings.getByLabel('Leer sesiones de la carpeta de Codex configurada').check();
      await settings.getByLabel('Consultar cuota y modelos con la sesión de Codex').check();
      await settings.getByText(/Cuota consultada a las/).waitFor();
      await settings.getByText(/Sesiones revisadas a las/).waitFor();
      await settings.getByRole('button', { name: 'Cerrar ajustes' }).click();
      await page.getByRole('combobox', { name: 'Cuenta de cuota' }).selectOption({ label: await page.getByRole('combobox', { name: 'Cuenta de cuota' })
        .locator('option').filter({ hasText: 'Cuenta Codex' }).innerText() });
      await page.getByLabel('58 % consumido').waitFor();
      assert.ok((await page.locator('.ranking-list').innerText()).includes('GPT-6.2 Astra'));
      if (Date.now() >= Date.parse('2026-12-04T00:00:00Z')) {
        await page.getByRole('button', { name: 'Ver mi roast' }).click();
        await page.getByText(/3 sesiones/).waitFor();
        await page.getByText('Ahorro sin cuantificar', { exact: false }).waitFor();
        await page.getByRole('button', { name: 'Volver al panel' }).click();
      }
      await page.evaluate(async () => { await navigator.serviceWorker.ready; });
      await context.setOffline(true);
      await page.reload();
      await page.getByRole('heading', { name: 'Tu consumo.' }).waitFor();
      await page.getByText('Lectura desactualizada').waitFor();
      await context.setOffline(false);
      await page.getByRole('button', { name: 'Ajustes', exact: true }).click();
      await settings.getByText(/Colector local disponible/).waitFor();
      await settings.getByRole('button', { name: 'Borrar historial' }).click();
      await settings.getByRole('button', { name: 'Confirmar borrado' }).click();
      await settings.getByText('Historial eliminado.').waitFor();
      await settings.getByRole('button', { name: 'Cerrar ajustes' }).click();
      await page.getByText('Cuota no disponible', { exact: true }).waitFor();
      for (const [width, height] of [[1440, 900], [600, 1024], [480, 600], [390, 844]]) {
        await page.setViewportSize({ width, height });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Horizontal overflow at ${width} × ${height}`);
      }
      assert.deepEqual(errors, []);
      await context.close();
    } finally { await browser.close(); }
  } finally { child.kill(); await ended; await rm(directory, { recursive: true, force: true }); }
});
