import { createReadStream } from 'node:fs';
import { readdir, lstat } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { createInterface } from 'node:readline';
import { DatabaseSync } from 'node:sqlite';
import { displayTitle } from '../../packages/domain/conversations.ts';

export async function conversationTitles(root: string, threads: Set<string>) {
  const titles = new Map<string, string>();
  if (!threads.size) return titles;
  const index = join(root, 'session_index.jsonl');
  if ((await lstat(index).catch(() => null))?.isFile()) {
    const file = createReadStream(index);
    try {
      for await (const line of createInterface({ input: file, crlfDelay: Infinity })) {
        try {
          const item = JSON.parse(line);
          if (!threads.has(item?.id)) continue;
          const title = displayTitle(item.thread_name);
          if (title) titles.set(item.id, title); else titles.delete(item.id);
        } catch { /* An incomplete index line does not invalidate earlier names. */ }
      }
    } catch { /* Codex can replace the index during a scan. */ } finally { file.destroy(); }
  }
  const dir = process.env.CODEX_SQLITE_HOME && isAbsolute(process.env.CODEX_SQLITE_HOME) ? process.env.CODEX_SQLITE_HOME : root;
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  const states = entries.filter(entry => entry.isFile() && /^state_\d+\.sqlite$/.test(entry.name))
    .sort((a, b) => b.name.localeCompare(a.name, 'en', { numeric: true }));
  for (const file of states) {
    if (titles.size === threads.size) break;
    let db: DatabaseSync | undefined;
    try {
      db = new DatabaseSync(join(dir, file.name), { readOnly: true });
      const columns = db.prepare('PRAGMA table_info(threads)').all().map(row => row.name);
      const fields = ['name', 'title'].filter(name => columns.includes(name));
      if (!fields.length) continue;
      const read = db.prepare(`SELECT ${fields.map(name => `substr(${name}, 1, 200) AS ${name}`).join(', ')} FROM threads WHERE id = ?`);
      for (const thread of threads) {
        if (titles.has(thread)) continue;
        const row = read.get(thread);
        const title = displayTitle(row?.name) ?? displayTitle(row?.title);
        if (title) titles.set(thread, title);
      }
    } catch { /* An unavailable or incompatible Codex database leaves the rollout preview usable. */ } finally { db?.close(); }
  }
  return titles;
}
