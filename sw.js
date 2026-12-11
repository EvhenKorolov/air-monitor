/* Service worker Air Monitor: оболонка застосунку працює без мережі.
 * Свої файли (html/js/css/geojson/іконки) — «мережа, інакше кеш»; тайли OSM — кеш з обмеженням;
 * API бота не кешуємо: останній знімок зберігає сама сторінка (localStorage) і показує його з позначкою «АРХІВ».
 */
const SHELL = 'am-shell-v89';
const TILES = 'am-tiles-v2';   // v2: тайли з CORS (для знімка карти) — старі «непрозорі» відповіді не підходять
const TILE_LIMIT = 600;
const PRECACHE = ['./', 'index.html', 'style.css?v=89', 'app.js?v=89', 'manifest.webmanifest', 'icons/icon-192.png',
  'regiony.geojson', 'rayony.geojson', 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css', 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => Promise.all(PRECACHE.map(u => c.add(u).catch(() => null)))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('am-') && k !== SHELL && k !== TILES).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

async function networkFirst(req) {
  const cache = await caches.open(SHELL);
  const url = new URL(req.url);
  // сторінку завжди перевіряємо на сервері (без 10-хвилинного HTTP-кешу GitHub Pages), щоб нова версія з'являлась одразу
  const page = req.mode === 'navigate' || url.pathname.endsWith('/') || url.pathname.endsWith('.html');
  try {
    const resp = page ? await fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' }) : await fetch(req);
    if (resp && resp.ok) cache.put(req, resp.clone());
    return resp;
  } catch (err) {
    const hit = await cache.match(req, { ignoreSearch: false }) || await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    if (req.mode === 'navigate') return (await cache.match('index.html')) || Response.error();
    throw err;
  }
}

async function tileCache(req) {
  const cache = await caches.open(TILES);
  const hit = await cache.match(req);
  const net = fetch(req).then(async resp => {
    if (resp && (resp.ok || resp.type === 'opaque')) {
      await cache.put(req, resp.clone());
      const keys = await cache.keys();
      if (keys.length > TILE_LIMIT) await Promise.all(keys.slice(0, keys.length - TILE_LIMIT).map(k => cache.delete(k)));
    }
    return resp;
  }).catch(() => hit);
  return hit || net;
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.pathname.includes('/api/')) return;                        // живі дані — лише з мережі
  if (url.hostname.endsWith('tile.openstreetmap.org')) { e.respondWith(tileCache(req)); return; }
  if (url.origin === self.location.origin || url.hostname === 'unpkg.com') e.respondWith(networkFirst(req));
});
