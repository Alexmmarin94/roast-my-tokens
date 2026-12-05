import { conversationTitles, indexedRolloutPaths, indexedTurns, storedOpening } from './titles.ts';
import { createReadStream } from 'node:fs';
import { lstat, opendir, realpath } from 'node:fs/promises';
import { basename, isAbsolute, join, parse, relative, resolve, sep } from 'node:path';
import { createZstdDecompress } from 'node:zlib';
import { createInterface } from 'node:readline';
import { combinePages, createRolloutParser, rolloutPages } from '../../packages/adapters/rollout.ts';
import type { Rollout } from '../../packages/adapters/rollout.ts';
import type { ThreadContexts } from '../../packages/domain/conversations.ts';
import type { TaskEvidence } from '../../packages/domain/tasks.ts';

const rolloutName = /^rollout-.*\.jsonl(?:\.zst)?$/;

async function* rolloutFiles(dir: string, unreadable: () => void): AsyncGenerator<string> {
  const stat = await lstat(dir).catch((error: NodeJS.ErrnoException) => { if (error.code !== 'ENOENT') unreadable(); return null; });
  if (!stat?.isDirectory() || stat.isSymbolicLink()) return;
  const directory = await opendir(dir).catch(() => { unreadable(); return null; });
  if (!directory) return;
  for await (const entry of directory) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* rolloutFiles(path, unreadable);
    else if (entry.isFile() && rolloutName.test(entry.name)) yield path;
  }
}

async function parseFile(path: string, inspectTasks = false, readNames = false, requestedTurn?: string | null) {
  const parser = createRolloutParser(inspectTasks, readNames, requestedTurn);
  const file = createReadStream(path);
  const zipped = path.endsWith('.zst');
  const stream = zipped ? file.pipe(createZstdDecompress()) : file;
  if (zipped) file.on('error', error => stream.destroy(error));
  try {
    for await (const line of createInterface({ input: stream, crlfDelay: Infinity })) {
      parser.push(line);
      if (requestedTurn !== undefined && parser.requestedText != null) break;
    }
    return parser.result();
  } finally { file.destroy(); if (zipped) stream.destroy(); }
}

export function createScanner(root: string) {
  const cache = new Map<string, { signature: string; rollout: Rollout }>();
  const persisted = new Map<string, { pages: Rollout[]; merged: Rollout }>();
  let allowRequests = false;
  let allowedThreads = new Set<string>();
  const pendingRequests = new Map<string, Promise<string | null>>();
  let selectedPaths = new Map<string, string[]>();
  async function scan(inspectTasks = false, since = 0) {
    if (!inspectTasks) allowRequests = false;
    const paths = new Set<string>();
    let errors = 0;
    const home = await realpath(root).catch(() => resolve(root));
    for (const dir of ['sessions', 'archived_sessions']) {
      const source = await realpath(join(root, dir)).catch(() => join(root, dir));
      for await (const path of rolloutFiles(source, () => { errors++; })) paths.add(path);
    }
    // Codex may index a page using a directory alias or a Windows short path.
    for (const indexed of await indexedRolloutPaths(root)) {
      const path = resolve(home, indexed);
      if (relative(parse(home).root, parse(path).root) || !rolloutName.test(basename(path)) || paths.has(path)) continue;
      for (const candidate of path.endsWith('.zst') ? [path] : [path, path + '.zst']) {
        const canonical = await realpath(candidate).catch(() => null);
        if (!canonical || !rolloutName.test(basename(canonical))) continue;
        const fromHome = relative(home, canonical);
        if (fromHome && fromHome !== '..' && !fromHome.startsWith('..' + sep) && !isAbsolute(fromHome)) paths.add(canonical);
      }
    }
    const parsed: Rollout[] = [];
    const pathByRollout = new Map<Rollout, string>();
    for (const path of [...paths].sort()) {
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
    const groups = rolloutPages(parsed);
    const chosen: Rollout[] = [], changed: Rollout[] = [];
    selectedPaths = new Map();
    for (const [thread, pages] of groups) {
      const previous = persisted.get(thread);
      const same = previous?.pages.length === pages.length && pages.every((page, i) => page === previous.pages[i]);
      const merged = same ? previous.merged : combinePages(pages);
      chosen.push(merged);
      if (!same) changed.push(merged);
      selectedPaths.set(thread, [...pages].sort((a, b) => (a.events[0]?.at ?? Infinity) - (b.events[0]?.at ?? Infinity)).map(page => pathByRollout.get(page)!));
    }
    const recent = inspectTasks ? chosen.filter(rollout => rollout.events.some(event => event.at >= since)) : [];
    const byId = new Map(chosen.map(item => [item.thread!, item]));
    const recordedTurns = inspectTasks ? [...await indexedTurns(root, since), ...chosen.flatMap(page => page.turns.filter(t => t.at >= since))] : [];
    const turns = new Map(recordedTurns.map(t => [JSON.stringify([t.thread, t.turn]), t]));
    const relevant = new Set([...recent.map(item => item.thread!), ...recordedTurns.map(t => t.thread)]);
    const contexts: ThreadContexts = Object.create(null);
    for (const id of relevant) {
      const info = byId.get(id)?.context;
      if (info) contexts[id] = { ...info };
      if (info?.parent) relevant.add(info.parent);
    }
    const titles = await conversationTitles(root, relevant, contexts);
    for (const id of relevant) {
      const preview = byId.get(id)?.preview;
      if (preview && !titles.has(id)) titles.set(id, preview);
    }
    allowedThreads = relevant;
    allowRequests = inspectTasks;
    return { insights: { titles: Object.fromEntries(titles), contexts, turns: [...turns.values()], tasks: recent.flatMap(item => {
      const turns = new Set(item.events.filter(event => event.at >= since && event.turn).map(event => event.turn));
      return item.tasks.filter(task => turns.has(task.turn));
    }) },
      quotas: changed.flatMap(item => item.quotas), rollouts: changed, files: paths.size, gaps: errors + parsed.reduce((sum, item) => sum + item.gaps, 0),
      commit() {
        for (const rollout of changed) persisted.set(rollout.thread!, { pages: groups.get(rollout.thread!)!, merged: rollout });
        for (const id of persisted.keys()) if (!groups.has(id)) persisted.delete(id);
      } };
  };

  async function analyze(threads: string[]) {
    const tasks: TaskEvidence[] = [];
    let scanned = 0;
    for (const thread of threads) {
      const pages: Rollout[] = [];
      for (const file of selectedPaths.get(thread) ?? []) try {
        const stat = await lstat(file);
        if (!stat.isFile() || stat.isSymbolicLink()) continue;
        const rollout = await parseFile(file, true);
        if (rollout.thread !== thread) continue;
        pages.push(rollout);
      } catch {
        // A selected file may have moved or been removed since the metadata scan.
      }
      if (pages.length) { tasks.push(...combinePages(pages).tasks); scanned++; }
    }
    return { tasks, scanned };
  }

  async function requestText(id: string, turn: string | null) {
    if (!allowRequests || !allowedThreads.has(id)) return null;
    const files = selectedPaths.get(id) ?? [];
    const key = JSON.stringify([files, id, turn]);
    let pending = pendingRequests.get(key);
    if (!pending) {
      pending = (async () => {
        for (const file of files) {
          if (!allowRequests || !allowedThreads.has(id)) return null;
          if (!(await lstat(file).catch(() => null))?.isFile()) continue;
          const entry = await parseFile(file, true, true, turn).catch(() => null);
          if (entry?.thread === id && entry.request) return entry.request;
        }
        return turn === null ? storedOpening(root, id) : null;
      })().then(value => allowRequests && allowedThreads.has(id) ? value : null).finally(() => pendingRequests.delete(key));
      pendingRequests.set(key, pending);
    }
    return pending;
  }

  function discardedReadings() {
    return [...persisted.values()].flatMap(({ merged }) => merged.discarded);
  }
  return Object.assign(scan, { analyze, requestText, discardedReadings });
}
