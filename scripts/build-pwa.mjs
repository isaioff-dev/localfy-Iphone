// Compila la PWA en pwa/ (web/ + puente para navegador). No toca www/ ni la versión de Android.
import { build } from 'esbuild';
import { cpSync, rmSync, mkdirSync, existsSync, readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, join, relative } from 'node:path';

const S = resolve('src/pwa/shims');
rmSync('pwa', { recursive: true, force: true });
mkdirSync('pwa', { recursive: true });
cpSync('web', 'pwa', { recursive: true });
cpSync('src/pwa/static', 'pwa', { recursive: true });

// Configs: por decisión del dueño las claves SE INCLUYEN en la build (STRIP_KEYS=1 las quita y se escriben a mano en Ajustes)
const strip = process.env.STRIP_KEYS === '1';
const removed = [];
for (const f of ['b2-config.json', 'social-config.json']) {
  const p = join('config', f); if (!existsSync(p)) continue;
  const j = JSON.parse(readFileSync(p, 'utf8'));
  if (strip) for (const k of Object.keys(j)) if (/key|secret|token|pass/i.test(k)) { delete j[k]; removed.push(`${f}:${k}`); }
  writeFileSync(join('pwa', f), JSON.stringify(j, null, 2));
}
// Worker de streaming (Cloudflare): por él pasan también la lista de canciones, etiquetas, portadas y letras (Tigris no tiene CORS)
let stream = String(process.env.STREAM_URL || '').trim();
if (!stream) { try { stream = String(JSON.parse(readFileSync(join('config', 'b2-config.json'), 'utf8')).streamBase || '').trim(); } catch { /* sin config */ } }
stream = stream.replace(/\/+$/, '');
writeFileSync('pwa/pwa-config.js', `window.LF_PWA=${JSON.stringify({ proxy: String(process.env.PROXY_URL || '').trim(), stream })};\n`);

// Puente para web: alias de esbuild (paquetes) + plugin (media.js y locals.js son rutas relativas)
const swap = { name: 'pwa-swap', setup(b) {
  b.onResolve({ filter: /^\.\/(media|locals)\.js$/ }, (a) => (a.resolveDir.replace(/\\/g, '/').endsWith('src/bridge') ? { path: join(S, a.path.slice(2)) } : null));
} };
await build({
  entryPoints: ['src/bridge/index.js'], bundle: true, format: 'iife', platform: 'browser', target: 'safari15',
  minify: true, outfile: 'pwa/android-bridge.js', legalComments: 'none', plugins: [swap], define: { __LF_PWA__: 'true' },
  alias: {
    '@capacitor/core': join(S, 'core.js'), '@capacitor/app': join(S, 'app.js'), '@capacitor/browser': join(S, 'browser.js'),
    '@capacitor/status-bar': join(S, 'status-bar.js'), '@capacitor/splash-screen': join(S, 'splash-screen.js'), '@capacitor/filesystem': join(S, 'filesystem.js')
  }
});

// app.js (solo la copia de pwa/): expone la URL de la siguiente canción para precargarla
{
  const f = 'pwa/app.js'; let a = readFileSync(f, 'utf8');
  // Portadas: en Safari "lazy" + decodificación asíncrona dejaba las fotos en blanco un instante cada vez que se repintaba la pantalla
  const lazy = "loading: 'lazy', decoding: 'async', ";
  if (!a.includes(lazy)) throw new Error('No se encontró la carga lazy de portadas en app.js');
  a = a.replace(lazy, "");
  const anchor = 'function initMediaSession() {';
  if (!a.includes(anchor)) throw new Error('No se encontró initMediaSession en app.js');
  a = a.replace(anchor, `window.__lfNextUrl = function () {
  if (!P.queue.length || S.repeat === 'one') return null;
  let ni = P.qi + 1;
  if (ni >= P.queue.length) { if (S.repeat === 'all') ni = 0; else return null; }
  const t = getTrack(P.queue[ni]);
  if (!t || !t.remote || NEEDS_CONVERT.has(extOf(t.path))) return null;
  return fileUrl(t.path);
};
` + anchor);
  writeFileSync(f, a);
}

// fase11.js (copia de pwa/): sin decodificación asíncrona de imágenes (en iPhone provoca parpadeo de portadas)
{
  const f = 'pwa/fase11.js'; let a = readFileSync(f, 'utf8');
  const n = a.split("decoding = 'async'").length - 1;
  if (!n) throw new Error('No se encontró decoding async en fase11.js');
  a = a.split("decoding = 'async'").join("decoding = 'auto'");
  writeFileSync(f, a);
}

// HTML de la PWA: etiquetas de iPhone, manifest, estilos y scripts propios
let html = readFileSync('web/index.html', 'utf8');
const sub = (a, b) => { if (!html.includes(a)) throw new Error('No se encontró en index.html: ' + a); html = html.replace(a, b); };
sub('<title>LocalFy</title>', `<title>LocalFy</title>
  <meta name="theme-color" content="#121212">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
  <meta name="apple-mobile-web-app-title" content="LocalFy">
  <link rel="manifest" href="manifest.webmanifest">
  <link rel="apple-touch-icon" href="icons/apple-touch-icon-180.png">
  <link rel="icon" type="image/png" href="icons/icon-192.png">`);
sub('<script src="app.js"></script>', '<script src="app.js"></script>\n  <script src="pwa-audio.js"></script>');
sub('</head>', '  <link rel="stylesheet" href="pwa.css">\n</head>');
sub('<script src="android-bridge.js"></script>', '<script src="pwa-config.js"></script>\n  <script src="android-bridge.js"></script>\n  <script src="pwa-init.js"></script>');
writeFileSync('pwa/index.html', html);

// Service worker: lista de archivos de la estructura (sin configs ni pwa-config.js: esos van siempre por red)
const NOCACHE = new Set(['sw.js', 'sw.template.js', 'b2-config.json', 'social-config.json', 'pwa-config.js']);
const files = [];
(function walk(d) { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else { const r = relative('pwa', p).replace(/\\/g, '/'); if (!NOCACHE.has(r)) files.push(r); } } })('pwa');
files.sort();
const h = createHash('sha1'); for (const f of files) h.update(f).update(readFileSync(join('pwa', f)));
writeFileSync('pwa/sw.js', readFileSync('src/pwa/static/sw.template.js', 'utf8').replace('__VERSION__', h.digest('hex').slice(0, 10)).replace('__FILES__', JSON.stringify(files)));
rmSync('pwa/sw.template.js');

console.log(`pwa/ listo (${files.length} archivos en caché)`);
if (removed.length) console.log('Claves quitadas de la build → ' + removed.join(', '));
else console.log('AVISO: la build pública INCLUYE las claves de Tigris (legibles por quien abra el enlace)');
if (!stream) console.log('AVISO: sin streamBase (la lista de canciones fallará por CORS)');
if (!process.env.PROXY_URL) console.log('AVISO: PROXY_URL vacío (Deezer y LRCLIB no funcionarán hasta definirlo)');
