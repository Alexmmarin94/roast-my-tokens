import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { emptyData, datasetSchema } from '../../packages/domain/data.ts';
import type { Dataset } from '../../packages/domain/data.ts';
import type { Rollout } from '../../packages/adapters/rollout.ts';
import { mergeRolloutEvents } from '../../packages/adapters/rollout.ts';

export function openStorage(directory: string) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(resolve(directory, 'usage.sqlite'));
  db.exec(`
    CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, thread TEXT NOT NULL, at INTEGER NOT NULL, body TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS events_thread ON events(thread);
    CREATE TABLE IF NOT EXISTS quotas (id TEXT PRIMARY KEY, at INTEGER NOT NULL, body TEXT NOT NULL);
  `);
  const writeEvent = db.prepare('INSERT OR REPLACE INTO events VALUES (?, ?, ?, ?)');
  const writeQuota = db.prepare('INSERT OR REPLACE INTO quotas VALUES (?, ?, ?)');
  const removeThread = db.prepare('DELETE FROM events WHERE thread = ?');
  const threadEvents = db.prepare('SELECT body FROM events WHERE thread = ? AND at >= ?');
  const pruneEvents = db.prepare('DELETE FROM events WHERE at < ?');
  const pruneQuotas = db.prepare('DELETE FROM quotas WHERE at < ?');
  const selectEvents = db.prepare('SELECT body FROM events ORDER BY at');
  const selectQuotas = db.prepare('SELECT body FROM quotas ORDER BY at');
  return {
    read(): Dataset {
      const revived = (statement: typeof selectEvents) => statement.all().map(row => JSON.parse(String(row.body)));
      return datasetSchema.parse({ version: 1, events: revived(selectEvents), quotas: revived(selectQuotas) });
    },
    save(rollouts: Rollout[], quotas: Dataset['quotas'], cutOff: number) {
      db.exec('BEGIN IMMEDIATE');
      try {
        for (const rollout of rollouts) {
          if (!rollout.thread || (!rollout.events.length && !rollout.discarded.length)) continue;
          const discarded = new Set(rollout.discarded);
          const prior = threadEvents.all(rollout.thread, cutOff).map(row => JSON.parse(String(row.body)) as Dataset['events'][number])
            .filter(row => !discarded.has(row.id));
          const events = mergeRolloutEvents(prior, rollout.events);
          removeThread.run(rollout.thread);
          for (const event of events) if (event.at >= cutOff) writeEvent.run(event.id, event.thread, event.at, JSON.stringify(event));
        }
        for (const quota of quotas) writeQuota.run(quota.id, quota.at, JSON.stringify(quota));
        pruneEvents.run(cutOff);
        pruneQuotas.run(cutOff);
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    clear() {
      db.exec('BEGIN IMMEDIATE; DELETE FROM events; DELETE FROM quotas; COMMIT; VACUUM;');
      return emptyData;
    },
  };
}
