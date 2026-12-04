import { createReadStream } from 'node:fs';
import { lstat, opendir } from 'node:fs/promises';
import { join } from 'node:path';
import { createZstdDecompress } from 'node:zlib';
import { createInterface } from 'node:readline';
import { createRolloutParser, selectRollouts } from '../../packages/adapters/rollout.ts';
import type { Rollout } from '../../packages/adapters/rollout.ts';

async function* rolloutFiles(dir: string): AsyncGenerator<string> {
  const stat = await lstat(dir).catch(() => null);
  if (!stat?.isDirectory() || stat.isSymbolicLink()) return;
  for await (const entry of await opendir(dir)) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* rolloutFiles(path);
    else if (entry.isFile() && /^rollout-.*\.jsonl(?:\.zst)?$/.test(entry.name)) yield path;
  }
}

async function parseFile(path: string) {
  const parser = createRolloutParser();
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
  return async () => {
    const paths = new Set<string>();
    for (const dir of ['sessions', 'archived_sessions']) {
      for await (const path of rolloutFiles(join(root, dir))) paths.add(path);
    }
    let errors = 0;
    const parsed: Rollout[] = [];
    for (const path of paths) {
      if (path.endsWith('.zst') && paths.has(path.slice(0, -4))) continue;
      try {
        const stat = await lstat(path);
        if (!stat.isFile() || stat.isSymbolicLink()) continue;
        const signature = [stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join(':');
        let entry = cache.get(path);
        if (entry?.signature !== signature) {
          const rollout = await parseFile(path);
          entry = { signature, rollout };
          cache.set(path, entry);
        }
        parsed.push(entry.rollout);
      } catch {
        errors++;
        const previous = cache.get(path);
        if (previous) parsed.push(previous.rollout);
      }
    }
    for (const path of cache.keys()) if (!paths.has(path)) cache.delete(path);
    const chosen = selectRollouts(parsed);
    const changed = chosen.filter(rollout => persisted.get(rollout.thread!) !== rollout);
    return { rollouts: changed, files: paths.size, gaps: errors + parsed.reduce((sum, item) => sum + item.gaps, 0),
      commit() { for (const rollout of changed) persisted.set(rollout.thread!, rollout); } };
  };
}
