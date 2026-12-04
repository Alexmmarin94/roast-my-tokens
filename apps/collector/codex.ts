import { accessSync, constants } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';

export function codexExecutable(override?: string, bundled?: string) {
  if (override) return override;
  const name = process.platform === 'win32' ? 'codex.exe' : 'codex';
  const candidates = (process.env.PATH ?? '').split(delimiter).filter(Boolean).map(dir => join(dir, name));
  if (process.platform === 'darwin') {
    for (const dir of ['/Applications', join(homedir(), 'Applications')]) {
      candidates.push(join(dir, 'Codex.app', 'Contents', 'Resources', 'codex'));
    }
  }
  if (bundled) candidates.unshift(bundled);
  return candidates.find(path => {
    try { accessSync(path, constants.X_OK); return true; } catch { return false; }
  }) ?? name;
}
