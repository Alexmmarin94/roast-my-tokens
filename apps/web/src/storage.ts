import { emptyData, importMetadata, mergeData } from '../../../packages/domain/data.ts';
import type { Dataset } from '../../../packages/domain/data.ts';
import { mergeRolloutEvents } from '../../../packages/adapters/rollout.ts';

function openDb() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open('roast-my-tokens', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('local');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
}

export async function localData(change?: Dataset | 'clear', discarded: string[] = []): Promise<Dataset> {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('local', change ? 'readwrite' : 'readonly');
      const store = tx.objectStore('local');
      const request = store.get('metadata');
      let value = emptyData;
      request.onsuccess = () => {
        if (change === 'clear') { store.delete('metadata'); return; }
        try {
          const base = request.result ? importMetadata(request.result) : emptyData;
          const invalid = new Set(discarded);
          value = change ? { ...mergeData(base, change), events: mergeRolloutEvents(base.events.filter(row => !invalid.has(row.id)), change.events) } : base;
          if (change) store.put(value, 'metadata');
        } catch { tx.abort(); }
      };
      tx.oncomplete = () => resolve(value);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('Local storage transaction aborted.'));
    });
  } finally { db.close(); }
}

export function readPreference<T>(name: string, fallback: T): T {
  try {
    const saved = localStorage.getItem('rmt:' + name);
    return saved ? JSON.parse(saved) as T : fallback;
  } catch { return fallback; }
}
export function savePreference<T>(name: string, value: T) {
  try { localStorage.setItem('rmt:' + name, JSON.stringify(value)); } catch { /* The current view remains usable without storage. */ }
}

// Recognize exact release exports once per app upgrade. A custom import stays selected.
const publishedCatalogs: Record<string, string> = {
  '0.5.1': '7c04d2215883ca318012693bbb24cab8f487b70c2b9cbbbb0e9982982cf1d258',
  '0.6.0': 'de80875c35a87665a29009084effdafa4d295e3bae18a8c7138c1df149581372',
  '0.7.0': '04f178e2e03393fe52d6629c05c5d8017f6fc465d2a7881c035206948847b222',
};
export async function upgradeBundledCatalog(version: string) {
  if (readPreference('lastBundledCatalog', '') === version) return;
  const selected = readPreference<{ bundle_version: string } | null>('catalog', null);
  if (selected && Object.hasOwn(publishedCatalogs, selected.bundle_version)) {
    const serialized = JSON.stringify(selected);
    const bytes = new TextEncoder().encode(serialized);
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const hash = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
    if (hash === publishedCatalogs[selected.bundle_version]
      && JSON.stringify(readPreference('catalog', null)) === serialized) {
      savePreference('previousCatalog', selected);
      savePreference('catalog', null);
    }
  }
  savePreference('lastBundledCatalog', version);
}

export async function savedCollection(change?: Dataset | 'clear'): Promise<Dataset> {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('local', change ? 'readwrite' : 'readonly');
      const store = tx.objectStore('local');
      let value = emptyData;
      if (change === 'clear') store.delete('collector');
      else if (change) store.put(change, 'collector');
      else {
        const request = store.get('collector');
        request.onsuccess = () => {
          try { if (request.result) value = importMetadata(request.result); } catch { tx.abort(); }
        };
      }
      tx.oncomplete = () => resolve(value);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('Offline metadata storage aborted.'));
    });
  } finally { db.close(); }
}
