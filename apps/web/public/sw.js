const CACHE = 'rmt-shell-v10';
const pages = new Set(['/', '/compact', '/roast']);
const staticFiles = new Set(['/mark.svg', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png']);
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const page = await fetch('/', { cache: 'reload' });
    if (!page.ok) throw new Error('Dashboard shell unavailable.');
    const html = await page.clone().text();
    const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map(match => match[1]);
    const dependencies = new Set([...staticFiles, ...assets]);
    for (const asset of assets) {
      if (!asset.endsWith('.css')) continue;
      const css = await (await fetch(asset)).text();
      for (const match of css.matchAll(/url\(["']?(\/assets\/[^)'" ]+)/g)) dependencies.add(match[1]);
    }
    await cache.addAll([...dependencies]);
    await cache.put('/', page);
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== CACHE && key.startsWith('rmt-shell-')) await caches.delete(key);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (event.request.mode === 'navigate' && pages.has(url.pathname)) {
    event.respondWith(fetch(event.request).catch(async () => await (await caches.open(CACHE)).match('/') ?? Response.error()));
  } else if (staticFiles.has(url.pathname) || url.pathname.startsWith('/assets/')) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const saved = await cache.match(event.request);
      if (saved) return saved;
      const response = await fetch(event.request);
      if (response.ok) await cache.put(event.request, response.clone());
      return response;
    })());
  }
});
