// Letras en línea desde LRCLIB (https://lrclib.net). Gratis y sin clave.
import { http } from './http.js';
import { kvGet, kvSet } from './store.js';
import { norm, debounce } from './util.js';

const DEFAULT_BASE = 'https://lrclib.net';
const UA = 'LocalFy/1.1 (reproductor de musica local)';
const MISS_DAYS = 7;
const MAX_ITEMS = 4000;
const KEY = 'lrclib';

export function cleanTitle(t) {
  return String(t || '')
    .replace(/\s*[(\[][^)\]]*(feat|ft\.|with|remaster|live|version|mono|stereo|official|video|audio|lyric|bonus|deluxe|explicit|edit|mix)[^)\]]*[)\]]/ig, '')
    .replace(/\s+-\s+[^-]*(remaster|version|mix|edit|live|mono|stereo|bonus)[^-]*$/i, '')
    .replace(/\s+/g, ' ').trim();
}
export function mainArtist(a) {
  const s = String(a || '').split(/\s*(?:;|\/|\sfeat\.?\s|\sft\.?\s|\sfeaturing\s|\s&\s|,)\s*/i)[0].trim();
  return /^(artista desconocido|unknown artist|various artists)$/i.test(s) ? '' : s;
}

export function createLrclib({ parseLrc, base = DEFAULT_BASE }) {
  let cache = { v: 1, items: {} };
  async function init() {
    const j = await kvGet(KEY, null);
    cache = j && typeof j.items === 'object' ? j : { v: 1, items: {} };
  }
  const flush = debounce(() => {
    const keys = Object.keys(cache.items);
    if (keys.length > MAX_ITEMS) {
      keys.sort((a, b) => (cache.items[a].at || 0) - (cache.items[b].at || 0));
      for (const k of keys.slice(0, keys.length - MAX_ITEMS)) delete cache.items[k];
    }
    kvSet(KEY, cache);
  }, 1500);

  async function request(pathAndQuery) {
    const res = await http({ url: base.replace(/\/+$/, '') + pathAndQuery, headers: { 'User-Agent': UA, 'Lrclib-Client': UA }, as: 'json', timeout: 9000 });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error('LRCLIB ' + res.status);
    return res.json;
  }
  const qs = (o) => '?' + Object.entries(o).filter(([, v]) => v !== '' && v != null).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');

  function pickBest(list, { title, artist, duration }) {
    const nt = norm(cleanTitle(title)), na = norm(mainArtist(artist));
    let best = null, bestScore = -1;
    for (const r of Array.isArray(list) ? list : []) {
      if (!r || !(r.syncedLyrics || r.plainLyrics || r.instrumental)) continue;
      const rt = norm(cleanTitle(r.trackName)), ra = norm(mainArtist(r.artistName));
      let s = 0;
      if (rt === nt) s += 50; else if (rt && nt && (rt.includes(nt) || nt.includes(rt))) s += 15; else continue;
      if (na) {
        if (ra === na) s += 30; else if (ra && (ra.includes(na) || na.includes(ra))) s += 15; else continue;
      }
      if (duration > 0 && r.duration > 0) {
        const d = Math.abs(r.duration - duration);
        if (d <= 2) s += 25; else if (d <= 5) s += 10; else if (d > 20) continue; else s -= 20;
      }
      if (r.syncedLyrics) s += 10;
      if (s > bestScore) { best = r; bestScore = s; }
    }
    return best;
  }

  async function fetchRaw(meta) {
    const dur = Math.round(meta.duration || 0);
    const rawTitle = meta.title, rawArtist = meta.artist;
    const cTitle = cleanTitle(rawTitle), cArtist = mainArtist(rawArtist);
    const exact = [];
    if (meta.album && dur > 0) {
      exact.push({ track_name: rawTitle, artist_name: rawArtist, album_name: meta.album, duration: dur });
      if (cTitle !== rawTitle || cArtist !== rawArtist) exact.push({ track_name: cTitle, artist_name: cArtist || rawArtist, album_name: meta.album, duration: dur });
    }
    for (const q of exact) {
      const r = await request('/api/get' + qs(q));
      if (r && (r.syncedLyrics || r.plainLyrics || r.instrumental)) return r;
    }
    let found = pickBest(await request('/api/search' + qs({ track_name: cTitle, artist_name: cArtist })), { title: rawTitle, artist: rawArtist, duration: dur });
    if (!found) found = pickBest(await request('/api/search' + qs({ q: `${cArtist} ${cTitle}`.trim() })), { title: rawTitle, artist: rawArtist, duration: dur });
    return found;
  }

  function shape(it) {
    if (!it) return null;
    if (it.inst) return { synced: null, plain: null, instrumental: true };
    const synced = it.synced ? parseLrc(it.synced) : null;
    const plain = it.plain || (it.synced && !synced ? it.synced.replace(/\[[^\]]*\]/g, '').trim() : null);
    if (!synced && !plain) return null;
    return { synced, plain: synced ? null : plain, instrumental: false };
  }

  async function lookup(meta) {
    if (!meta || !meta.title) return null;
    const key = [norm(mainArtist(meta.artist)), norm(cleanTitle(meta.title)), Math.round((meta.duration || 0) / 3)].join('|');
    const hit = cache.items[key];
    if (hit && (!hit.miss || Date.now() - hit.at < MISS_DAYS * 864e5)) return hit.miss ? null : shape(hit);
    let r;
    try { r = await fetchRaw(meta); } catch { return null; }
    if (!r) { cache.items[key] = { at: Date.now(), miss: true }; flush(); return null; }
    cache.items[key] = { at: Date.now(), synced: r.syncedLyrics || '', plain: r.plainLyrics || '', inst: !!r.instrumental && !r.syncedLyrics && !r.plainLyrics };
    flush();
    return shape(cache.items[key]);
  }
  return { init, lookup, flush: () => flush.flush(), cleanTitle, mainArtist, pickBest };
}
