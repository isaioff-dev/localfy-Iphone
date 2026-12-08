// Service worker: guarda en caché la estructura de la app (HTML, JS, CSS, fuentes, íconos). Música y datos van por red.
// Extras para usarla sin internet: las configuraciones (red primero, y si no hay red, la última copia) y las imágenes remotas ya vistas.
const V = '__VERSION__';
const FILES = __FILES__;
const CACHE = 'localfy-shell-' + V;
const CFG_CACHE = 'localfy-config';
const IMG_CACHE = 'localfy-img';
const IMG_MAX = 250;
const CFG = new Set(['b2-config.json', 'social-config.json', 'pwa-config.js']);
const BASE = new URL('./', self.registration.scope).pathname;
const urlOf = (f) => new URL(f, self.registration.scope).href;
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map(urlOf))).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('localfy-shell-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });

// Configuraciones: siempre la más nueva si hay internet; sin internet, la última que se vio (así la app arranca igual que con red)
async function cfgFirst(r) {
  const c = await caches.open(CFG_CACHE);
  try {
    const res = await fetch(r, { cache: 'no-store' });
    if (res && res.ok) c.put(r.url.split('?')[0], res.clone()).catch(() => {});
    return res;
  } catch (err) {
    const hit = await c.match(r.url.split('?')[0]);
    return hit || Response.error();
  }
}
// Imágenes de otros sitios (fotos de artistas, avatares): la primera vez por red y se guardan; luego salen de la copia
async function imgFirst(r) {
  const c = await caches.open(IMG_CACHE);
  const hit = await c.match(r.url);
  if (hit) return hit;
  try {
    const res = await fetch(r);
    if (res && (res.ok || res.type === 'opaque')) {
      c.put(r.url, res.clone()).then(() => c.keys()).then((ks) => Promise.all(ks.slice(0, Math.max(0, ks.length - IMG_MAX)).map((k) => c.delete(k)))).catch(() => {});
    }
    return res;
  } catch (err) { return Response.error(); }
}

self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET' || r.headers.has('range')) return;
  const u = new URL(r.url);
  if (u.origin !== location.origin) { if (r.destination === 'image' && u.protocol === 'https:') e.respondWith(imgFirst(r)); return; }
  if (CFG.has(u.pathname.slice(BASE.length))) { e.respondWith(cfgFirst(r)); return; }
  const req = r.mode === 'navigate' ? new Request(urlOf('index.html')) : r;
  e.respondWith(caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(r)));
});
