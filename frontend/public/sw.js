// Wheelca service worker.
// Caches OSM tiles for offline use and exposes a small message protocol
// (CACHE_TILES, GET_CACHE_SIZE, CLEAR_TILE_CACHE) consumed by
// components/OfflineManager.js.

const TILE_CACHE = 'wheelca-tiles-v1';
// Match all OSM tile subdomains: a.tile.openstreetmap.org, b.*, c.*
const TILE_HOST_RE = /^https:\/\/[abc]\.tile\.openstreetmap\.org\//;

self.addEventListener('install', (event) => {
  // Activate immediately so the SW takes control on first load
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  // Clean up any old cache versions but keep TILE_CACHE
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== TILE_CACHE).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

// Cache-first for OSM tiles; network passthrough for everything else.
// We intentionally do NOT cache /api/* — fresh data is more important than
// "works offline" for the API; OfflineManager has its own IndexedDB layer.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  if (!TILE_HOST_RE.test(req.url)) return;

  event.respondWith(
    caches.open(TILE_CACHE).then(async (cache) => {
      const hit = await cache.match(req);
      if (hit) return hit;
      try {
        const res = await fetch(req);
        if (res.ok) cache.put(req, res.clone());
        return res;
      } catch (err) {
        // Network failed and we don't have it cached — let it bubble.
        return Response.error();
      }
    })
  );
});

// Message protocol for OfflineManager.
self.addEventListener('message', (event) => {
  const msg = event.data || {};
  if (msg.type === 'GET_CACHE_SIZE') {
    caches.open(TILE_CACHE)
      .then((c) => c.keys())
      .then((keys) => post(event.source, { type: 'CACHE_SIZE', tiles: keys.length }));
    return;
  }
  if (msg.type === 'CACHE_TILES' && Array.isArray(msg.tiles)) {
    cacheTiles(event.source, msg.tiles);
    return;
  }
  if (msg.type === 'CLEAR_TILE_CACHE') {
    caches.delete(TILE_CACHE)
      .then(() => post(event.source, { type: 'CACHE_CLEARED' }));
    return;
  }
});

function post(client, payload) {
  if (!client) return;
  try { client.postMessage(payload); } catch {}
}

async function cacheTiles(client, tiles) {
  const cache = await caches.open(TILE_CACHE);
  let done = 0;
  const total = tiles.length;
  // Limit parallelism so we don't melt the user's connection.
  const CONCURRENCY = 6;
  let i = 0;
  async function worker() {
    while (i < tiles.length) {
      const idx = i++;
      const url = tiles[idx];
      try {
        const existing = await cache.match(url);
        if (!existing) {
          const res = await fetch(url, { mode: 'no-cors' });
          // Opaque responses are fine; they still satisfy <img>/Leaflet.
          await cache.put(url, res.clone());
        }
      } catch {
        // Skip individual failures; we still want progress to advance.
      }
      done++;
      if (done % 20 === 0 || done === total) {
        post(client, { type: 'CACHE_PROGRESS', done, total });
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, total) }, () => worker()));
  post(client, { type: 'CACHE_COMPLETE', cached: done });
}
