import { app, BrowserWindow, dialog, shell } from 'electron';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { readFile, rename, stat, writeFile } from 'node:fs/promises';
import { basename, delimiter, dirname, isAbsolute, join, resolve } from 'node:path';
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
    const folderFile = join(app.getPath('userData'), 'sessions-folder.json');
    let sessionsHome: string | undefined;
    try {
      const saved = JSON.parse(await readFile(folderFile, 'utf8'));
      if (typeof saved === 'string' && isAbsolute(saved)) sessionsHome = saved;
    } catch { /* Use the default Codex home until a folder has been selected. */ }
    async function chooseSessionsHome() {
      const chosen = await dialog.showOpenDialog({ title: 'Choose your Codex home or sessions folder',
        defaultPath: sessionsHome ?? process.env.CODEX_HOME ?? join(homedir(), '.codex'), properties: ['openDirectory', 'showHiddenFiles'] });
      if (chosen.canceled || !chosen.filePaths[0]) return null;
      const path = chosen.filePaths[0];
      const root = ['sessions', 'archived_sessions'].includes(basename(path)) ? dirname(path) : path;
      const folders = await Promise.all(['sessions', 'archived_sessions'].map(dir => stat(join(root, dir)).catch(() => null)));
      if (!folders.some(item => item?.isDirectory())) throw new Error('Choose a Codex home with a sessions folder.');
      await writeFile(folderFile + '.tmp', JSON.stringify(root), { mode: 0o600 });
      await rename(folderFile + '.tmp', folderFile);
      sessionsHome = root;
      return root;
    }
    await startCollector({ port, sessionsHome, chooseSessionsHome, dist: join(app.getAppPath(), 'dist'), dataDir: app.getPath('userData'),
      codexBin: process.env.ROAST_CODEX_BIN, bundledCodex: app.isPackaged
        ? join(process.resourcesPath, 'codex', process.platform === 'win32' ? 'codex.exe' : 'codex') : undefined,
      openLoginUrl: url => shell.openExternal(url) });
    showWindow();
    app.on('activate', showWindow);
  }).catch((error: NodeJS.ErrnoException) => {
    dialog.showErrorBox('RoastMyTokens could not start', error.code === 'EADDRINUSE'
      ? `Another local process is using port ${port}. Close it and reopen RoastMyTokens.`
      : 'The local collector could not start. Check that the application can write to its data directory.');
    app.quit();
  });
}
