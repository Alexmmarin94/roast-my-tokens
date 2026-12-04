import { conversationTitles } from './titles.ts';
import { createReadStream } from 'node:fs';
import { lstat, opendir } from 'node:fs/promises';
import { join } from 'node:path';
import { createZstdDecompress } from 'node:zlib';
import { createInterface } from 'node:readline';
import { createRolloutParser, selectRollouts } from '../../packages/adapters/rollout.ts';
import type { Rollout } from '../../packages/adapters/rollout.ts';
import type { TaskEvidence } from '../../packages/domain/tasks.ts';

async function* rolloutFiles(dir: string, unreadable: () => void): AsyncGenerator<string> {
  const stat = await lstat(dir).catch((error: NodeJS.ErrnoException) => { if (error.code !== 'ENOENT') unreadable(); return null; });
  if (!stat?.isDirectory() || stat.isSymbolicLink()) return;
  const directory = await opendir(dir).catch(() => { unreadable(); return null; });
  if (!directory) return;
  for await (const entry of directory) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* rolloutFiles(path, unreadable);
    else if (entry.isFile() && /^rollout-.*\.jsonl(?:\.zst)?$/.test(entry.name)) yield path;
  }
}

async function parseFile(path: string, inspectTasks = false, readNames = false) {
  const parser = createRolloutParser(inspectTasks, readNames);
  const file = createReadStream(path);
  const zipped = path.endsWith('.zst');
  const stream = zipped ? file.pipe(createZstdDecompress()) : file;
  if (zipped) file.on('error', error => stream.destroy(error));
  try {
    for await (const line of createInterface({ input: stream, crlfDelay: Infinity })) parser.push(line);
    return parser.result();
  } finally { file.destroy(); if (zipped) stream.destroy(); }
}

export function createScanner(root: string) {
  const cache = new Map<string, { signature: string; rollout: Rollout }>();
  const persisted = new Map<string, Rollout>();
  let selectedPaths = new Map<string, string>();
  async function scan(inspectTasks = false, since = 0) {
    const paths = new Set<string>();
    let errors = 0;
    for (const dir of ['sessions', 'archived_sessions']) {
      for await (const path of rolloutFiles(join(root, dir), () => { errors++; })) paths.add(path);
    }
    const parsed: Rollout[] = [];
    const pathByRollout = new Map<Rollout, string>();
    for (const path of paths) {
      if (path.endsWith('.zst') && paths.has(path.slice(0, -4))) continue;
      try {
        const stat = await lstat(path);
        if (!stat.isFile() || stat.isSymbolicLink()) continue;
        const signature = [inspectTasks, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join(':');
        let entry = cache.get(path);
        if (entry?.signature !== signature) {
          const rollout = await parseFile(path, inspectTasks, inspectTasks);
          entry = { signature, rollout };
          cache.set(path, entry);
        }
        parsed.push(entry.rollout);
        pathByRollout.set(entry.rollout, path);
      } catch {
        errors++;
        const previous = cache.get(path);
        if (previous) { parsed.push(previous.rollout); pathByRollout.set(previous.rollout, path); }
      }
    }
    for (const path of cache.keys()) if (!paths.has(path)) cache.delete(path);
    const chosen = selectRollouts(parsed);
    selectedPaths = new Map(chosen.flatMap(rollout => {
      const file = pathByRollout.get(rollout);
      return file && rollout.thread ? [[rollout.thread, file] as const] : [];
    }));
    const changed = chosen.filter(rollout => persisted.get(rollout.thread!) !== rollout);
    const recent = inspectTasks ? chosen.filter(rollout => rollout.events.some(event => event.at >= since)) : [];
    const titles = await conversationTitles(root, new Set(recent.map(rollout => rollout.thread!)));
    for (const rollout of recent) if (rollout.preview && !titles.has(rollout.thread!)) titles.set(rollout.thread!, rollout.preview);
    return { insights: { titles: Object.fromEntries(titles), tasks: recent.flatMap(item => {
      const turns = new Set(item.events.filter(event => event.at >= since && event.turn).map(event => event.turn));
      return item.tasks.filter(task => turns.has(task.turn));
    }) },
      quotas: changed.flatMap(item => item.quotas), rollouts: changed, files: paths.size, gaps: errors + parsed.reduce((sum, item) => sum + item.gaps, 0),
      commit() { for (const rollout of changed) persisted.set(rollout.thread!, rollout); } };
  };

  async function analyze(threads: string[]) {
    const tasks: TaskEvidence[] = [];
    let scanned = 0;
    for (const thread of threads) {
      const file = selectedPaths.get(thread);
      if (!file) continue;
      try {
        const stat = await lstat(file);
        if (!stat.isFile() || stat.isSymbolicLink()) continue;
        const rollout = await parseFile(file, true);
        if (rollout.thread !== thread) continue;
        tasks.push(...rollout.tasks);
        scanned++;
      } catch {
        // A selected file may have moved or been removed since the metadata scan.
      }
    }
    return { tasks, scanned };
  }

  return Object.assign(scan, { analyze });
}
