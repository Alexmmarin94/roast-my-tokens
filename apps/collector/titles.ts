import { createReadStream } from 'node:fs';
import { readdir, lstat } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { createInterface } from 'node:readline';
import { DatabaseSync } from 'node:sqlite';
import { displayTitle, projectName, userRequest, savedTitle, previewTitle } from '../../packages/domain/conversations.ts';

import type { ThreadContexts, TurnActivity } from '../../packages/domain/conversations.ts';

async function stateFiles(root: string, pattern = /^state_\d+\.sqlite$/) {
  const dir = process.env.CODEX_SQLITE_HOME && isAbsolute(process.env.CODEX_SQLITE_HOME) ? process.env.CODEX_SQLITE_HOME : root;
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  const states = entries.filter(entry => entry.isFile() && pattern.test(entry.name))
    .sort((a, b) => b.name.localeCompare(a.name, 'en', { numeric: true }));
  return { dir, states };
}

// Only turn IDs and recorded timestamps are needed to distinguish a missing token count from an idle chat.
export async function indexedTurns(root: string, since: number) {
  const { dir, states } = await stateFiles(root, /^thread_history_\d+\.sqlite$/);
  const turns = new Map<string, TurnActivity>();
  for (const file of states) {
    let db: DatabaseSync | undefined;
    try {
      db = new DatabaseSync(join(dir, file.name), { readOnly: true });
      const rows = db.prepare('SELECT thread_id, turn_id, started_at FROM thread_turns WHERE first_user_item_id IS NOT NULL AND started_at >= ?');
      for (const row of rows.iterate(Math.floor(since / 1000))) {
        if (typeof row.thread_id !== 'string' || typeof row.turn_id !== 'string' || typeof row.started_at !== 'number') continue;
        const key = JSON.stringify([row.thread_id, row.turn_id]);
        if (!turns.has(key)) turns.set(key, { thread: row.thread_id, turn: row.turn_id, at: row.started_at * 1000 });
      }
    } catch { /* Older Codex versions can provide the same evidence in rollout files. */ } finally { db?.close(); }
  }
  return [...turns.values()];
}

export async function indexedRolloutPaths(root: string) {
  const { dir, states } = await stateFiles(root);
  const paths = new Set<string>();
  for (const file of states) {
    let db: DatabaseSync | undefined;
    try {
      db = new DatabaseSync(join(dir, file.name), { readOnly: true });
      for (const row of db.prepare('SELECT DISTINCT rollout_path FROM threads').iterate()) {
        if (typeof row.rollout_path === 'string') paths.add(row.rollout_path);
      }
    } catch { /* Older thread indexes may lack rollout paths. */ } finally { db?.close(); }
  }
  return paths;
}

// A conversation can outlive its rollout while Codex still keeps its opening request.
export async function storedOpening(root: string, id: string) {
  const { dir, states } = await stateFiles(root);
  for (const file of states) {
    let db: DatabaseSync | undefined;
    try {
      db = new DatabaseSync(join(dir, file.name), { readOnly: true });
      const row = db.prepare('SELECT first_user_message FROM threads WHERE id = ?').get(id);
      const first = typeof row?.first_user_message === 'string' ? userRequest(row.first_user_message) : '';
      if (first) return first;
    } catch { /* Older thread tables may have no first_user_message column. */ } finally { db?.close(); }
  }
  return null;
}

export async function conversationTitles(root: string, threads: Set<string>, contexts: ThreadContexts) {
  const titles = new Map<string, string>();
  if (!threads.size) return titles;
  const { dir, states } = await stateFiles(root);
  for (const file of states) {
    let db: DatabaseSync | undefined;
    try {
      db = new DatabaseSync(join(dir, file.name), { readOnly: true });
      const columns = db.prepare('PRAGMA table_info(threads)').all().map(row => row.name);
      const fields = ['name', 'title', 'first_user_message', 'agent_nickname', 'agent_role', 'cwd', 'source', 'thread_source'].filter(name => columns.includes(name));
      if (!fields.length) continue;
      const read = db.prepare(`SELECT ${fields.join(', ')} FROM threads WHERE id = ?`);
      const edges = db.prepare('PRAGMA table_info(thread_spawn_edges)').all().map(row => row.name);
      const parentOf = edges.includes('parent_thread_id') && edges.includes('child_thread_id')
        ? db.prepare('SELECT parent_thread_id FROM thread_spawn_edges WHERE child_thread_id = ?') : null;
      // Iterating the set also visits parents added by a child, even without recent usage of their own.
      for (const thread of threads) {
        const info = contexts[thread] ??= {};
        const row = read.get(thread);
        if (row?.thread_source === 'user') { info.isAgent = false; delete info.parent; }
        const edge = info.isAgent === false ? null : parentOf?.get(thread)?.parent_thread_id;
        if (typeof edge === 'string' && !info.parent) info.parent = edge;
        if (info.parent) threads.add(info.parent);
        if (!row) continue;
        if (info.isAgent !== false && !info.parent && typeof row.source === 'string' && row.source.startsWith('{')) {
          try {
            const parent = JSON.parse(row.source)?.subagent?.thread_spawn?.parent_thread_id;
            if (typeof parent === 'string' && parent !== thread) { info.parent = parent; threads.add(parent); }
          } catch { /* Older versions use plain source names. */ }
        }
        info.project ??= projectName(row.cwd);
        info.agent ??= displayTitle(row.agent_nickname ?? row.agent_role) ?? undefined;
        if (info.isAgent !== false && (info.parent || info.agent)) info.isAgent = true;
        const first = typeof row.first_user_message === 'string' ? userRequest(row.first_user_message) : '';
        const title = savedTitle(row.name) ?? savedTitle(row.title) ?? previewTitle(first);
        if (title && !titles.has(thread)) titles.set(thread, title);
      }
    } catch { /* An unavailable or incompatible Codex database leaves the rollout preview usable. */ } finally { db?.close(); }
  }
  const names = new Map<string, string>();
  const index = join(root, 'session_index.jsonl');
  if ((await lstat(index).catch(() => null))?.isFile()) {
    const file = createReadStream(index);
    try {
      for await (const line of createInterface({ input: file, crlfDelay: Infinity })) {
        try {
          const item = JSON.parse(line);
          if (!threads.has(item?.id)) continue;
          const title = savedTitle(item.thread_name);
          if (title) names.set(item.id, title); else names.delete(item.id);
        } catch { /* An incomplete index line does not invalidate earlier names. */ }
      }
    } catch { /* Codex can replace the index during a scan. */ } finally { file.destroy(); }
  }
  for (const [id, name] of names) titles.set(id, name);
  return titles;
}
