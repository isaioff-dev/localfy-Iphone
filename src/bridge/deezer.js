// Metadatos desde Deezer (https://api.deezer.com). Gratis, sin cuenta y sin clave.
//  1) Completa SOLO lo que falta de cada canción: artista, artista del álbum, álbum, año, género, n.º de pista y portada.
//     Nunca pisa lo que ya tiene el archivo (y tus ediciones mandan sobre todo).
//  2) Foto de cada artista (circular en su perfil y en la lista de artistas).
//  3) Catálogo de un artista (para su perfil): últimos lanzamientos y álbumes que no tienes.
// Todo se pide desde el programa (no desde la pantalla), de forma pausada, y se guarda en el teléfono:
// cada canción se consulta una sola vez; las que no se encuentran se reintentan a los 7 días.
// Las canciones del teléfono SÍ se consultan (se envía su título y artista a Deezer para completar lo que falte).
import { http, NetError } from './http.js';
import { kvGet, kvSet } from './store.js';
import { saveCover, hasCover, coverRef } from './covers.js';
import { sha1hex, sleep, norm } from './util.js';

const BASE = 'https://api.deezer.com';
const UA = 'LocalFy/2.0 (reproductor de musica)';
const GAP_MS = 260;                  // Deezer admite 50 consultas cada 5 s: aquí ~4 por segundo, muy por debajo
const MISS_DAYS = 7;                 // lo no encontrado se reintenta a los 7 días
const ARTIST_TTL_DAYS = 2;           // el catálogo de un artista se refresca cada 2 días
const MAX_ITEMS = 30000;
const MAX_ALBUMS = 20000;
const TIMEOUT_MS = 12000;
const COVER_PX = 600, PHOTO_PX = 500, CAT_PX = 300;

const sha1 = (s) => sha1hex(s);
const KEY = 'deezer';

// «Canción (feat. X) - Remastered 2011» → «Canción»
export function cleanTitle(t) {
  return String(t || '')
    .replace(/\s*[(\[][^)\]]*(feat|ft\.|with|remaster|live|version|mono|stereo|official|video|audio|lyric|bonus|deluxe|explicit|edit|mix)[^)\]]*[)\]]/ig, '')
    .replace(/\s+-\s+[^-]*(remaster|version|mix|edit|live|mono|stereo|bonus)[^-]*$/i, '')
    .replace(/\s+/g, ' ').trim();
}
// «Artista A; Artista B feat. C» → «Artista A»   (para comparar canciones)
export function mainArtist(a) {
  const s = String(a || '').split(/\s*(?:;|\/|\sfeat\.?\s|\sft\.?\s|\sfeaturing\s|\s&\s|,)\s*/i)[0].trim();
  return /^(artista desconocido|unknown artist|various artists|varios artistas)$/i.test(s) ? '' : s;
}
// Igual que primaryArtist() de la pantalla: de aquí sale la clave del artista (foto, perfil)
const SEP_RE = /\s*(?:;|\s\/\s|\sfeat\.?\s|\sft\.?\s|\sfeaturing\s)\s*/i;
export function screenArtist(a) {
  const s = String(a || '').split(SEP_RE)[0].trim();
  return /^(artista desconocido|unknown artist|various artists|varios artistas)$/i.test(s) ? '' : s;
}
const photoKey = (a) => norm(screenArtist(a));

export const isUnknownAlbum = (a) => !a || /desconocid|unknown/i.test(a);
export const isUnknownArtist = (a) => !a || /^(artista desconocido|unknown artist)$/i.test(String(a).trim());
export const keyOf = (t) => {
  const a = norm(mainArtist(t.artist)), ti = norm(cleanTitle(t.title));
  return a && ti ? a + '|' + ti : '';
};
export const needs = (t) => !t.genre || !t.year || !t.cover || isUnknownAlbum(t.album) || isUnknownArtist(t.artist) || !t.albumArtist || !t.track;

// Tipo y nombre «limpio» de un álbum: «Nombre (Deluxe Edition)» → «nombre»
const EDITION_RE = /(deluxe|edition|remaster|expanded|anniversary|version|bonus|explicit|special|complete|collector|platinum|tour)/i;
export function albumClean(name) {
  const base = String(name || '')
    .replace(/\s-\s*(single|ep)$/i, '')
    .replace(new RegExp('\\s*[(\\[][^)\\]]*' + EDITION_RE.source + '[^)\\]]*[)\\]]', 'ig'), '')
    .replace(new RegExp('\\s-\\s*[^-]*' + EDITION_RE.source + '[^-]*$', 'i'), '');
  return norm(base) || String(name || '').toLowerCase().trim();     // títulos que no son latinos no deben fusionarse todos en uno
}
const TYPES = { album: 'album', ep: 'ep', single: 'single' };
const COMPILATION_RE = /\b(greatest hits|best of|the very best|essentials|collection|now that|compilation|hits)\b/i;

// Deezer: https://cdn-images.dzcdn.net/images/cover/<md5>/1000x1000-000000-80-0-0.jpg → mismo archivo en otro tamaño.
// Si no hay imagen, el enlace trae el identificador vacío («/cover//»), y eso se descarta.
const sized = (u, px) => {
  const s = String(u || '');
  if (!s || /\/(cover|artist)\/\//.test(s)) return '';
  return /\/\d+x\d+-/.test(s) ? s.replace(/\/\d+x\d+-/, `/${px}x${px}-`) : s;
};
const bestPic = (o) => (o && (o.picture_xl || o.picture_big || o.picture_medium || o.picture)) || '';
const bestCover = (o) => (o && (o.cover_xl || o.cover_big || o.cover_medium || o.cover)) || '';
const yearOf = (d) => { const y = parseInt(String(d || '').slice(0, 4), 10) || 0; return y >= 1900 && y <= 2100 ? y : 0; };
const cleanName = (s) => String(s || '').replace(/"/g, ' ').replace(/\s+/g, ' ').trim();
const mapVarious = (n) => (/^(various artists|varios artistas|va)$/i.test(String(n || '').trim()) ? 'Varios artistas' : String(n || '').trim());

export function createDeezer({ getColor, isOn, onUpdate, base = BASE, gap = GAP_MS }) {
  let cache = null;
  let saveTimer = null;
  const verified = new Set();                 // imágenes que ya se comprobó que existen
  const queue = new Map();                    // key → { key, title, artist, album, duration, ids:Set, needCover, needTrack }
  const aqueue = new Map();                   // clave de artista → { name, ids:Set }   (fotos de artistas)
  let running = false;
  let blockedUntil = 0;
  let fails = 0;
  let outbox = [];
  let outTimer = null;

  // ---------- Caché ----------
  const fresh = () => ({ v: 2, items: {}, albums: {}, canon: {}, artists: {}, pics: {}, genres: {}, colors: {} });
  async function init() {
    const j = await kvGet(KEY, null);
    cache = j && typeof j.items === 'object' ? j : fresh();
    for (const k of ['albums', 'canon', 'artists', 'pics', 'genres', 'colors']) if (!cache[k] || typeof cache[k] !== 'object') cache[k] = {};
  }
  function load() { if (!cache) cache = fresh(); return cache; }
  function saveSoon() { clearTimeout(saveTimer); saveTimer = setTimeout(flush, 2000); }
  function flush() {
    if (!cache) return;
    clearTimeout(saveTimer); saveTimer = null;
    const trim = (obj, max) => {
      const keys = Object.keys(obj);
      if (keys.length <= max) return;
      keys.sort((a, b) => (obj[a].at || 0) - (obj[b].at || 0));
      for (const k of keys.slice(0, keys.length - max)) delete obj[k];
    };
    trim(cache.items, MAX_ITEMS);
    trim(cache.albums, MAX_ALBUMS);
    kvSet(KEY, cache);
  }

  // ---------- Límite de velocidad (compartido) ----------
  // Las consultas del usuario (perfil de artista) pasan antes que las de segundo plano.
  const hiQ = [], loQ = [];
  let lastReq = 0, pumping = false;
  function slot(hi) {
    return new Promise((resolve) => { (hi ? hiQ : loQ).push(resolve); pump(); });
  }
  async function pump() {
    if (pumping) return;
    pumping = true;
    try {
      while (hiQ.length || loQ.length) {
        const hi = hiQ.length > 0;
        const need = Math.max(lastReq + gap, hi ? 0 : blockedUntil) - Date.now();
        if (need > 0) { await sleep(Math.min(need, 500)); continue; }
        lastReq = Date.now();
        (hi ? hiQ : loQ).shift()();
      }
    } finally { pumping = false; }
  }

  // Devuelve el JSON, o null si Deezer dice que no existe (código 800). Lanza NetError si hay que esperar.
  async function api(pathAndQuery, hi) {
    await slot(hi);
    let res;
    try {
      res = await http({ url: base.replace(/\/+$/, '') + pathAndQuery, headers: { 'User-Agent': UA, 'Accept-Language': 'es-ES,es;q=0.9,en;q=0.5' }, as: 'json', timeout: TIMEOUT_MS });
    } catch (e) { throw new NetError('sin conexión'); }
    if (res.status === 403 || res.status === 429 || res.status >= 500) {
      fails++;
      blockedUntil = Date.now() + Math.min(300000, 20000 * fails);
      throw new NetError('Deezer ' + res.status);
    }
    if (res.status === 404) return null;
    if (!res.ok) throw new Error('Deezer ' + res.status);
    const j = res.json;
    if (j == null) throw new NetError('respuesta no válida');
    if (j.error) {
      // Deezer contesta 200 con un objeto «error». Código 4 / 'Quota' = demasiadas consultas seguidas: se espera un poco.
      const code = Number(j.error.code) || 0, msg = String(j.error.message || j.error.type || '');
      if (code === 4 || code === 700 || /quota|limit/i.test(msg)) {
        fails++;
        blockedUntil = Date.now() + Math.min(120000, 6000 * fails);
        throw new NetError('Deezer: ' + msg);
      }
      if (code === 800 || /no data/i.test(msg)) return null;
      throw new Error('Deezer: ' + msg);
    }
    fails = 0;
    return j;
  }
  const qs = (o) => '?' + Object.entries(o).filter(([, v]) => v !== '' && v != null).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');

  // ---------- Imágenes ----------
  async function downloadArt(url, name) {
    if (!url) return '';
    const out = coverRef(name + '.jpg');
    if (verified.has(out) || hasCover(out)) { verified.add(out); return out; }
    try {
      const res = await http({ url, headers: { 'User-Agent': UA }, as: 'bytes', timeout: 15000 });
      if (!res.ok || res.bytes.length < 500) return '';
      const ref = await saveCover(name + '.jpg', res.bytes);
      if (!ref) return '';
      verified.add(ref);
      const c = load();
      if (c.colors[ref] === undefined) { try { c.colors[ref] = (getColor && (await getColor(res.bytes))) || ''; } catch { c.colors[ref] = ''; } }
      return ref;
    } catch { return ''; }
  }
  const coverOk = (p) => { if (!p) return false; if (verified.has(p)) return true; if (hasCover(p)) { verified.add(p); return true; } return false; };

  // ---------- Foto del artista ----------
  const picOk = (p) => !!(p && !p.none && coverOk(p.ref));
  const picKnown = (pk) => { const p = load().pics[pk]; return picOk(p) || !!(p && p.none && Date.now() - p.at < MISS_DAYS * 864e5); };
  // Guarda la foto de un artista (si aún no la tiene). Devuelve la ficha o null.
  async function setPic(pk, id, name, url) {
    const c = load();
    const prev = c.pics[pk];
    if (picOk(prev)) return prev;
    const u = sized(url, PHOTO_PX);
    if (!u) { c.pics[pk] = { at: Date.now(), none: true, id: id || (prev && prev.id) || 0, name: name || '' }; saveSoon(); return null; }
    const ref = await downloadArt(u, 'dz_ar_' + sha1(u).slice(0, 16));
    if (!ref) return null;                                    // no se pudo bajar: se reintenta luego, sin marcarlo como «no existe»
    c.pics[pk] = { at: Date.now(), id: id || 0, name: name || '', url: u, ref, color: c.colors[ref] || '' };
    saveSoon();
    return c.pics[pk];
  }

  // ---------- Elegir el resultado correcto ----------
  const BAD_VERSION = /\b(live|remix|karaoke|tribute|instrumental|acoustic|cover|sped up|slowed|8d)\b/i;
  function pickBest(results, t) {
    const nt = norm(cleanTitle(t.title)), na = norm(mainArtist(t.artist));
    const ours = norm(t.title + ' ' + (t.album || ''));
    const ownAlbum = isUnknownAlbum(t.album) ? '' : albumClean(t.album);
    let best = null, bestScore = 0;
    for (const r of Array.isArray(results) ? results : []) {
      if (!r || r.type !== 'track' || !r.title) continue;
      const rt = norm(cleanTitle(r.title)), ra = norm(mainArtist(r.artist && r.artist.name));
      let s = 0;
      if (rt === nt) s += 50; else if (rt && nt && (rt.includes(nt) || nt.includes(rt)) && Math.min(rt.length, nt.length) >= 4) s += 15; else continue;
      if (na) {
        if (ra === na) s += 30; else if (ra && (ra.includes(na) || na.includes(ra)) && Math.min(ra.length, na.length) >= 3) s += 15; else continue;   // otro artista = otra canción
      }
      const dur = (t.duration || 0), rd = r.duration || 0;
      if (dur > 0 && rd > 0) {
        const d = Math.abs(dur - rd);
        if (d <= 3) s += 25; else if (d <= 10) s += 8; else if (d > 30) continue; else s -= 15;
      }
      const albTitle = (r.album && r.album.title) || '';
      // versiones en vivo / remix / karaoke: solo si la tuya también lo es
      if (BAD_VERSION.test(r.title + ' ' + albTitle) && !BAD_VERSION.test(ours)) s -= 30;
      // el álbum que ya tienes manda; los recopilatorios («Greatest Hits»…) solo si no hay otra opción
      if (ownAlbum && albumClean(albTitle) === ownAlbum) s += 20;
      else if (COMPILATION_RE.test(albTitle) && !COMPILATION_RE.test(t.album || '')) s -= 10;
      if (s > bestScore) { best = r; bestScore = s; }
    }
    return bestScore >= 60 ? best : null;
  }

  // ---------- Álbum (una consulta por álbum, no por canción) ----------
  async function getAlbum(id, hi) {
    const c = load();
    const hit = c.albums[id];
    if (hit) return hit;
    const j = await api('/album/' + encodeURIComponent(id), hi);
    if (!j || !j.id) return null;
    const g = j.genres && Array.isArray(j.genres.data) && j.genres.data[0] ? String(j.genres.data[0].name || '') : '';
    const a = c.albums[id] = {
      at: Date.now(), title: j.title || '', year: yearOf(j.release_date), genre: g,
      artistId: (j.artist && j.artist.id) || 0, artist: mapVarious(j.artist && j.artist.name),
      record: String(j.record_type || '').toLowerCase() === 'compile' ? 'compile' : (TYPES[String(j.record_type || '').toLowerCase()] || 'album'),
      art: bestCover(j), n: j.nb_tracks || 0
    };
    saveSoon();
    return a;
  }

  // ---------- Canciones: cola en segundo plano ----------
  function enqueue(tracks) {
    if (!isOn()) return 0;
    const c = load();
    let added = 0;
    for (const t of tracks || []) {
      // Foto del artista (independiente de la canción)
      const pk = photoKey(t.artist);
      if (pk && !picKnown(pk)) {
        let a = aqueue.get(pk);
        if (!a) { a = { name: screenArtist(t.artist), ids: new Set() }; aqueue.set(pk, a); }
        a.ids.add(t.id);
      }
      if (!needs(t)) continue;
      const k = keyOf(t);
      if (!k) continue;
      const e = c.items[k];
      if (e && e.miss && Date.now() - e.at < MISS_DAYS * 864e5) continue;
      const wantCover = !t.cover, wantTrack = !t.track;
      const done = e && !e.miss && e.v === 2 && (e.det || !e.albumId) && !(wantCover && e.art && !coverOk(e.cover)) && !(wantTrack && !e.tn);
      if (done) continue;                                                // ya está guardado
      let q = queue.get(k);
      if (!q) { q = { key: k, title: t.title, artist: t.artist, album: t.album, duration: t.duration || 0, ids: new Set(), needCover: false, needTrack: false }; queue.set(k, q); added++; }
      q.ids.add(t.id);
      if (wantCover) q.needCover = true;
      if (wantTrack) q.needTrack = true;
    }
    if (queue.size || aqueue.size) run();
    return added;
  }

  function metaOf(e, pk) {
    const c = load();
    const p = pk && c.pics[pk];
    return {
      genre: e ? (e.genre || '') : '', year: e ? (e.year || 0) : 0, album: e ? (e.album || '') : '',
      artist: e ? (e.artistName || '') : '', albumArtist: e ? (e.albumArtist || '') : '',
      track: e ? (e.track || 0) : 0, disc: e ? (e.disc || 0) : 0,
      cover: e && coverOk(e.cover) ? e.cover : '', color: (e && coverOk(e.cover) && c.colors[e.cover]) || '',
      apic: picOk(p) ? p.ref : '', apicc: picOk(p) ? (p.color || c.colors[p.ref] || '') : ''
    };
  }
  function emit(ids, meta) {
    for (const id of ids) outbox.push({ id, meta });
    if (!outTimer) outTimer = setTimeout(flushOut, 2500);
  }
  function flushOut() {
    clearTimeout(outTimer); outTimer = null;
    if (!outbox.length) return;
    const list = outbox; outbox = [];
    try { onUpdate && onUpdate(list); } catch { /* no crítico */ }
  }

  let retryTimer = null;
  function scheduleRetry() {
    if (retryTimer) return;
    retryTimer = setTimeout(() => { retryTimer = null; fails = 0; blockedUntil = 0; if (queue.size || aqueue.size) run(); }, 120000);
  }

  // Busca la canción en Deezer: primero con el filtro exacto (artista + título); si no sale, búsqueda libre.
  async function findTrack(q) {
    const na = cleanName(mainArtist(q.artist)), nt = cleanName(cleanTitle(q.title));
    let r = null;
    if (na) {
      const j = await api('/search/track' + qs({ q: `artist:"${na}" track:"${nt}"`, limit: 10 }), false);
      r = pickBest(j && j.data, q);
    }
    if (!r) {
      const j2 = await api('/search/track' + qs({ q: `${na} ${nt}`.trim(), limit: 15 }), false);
      r = pickBest(j2 && j2.data, q);
    }
    return r;
  }

  // Búsqueda inmediata de UNA canción (botón «Rellenar con Deezer» del editor). No necesita que haya artista.
  async function lookupNow(q) {
    const r = await findTrack({ title: q.title, artist: q.artist, album: q.album, duration: q.duration || 0 });
    if (!r) return null;
    const alb = r.album && r.album.id ? await getAlbum(r.album.id, true) : null;
    let track = 0;
    try { const tr = await api('/track/' + encodeURIComponent(r.id), true); track = parseInt(tr && tr.track_position, 10) || 0; } catch (e) { if (e instanceof NetError) throw e; }
    return { artist: (r.artist && r.artist.name) || '', album: (alb && alb.title) || (r.album && r.album.title) || '', albumArtist: alb ? alb.artist : '', year: alb ? alb.year : 0, genre: alb ? alb.genre : '', track };
  }

  async function doSong(k, q) {
    const c = load();
    const pk = photoKey(q.artist);
    let e = c.items[k];
    if (!(e && !e.miss && e.v === 2)) {
      const r = await findTrack(q);
      if (!r) { c.items[k] = { at: Date.now(), miss: true }; saveSoon(); return; }
      let alb = r.album || {};
      // Varias ediciones del mismo álbum («X», «X (Deluxe)») se tratan como una sola: gana la primera que se vio
      const ck = norm(mainArtist(q.artist)) + '|' + albumClean(alb.title);
      const canon = c.canon[ck];
      if (canon) alb = { id: canon.id, title: canon.title, cover_xl: canon.art };
      else if (alb.id) c.canon[ck] = { id: alb.id, title: alb.title || '', art: bestCover(alb) };
      e = c.items[k] = {
        v: 2, at: Date.now(), trackId: r.id, artistId: (r.artist && r.artist.id) || 0, artistName: (r.artist && r.artist.name) || '',
        albumId: alb.id || 0, album: alb.title || '', art: bestCover(alb), pic: bestPic(r.artist),
        genre: '', year: 0, albumArtist: '', cover: ''
      };
    }
    // Género, año y artista del álbum: salen de la ficha del álbum (una vez por álbum)
    if (!e.det && e.albumId) {
      const alb = await getAlbum(e.albumId, false);
      if (alb) {
        e.genre = alb.genre; e.year = alb.year; e.albumArtist = alb.artist; e.det = 1;
        if (alb.title) e.album = alb.title;
        if (alb.art && !e.art) e.art = alb.art;
      }
    }
    // N.º de pista y disco: solo si a la canción le falta
    if (q.needTrack && !e.tn && e.trackId) {
      const tr = await api('/track/' + encodeURIComponent(e.trackId), false);
      if (tr) { e.track = parseInt(tr.track_position, 10) || 0; e.disc = parseInt(tr.disk_number, 10) || 0; }
      e.tn = 1;
    }
    if (q.needCover && e.art && !coverOk(e.cover)) {
      const u = sized(e.art, COVER_PX);
      e.cover = u ? (await downloadArt(u, 'dz_' + sha1(u).slice(0, 16)) || '') : '';
    }
    // La foto del artista viene gratis en la misma respuesta: se aprovecha si el nombre coincide
    if (pk && !picOk(c.pics[pk]) && e.pic && e.artistName && (norm(e.artistName) === pk || norm(mainArtist(e.artistName)) === norm(mainArtist(q.artist)))) {
      await setPic(pk, e.artistId, e.artistName, e.pic);
    }
    emit(q.ids, metaOf(e, pk));
    saveSoon();
  }

  async function doArtist(pk, a) {
    const c = load();
    if (picKnown(pk)) { emit(a.ids, metaOf(null, pk)); return; }        // ya la trajo una canción
    const p0 = c.pics[pk];
    if (p0 && p0.url && !p0.none) {                                        // se conoce la dirección pero falta el archivo
      const ref = await downloadArt(p0.url, 'dz_ar_' + sha1(p0.url).slice(0, 16));
      if (ref) { p0.ref = ref; p0.color = c.colors[ref] || ''; saveSoon(); emit(a.ids, metaOf(null, pk)); return; }
    }
    const nm = cleanName(a.name);
    const j = await api('/search/artist' + qs({ q: nm, limit: 5 }), false);
    const list = (j && j.data) || [];
    const hit = list.find((r) => r && r.id && norm(r.name) === pk);
    if (!hit) { c.pics[pk] = { at: Date.now(), none: true, id: 0, name: '' }; saveSoon(); return; }
    await setPic(pk, hit.id, hit.name, bestPic(hit));
    emit(a.ids, metaOf(null, pk));
  }

  async function run() {
    if (running) return;
    running = true;
    try {
      while ((queue.size || aqueue.size) && isOn()) {
        const isSong = queue.size > 0;
        const [k, q] = (isSong ? queue : aqueue).entries().next().value;
        try {
          if (isSong) await doSong(k, q); else await doArtist(k, q);
        } catch (err) {
          if (err instanceof NetError) {
            // Sin internet o Deezer pide calma: no se guarda nada y se reintenta más tarde.
            if (fails > 0 && fails < 4) { await sleep(Math.max(1000, blockedUntil - Date.now())); continue; }
            scheduleRetry();
            break;
          }
          // Error raro con esta canción/artista: se salta (no se marca como «no encontrada»)
        }
        (isSong ? queue : aqueue).delete(k);
        saveSoon();
      }
    } finally { running = false; flushOut(); }
  }

  // ---------- Catálogo de un artista ----------
  async function genreNames() {
    const c = load();
    if (Object.keys(c.genres).length) return c.genres;
    try {
      const j = await api('/genre', true);
      for (const g of (j && j.data) || []) if (g && g.id != null) c.genres[g.id] = String(g.name || '');
      saveSoon();
    } catch { /* sin géneros: no pasa nada */ }
    return c.genres;
  }

  // owned: nombres de álbumes que ya tienes (para no descargar sus portadas)
  async function artist(name, owned) {
    const nm = screenArtist(name) || mainArtist(name);
    if (!nm) return { found: false };
    const c = load();
    const k = norm(nm);
    const cached = c.artists[k];
    const isFresh = cached && Date.now() - cached.at < ARTIST_TTL_DAYS * 864e5;
    let entry = cached;
    let offline = false;
    if (!isFresh) {
      try {
        let artistId = cached && cached.artistId, artistName = cached && cached.artistName;
        if (!artistId) {
          const s = await api('/search/artist' + qs({ q: cleanName(nm), limit: 5 }), true);
          const hit = ((s && s.data) || []).find((r) => r && r.id && norm(r.name) === k);
          if (!hit) {
            c.artists[k] = { at: Date.now(), none: true };
            saveSoon();
            return { found: false };
          }
          artistId = hit.id; artistName = hit.name;
          if (!picKnown(k)) await setPic(k, hit.id, hit.name, bestPic(hit));       // la foto sale de la misma búsqueda
        }
        const genres = await genreNames();
        const seen = new Map();
        let index = 0;
        for (let page = 0; page < 5; page++) {
          const j = await api(`/artist/${encodeURIComponent(artistId)}/albums` + qs({ limit: 100, index }), true);
          const data = (j && j.data) || [];
          for (const r of data) {
            if (!r || !r.id || !r.title) continue;
            const rec = String(r.record_type || 'album').toLowerCase();
            if (rec === 'compile' || !TYPES[rec]) continue;
            const type = TYPES[rec];
            const key = type + '|' + albumClean(r.title);
            const date = r.release_date || '';
            const prev = seen.get(key);
            if (prev && prev.date <= date) continue;           // de varias ediciones, la más antigua (el lanzamiento original)
            seen.set(key, { id: r.id, name: String(r.title).trim(), clean: albumClean(r.title), type, date, year: yearOf(date), trackCount: r.nb_tracks || 0, genre: genres[r.genre_id] || '', art: bestCover(r) });
          }
          if (data.length < 100 || !(j && j.next)) break;
          index += 100;
        }
        entry = c.artists[k] = { at: Date.now(), artistId, artistName, albums: [...seen.values()].sort((a, b) => (b.date || '').localeCompare(a.date || '')) };
        saveSoon();
      } catch (err) {
        if (!(err instanceof NetError)) return { found: false, error: String(err && err.message) };
        offline = true;
      }
    }
    if (!entry || entry.none) return { found: false, offline };
    // Portadas de lo que NO tienes (y de los lanzamientos más recientes)
    const own = new Set((owned || []).map((n) => albumClean(n)));
    const need = entry.albums.filter((a, i) => a.art && (i < 8 || !own.has(a.clean)));
    let i = 0;
    await Promise.all(Array.from({ length: Math.min(5, need.length) }, async () => {
      while (i < need.length) {
        const a = need[i++];
        if (!coverOk(a.cover)) { const u = sized(a.art, CAT_PX); a.cover = u ? (await downloadArt(u, 'dza_' + a.id) || '') : ''; }
      }
    }));
    saveSoon();
    const pic = c.pics[k];
    return {
      found: true, offline, stale: !isFresh && offline, artistName: entry.artistName, pic: picOk(pic) ? pic.ref : '', picColor: picOk(pic) ? (pic.color || '') : '',
      albums: entry.albums.map((a) => ({ id: a.id, name: a.name, clean: a.clean, type: a.type, date: a.date, year: a.year, trackCount: a.trackCount, genre: a.genre, cover: coverOk(a.cover) ? a.cover : '' }))
    };
  }

  // ---------- Estado (para Ajustes) ----------
  function status() {
    const c = load();
    let found = 0, missing = 0, photos = 0;
    for (const v of Object.values(c.items)) { if (v.miss) missing++; else found++; }
    for (const p of Object.values(c.pics)) if (p && !p.none) photos++;
    return { on: !!isOn(), pending: queue.size + aqueue.size, found, missing, photos, working: running };
  }

  // Aplica lo guardado a una lista de canciones (solo rellena huecos; devuelve copias, no toca las originales)
  function apply(tracks) {
    if (!isOn()) return tracks;
    const c = load();
    let out = null;
    for (let i = 0; i < tracks.length; i++) {
      const t = tracks[i];
      const k = needs(t) ? keyOf(t) : '';
      const e = k && c.items[k];
      const pk = photoKey(t.artist);
      const meta = metaOf(e && !e.miss ? e : null, pk);
      const p = fill(t, meta);
      if (p) { if (!out) out = tracks.slice(); out[i] = Object.assign({}, t, p); }
    }
    return out || tracks;
  }

  // Borra las marcas «sin resultado» (canciones, fotos de artistas y catálogos) para volver a buscarlas YA, sin esperar los 7 días.
  function retryMissing(tracks) {
    const c = load();
    let n = 0;
    for (const k of Object.keys(c.items)) if (c.items[k] && c.items[k].miss) { delete c.items[k]; n++; }
    for (const k of Object.keys(c.pics)) if (c.pics[k] && c.pics[k].none) { delete c.pics[k]; n++; }
    for (const k of Object.keys(c.artists)) if (c.artists[k] && c.artists[k].none) { delete c.artists[k]; n++; }
    fails = 0; blockedUntil = 0;
    flush();
    if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
    if (tracks && tracks.length) enqueue(tracks);
    return n;
  }

  return { init, enqueue, apply, lookupNow, artist, status, flush, flushOut, retryMissing, pending: () => queue.size + aqueue.size, wake: () => { if (queue.size || aqueue.size) run(); } };
}

// Qué se puede rellenar: solo lo que a la canción le falta (la foto del artista siempre se adjunta).
export function fill(t, meta) {
  const p = {};
  if (!t.genre && meta.genre) p.genre = meta.genre;
  if (!t.year && meta.year) p.year = meta.year;
  if (isUnknownAlbum(t.album) && meta.album) p.album = meta.album;
  if (isUnknownArtist(t.artist) && meta.artist) p.artist = meta.artist;
  // El artista del álbum solo se rellena si el álbum de Deezer es el mismo que el tuyo (o el tuyo no tiene nombre)
  if (!t.albumArtist && meta.albumArtist && (isUnknownAlbum(t.album) || albumClean(meta.album) === albumClean(t.album))) p.albumArtist = meta.albumArtist;
  if (!t.track && meta.track) { p.track = meta.track; if (meta.disc > 1) p.disc = meta.disc; }
  if (!t.cover && meta.cover) { p.cover = meta.cover; p.color = meta.color || ''; }
  if (meta.apic && t.apic !== meta.apic) { p.apic = meta.apic; p.apicc = meta.apicc || ''; }
  return Object.keys(p).length ? p : null;
}
