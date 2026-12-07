// Worker de Cloudflare · PÁGINA DEL ENLACE DE UNA CANCIÓN (la que WhatsApp convierte en tarjeta con la portada)
//
//  Enlace:   https://TU-WORKER/s/<id>?t=Título&a=Artista&b=Álbum
//  - WhatsApp (y Telegram, etc.) leen las etiquetas «og:» de esta página y muestran la PORTADA DEL ÁLBUM, el título y el artista.
//  - La portada se busca en Deezer por artista + título (+ álbum) y se guarda en caché un día.
//  - El enlace NO lleva el audio, ni la ruta del archivo, ni ninguna clave. No hay botón de reproducir ni de descargar.
//  - Quien lo abre en el teléfono: la página intenta abrir LocalFy (localfy://song/<id>). Sin la app solo ve «solo en la app».
//
// Cómo ponerlo (2 minutos):
//  1) Cloudflare ▸ Workers & Pages ▸ Create ▸ Worker ▸ nombre p. ej. «localfy-enlaces» ▸ Edit code ▸ pega TODO este archivo ▸ Deploy.
//     No necesita variables ni secretos.
//  2) Copia la dirección del worker (https://localfy-enlaces.TU-USUARIO.workers.dev) y pónla en config/b2-config.json → "shareBase".
//  (Si prefieres usar tu worker de streaming: copia la función handleShare() dentro de él y llámala cuando la ruta empiece por /s/.
//   Entonces «shareBase» puede ser la misma dirección que «streamBase».)

const APP_SCHEME = 'localfy';
const APP_PACKAGE = 'com.localfy.app';

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const clip = (s, n = 150) => String(s || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);

// «Canción (feat. X) - Remastered» → «Canción»
const cleanTitle = (t) => String(t || '')
  .replace(/\s*[(\[][^)\]]*(feat|ft\.|with|remaster|live|version|mono|stereo|official|video|audio|lyric|bonus|deluxe|explicit|edit|mix)[^)\]]*[)\]]/ig, '')
  .replace(/\s+-\s+[^-]*(remaster|version|mix|edit|live|mono|stereo|bonus)[^-]*$/i, '')
  .replace(/\s+/g, ' ').trim();
const mainArtist = (a) => String(a || '').split(/\s*(?:;|\/|\sfeat\.?\s|\sft\.?\s|\sfeaturing\s|\s&\s|,)\s*/i)[0].trim();

// Portada de Deezer (500 px: WhatsApp prefiere imágenes de menos de ~300 KB)
async function findCover(artist, title, album) {
  const na = norm(mainArtist(artist)), nt = norm(cleanTitle(title)), nb = norm(album);
  if (!nt) return '';
  const tries = [];
  if (na) tries.push(`artist:"${mainArtist(artist).replace(/"/g, ' ')}" track:"${cleanTitle(title).replace(/"/g, ' ')}"`);
  tries.push(`${mainArtist(artist)} ${cleanTitle(title)}`.trim());
  for (const q of tries) {
    let j;
    try {
      const r = await fetch('https://api.deezer.com/search/track?limit=10&q=' + encodeURIComponent(q), { cf: { cacheEverything: true, cacheTtl: 86400 } });
      j = await r.json();
    } catch { continue; }
    let best = null, bestScore = 0;
    for (const x of (j && j.data) || []) {
      if (!x || !x.title || !x.album) continue;
      const rt = norm(cleanTitle(x.title)), ra = norm(mainArtist(x.artist && x.artist.name));
      let s = 0;
      if (rt === nt) s += 50; else if (rt && (rt.includes(nt) || nt.includes(rt)) && Math.min(rt.length, nt.length) >= 4) s += 15; else continue;
      if (na) { if (ra === na) s += 30; else if (ra && (ra.includes(na) || na.includes(ra))) s += 15; else continue; }
      if (nb && norm(x.album.title) === nb) s += 20;
      if (s > bestScore) { best = x; bestScore = s; }
    }
    const c = best && best.album && (best.album.cover_big || best.album.cover_xl || best.album.cover_medium);
    if (bestScore >= 60 && c && !/\/cover\/\//.test(c)) return c;
  }
  return '';
}

function page({ id, title, artist, album, cover, self }) {
  const t = title || 'Canción';
  const sub = [artist, album].filter(Boolean).join(' · ');
  const desc = (sub ? sub + ' — ' : '') + 'Escúchala en LocalFy';
  const intent = `intent://song/${encodeURIComponent(id)}#Intent;scheme=${APP_SCHEME};package=${APP_PACKAGE};end`;
  const direct = `${APP_SCHEME}://song/${encodeURIComponent(id)}`;
  return `<!doctype html>
<html lang="es"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>${esc(t)}${artist ? ' · ' + esc(artist) : ''} — LocalFy</title>
<meta property="og:site_name" content="LocalFy">
<meta property="og:type" content="music.song">
<meta property="og:title" content="${esc(t)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(self)}">
${cover ? `<meta property="og:image" content="${esc(cover)}">
<meta property="og:image:width" content="500">
<meta property="og:image:height" content="500">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${esc(cover)}">` : '<meta name="twitter:card" content="summary">'}
<meta name="twitter:title" content="${esc(t)}">
<meta name="twitter:description" content="${esc(desc)}">
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #121212; color: #fff; font: 16px/1.4 system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; padding: 24px; }
  main { width: 100%; max-width: 360px; text-align: center; }
  .cov { width: 100%; aspect-ratio: 1; border-radius: 14px; object-fit: cover; background: #282828; box-shadow: 0 18px 50px rgba(0,0,0,.55); display: block; }
  .ph { width: 100%; aspect-ratio: 1; border-radius: 14px; background: linear-gradient(135deg, #1db954, #0b3d1d); }
  h1 { font-size: 22px; margin: 20px 0 2px; }
  .a { color: #b3b3b3; margin: 0 0 22px; }
  a.btn { display: block; background: #1db954; color: #000; font-weight: 700; text-decoration: none; padding: 14px; border-radius: 999px; }
  p.n { color: #8a8a8a; font-size: 13px; margin: 16px 4px 0; }
</style>
</head><body>
<main>
  ${cover ? `<img class="cov" src="${esc(cover)}" alt="Portada de ${esc(album || t)}">` : '<div class="ph"></div>'}
  <h1>${esc(t)}</h1>
  <p class="a">${esc(sub)}</p>
  <a class="btn" id="open" href="${esc(intent)}">Abrir en LocalFy</a>
  <p class="n">Esta canción solo se puede escuchar dentro de la app LocalFy. Este enlace no contiene el audio.</p>
</main>
<script>
  // En Android se intenta abrir la app sola; si no está instalada, no pasa nada (se queda esta página).
  (function () {
    var ua = navigator.userAgent || '';
    var btn = document.getElementById('open');
    if (!/Android/i.test(ua)) { btn.setAttribute('href', ${JSON.stringify(direct)}); return; }
    setTimeout(function () { location.href = ${JSON.stringify(intent)}; }, 400);
  })();
</script>
</body></html>`;
}

export async function handleShare(req, env, ctx) {
  const url = new URL(req.url);
  const m = /^\/s\/([A-Za-z0-9_-]{1,64})\/?$/.exec(url.pathname);
  if (!m) return null;
  const id = m[1];
  const title = clip(url.searchParams.get('t')), artist = clip(url.searchParams.get('a')), album = clip(url.searchParams.get('b'));
  const cover = await findCover(artist, title, album);
  const html = page({ id, title, artist, album, cover, self: url.origin + url.pathname + url.search });
  return new Response(req.method === 'HEAD' ? null : html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
      'X-Robots-Tag': 'noindex, nofollow',
      'Referrer-Policy': 'no-referrer'
    }
  });
}

export default {
  async fetch(req, env, ctx) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('Método no permitido', { status: 405 });
    const r = await handleShare(req, env, ctx);
    if (r) return r;
    return new Response('LocalFy enlaces OK', { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }
};
