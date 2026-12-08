// Service worker: guarda en caché SOLO la estructura de la app (HTML, JS, CSS, fuentes, íconos). Música, portadas y datos van por red.
const V = '__VERSION__';
const FILES = __FILES__;
const CACHE = 'localfy-shell-' + V;
const urlOf = (f) => new URL(f, self.registration.scope).href;
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map(urlOf))).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('localfy-shell-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET' || r.headers.has('range')) return;
  const u = new URL(r.url);
  if (u.origin !== location.origin) return;
  const req = r.mode === 'navigate' ? new Request(urlOf('index.html')) : r;
  e.respondWith(caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(r)));
});
