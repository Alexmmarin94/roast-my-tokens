import { app, BrowserWindow, dialog, shell } from 'electron';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { startCollector } from '../collector/service.ts';

const port = 4175;
const origin = `http://127.0.0.1:${port}`;
let window: BrowserWindow | null = null;

app.setName('RoastMyTokens');
if (process.env.ROAST_DATA_DIR) {
  const dataPath = resolve(process.env.ROAST_DATA_DIR);
  mkdirSync(dataPath, { recursive: true, mode: 0o700 });
  app.setPath('userData', dataPath);
}

function showWindow() {
  if (window) { window.show(); window.focus(); return; }
  window = new BrowserWindow({
    title: 'RoastMyTokens', width: 1240, height: 900, minWidth: 390, minHeight: 450,
    backgroundColor: '#171814', autoHideMenuBar: true,
    webPreferences: { partition: 'persist:roast-my-tokens', sandbox: true, contextIsolation: true, nodeIntegration: false,
      devTools: !app.isPackaged },
  });
  window.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  window.webContents.on('will-navigate', (event, url) => {
    if (new URL(url).origin !== origin) event.preventDefault();
  });
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (new URL(url).protocol === 'https:') void shell.openExternal(url);
    return { action: 'deny' };
  });
  window.once('closed', () => { window = null; });
  void window.loadURL(origin);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => window?.focus());
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
  void app.whenReady().then(async () => {
    if (process.platform === 'darwin') {
      process.env.PATH = [process.env.PATH, join(homedir(), '.local/bin'), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin']
        .filter(Boolean).join(delimiter);
    }
    await startCollector({ port, dist: join(app.getAppPath(), 'dist'), dataDir: app.getPath('userData'),
      codexBin: process.env.ROAST_CODEX_BIN });
    showWindow();
    app.on('activate', showWindow);
  }).catch((error: NodeJS.ErrnoException) => {
    dialog.showErrorBox('RoastMyTokens could not start', error.code === 'EADDRINUSE'
      ? `Another local process is using port ${port}. Close it and reopen RoastMyTokens.`
      : 'The local collector could not start. Check that the application can write to its data directory.');
    app.quit();
  });
}
