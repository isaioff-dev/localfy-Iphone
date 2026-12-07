// Biblioteca de música en Tigris Data (compatible con S3, solo lectura). Port de b2.js de la versión de PC.
// Estructura esperada en el bucket:  Artista/Álbum/01 - Canción.mp3  (+ .lrc, .mp4 canvas, cover.jpg)
import { parseBuffer, selectCover } from 'music-metadata';
import { http, NetError } from './http.js';
import { kvGet, kvSet } from './store.js';
import { saveCover, coverRef, hasCover } from './covers.js';
import { getColor } from './color.js';
import { norm, extOf, baseName, stem, dirName, sha1hex, pool, utf8, fromUtf8, bytesToHex } from './util.js';

const AUDIO_EXT = new Set(['.mp3', '.flac', '.m4a', '.m4b', '.aac', '.wav', '.ogg', '.oga', '.opus', '.wma', '.aiff', '.aif', '.ape', '.wv', '.mka']);
const VIDEO_EXT = new Set(['.mp4', '.webm', '.m4v', '.mov', '.ogv', '.mkv']);
const IMG_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const COVER_NAMES = ['cover', 'folder', 'front', 'album', 'albumart', 'artwork'];
const MIME = { '.mp3': 'audio/mpeg', '.flac': 'audio/flac', '.m4a': 'audio/mp4', '.m4b': 'audio/mp4', '.aac': 'audio/aac', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.opus': 'audio/ogg', '.wma': 'audio/x-ms-wma', '.aiff': 'audio/aiff', '.aif': 'audio/aiff' };
const TAG_BYTES = 1024 * 1024;
const MP3_FIRST = 256 * 1024;
const CACHE_VERSION = 2;
const CACHE_KEY = 'b2cache';
const DEFAULT_ENDPOINT = 'https://t3.storage.dev';
const REGION = 'auto';

const sha = (s) => sha1hex(s).slice(0, 16);
// Identifica una imagen por su contenido (muestreo rápido): las canciones de un mismo álbum comparten una sola portada en el teléfono
function bytesKey(b) {
  const step = Math.max(1, Math.floor(b.length / 65536));
  let h = 0x811c9dc5;
  for (let i = 0; i < b.length; i += step) { h ^= b[i]; h = Math.imul(h, 0x01000193) >>> 0; }
  return b.length.toString(16) + h.toString(16).padStart(8, '0');
}
const encPath = (p) => p.split('/').map(encodeURIComponent).join('/');
const cleanPrefix = (p) => { const s = String(p || '').trim().replace(/^\/+/, '').replace(/\/+$/, ''); return s ? s + '/' : ''; };

// Acepta una ruta («canvas/cancion.mp4») o un enlace de Tigris («https://bucket.t3.storage.dev/canvas/cancion.mp4»)
export function parseB2Path(input) {
  let s = String(input || '').trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) {
    try {
      const u = new URL(s);
      let p = decodeURIComponent(u.pathname).replace(/^\/+/, '');
      const legacy = p.match(/^file\/[^/]+\/(.+)$/);     // enlaces del servidor de streaming
      if (legacy) p = legacy[1];
      else if (/^t3\.storage\.dev$|^fly\.storage\.tigris\.dev$/i.test(u.host)) p = p.replace(/^[^/]+\//, '');   // estilo /bucket/ruta
      return p;
    } catch { return ''; }
  }
  s = s.replace(/[?#].*$/, '').replace(/^\/+/, '');
  return /\.[a-z0-9]{2,5}$/i.test(s) ? s : '';
}

export function createB2({ getConfig }) {
  const cfg = () => getConfig() || {};
  const enabled = () => { const c = cfg(); return !!(c.keyId && c.appKey && c.bucket); };
  const endpoint = () => (cfg().apiBase || DEFAULT_ENDPOINT).replace(/\/+$/, '');
  let cache = { version: CACHE_VERSION, key: '', tags: {}, covers: {}, emb: {}, tracks: [] };

  // ---------- Conexión (Tigris Data, compatible con S3) ----------
  // Sin sesión: cada petición se firma con AWS Signature V4 (región «auto»).
  const embJobs = new Map();
  const EMPTY_SHA = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
  const subtle = crypto.subtle;
  const sha256hex = async (str) => bytesToHex(new Uint8Array(await subtle.digest('SHA-256', utf8(str))));
  async function hmac(key, data) {
    const k = await subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return new Uint8Array(await subtle.sign('HMAC', k, typeof data === 'string' ? utf8(data) : data));
  }
  const rfc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (ch) => '%' + ch.charCodeAt(0).toString(16).toUpperCase());
  const hostFor = () => `${cfg().bucket}.${new URL(endpoint()).host}`;
  const xmlUnescape = (s) => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_m, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_m, d) => String.fromCodePoint(parseInt(d, 10))).replace(/&amp;/g, '&');
  let sigKey = { id: '', date: '', key: null };

  async function sign(key, query) {
    const c = cfg();
    const host = hostFor();
    const uri = '/' + String(key || '').split('/').map(rfc).join('/');
    const qs = Object.keys(query || {}).sort().map((k) => `${rfc(k)}=${rfc(query[k])}`).join('&');
    const amz = new Date().toISOString().replace(/[:-]|\.\d{3}/g, '');
    const date = amz.slice(0, 8);
    const scope = `${date}/${REGION}/s3/aws4_request`;
    const signed = 'host;x-amz-content-sha256;x-amz-date';
    const canonical = ['GET', uri, qs, `host:${host}\nx-amz-content-sha256:${EMPTY_SHA}\nx-amz-date:${amz}\n`, signed, EMPTY_SHA].join('\n');
    const sts = `AWS4-HMAC-SHA256\n${amz}\n${scope}\n${await sha256hex(canonical)}`;
    const id = c.keyId + '|' + c.appKey;
    if (sigKey.id !== id || sigKey.date !== date) {
      sigKey = { id, date, key: await hmac(await hmac(await hmac(await hmac(utf8('AWS4' + c.appKey), date), REGION), 's3'), 'aws4_request') };
    }
    const sig = bytesToHex(await hmac(sigKey.key, sts));
    return {
      url: `https://${host}${uri}${qs ? '?' + qs : ''}`,
      headers: { 'x-amz-date': amz, 'x-amz-content-sha256': EMPTY_SHA, Authorization: `AWS4-HMAC-SHA256 Credential=${c.keyId}/${scope}, SignedHeaders=${signed}, Signature=${sig}` }
    };
  }
  async function s3get(key, query, as, range, timeout) {
    const s = await sign(key, query);
    const headers = range ? { ...s.headers, Range: range } : s.headers;
    const res = await http({ url: s.url, headers, as, timeout: timeout || 30000 });
    if (!res.ok) {
      let detail = '';
      try { const t = as === 'bytes' ? fromUtf8(res.bytes || new Uint8Array(0)) : res.text; const m = String(t).match(/<Code>([^<]*)<\/Code>/); detail = m ? m[1] : ''; } catch { /* sin detalle */ }
      const e = new Error(`S3 ${res.status}${detail ? ': ' + detail : ''}`);
      e.status = res.status;
      throw e;
    }
    return res;
  }
  async function authorize() { return { bucketName: cfg().bucket }; }
  // Datos que necesita la interfaz para armar los enlaces de reproducción directa (solo si el bucket es público)
  async function access() {
    if (!enabled()) return { base: '', token: '' };
    return { base: `https://${hostFor()}/`, token: '' };
  }

  async function listAll(prefix) {
    const out = [];
    let token = '';
    do {
      const q = { 'list-type': '2', 'max-keys': '1000' };
      if (prefix) q.prefix = prefix;
      if (token) q['continuation-token'] = token;
      const xml = (await s3get('', q, 'text')).text || '';
      for (const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
        const k = (m[1].match(/<Key>([\s\S]*?)<\/Key>/) || [])[1];
        if (k === undefined) continue;
        const name = xmlUnescape(k);
        if (name.endsWith('/')) continue;
        out.push({ name, size: Number((m[1].match(/<Size>(\d+)<\/Size>/) || [])[1]) || 0, modified: Date.parse((m[1].match(/<LastModified>([^<]*)<\/LastModified>/) || [])[1]) || 0 });
      }
      const next = xml.match(/<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/);
      token = /<IsTruncated>true<\/IsTruncated>/.test(xml) && next ? xmlUnescape(next[1]) : '';
    } while (token);
    return out;
  }

  async function download(fileName, range) { return (await s3get(fileName, null, 'bytes', range, 60000)).bytes; }
  async function fetchText(fileName) { return fromUtf8(await download(fileName)).replace(/^\uFEFF/, ''); }

  // ---------- Recorrer ----------
  async function crawl() {
    const c = cfg();
    const root = cleanPrefix(c.prefix);
    const canvasRoot = cleanPrefix(c.canvasPrefix);
    const files = (await listAll(root)).map((f) => ({ ...f, inCanvasRoot: false }));
    if (canvasRoot && !(root && canvasRoot.startsWith(root))) for (const f of await listAll(canvasRoot)) files.push({ ...f, inCanvasRoot: true });
    const audios = [];
    const folderInfo = new Map();
    const globalVideos = new Map();
    const info = (dir) => { let i = folderInfo.get(dir); if (!i) { i = { cover: null, albumVideo: '', videos: new Map(), lrc: new Map(), covers: new Map() }; folderInfo.set(dir, i); } return i; };
    for (const f of files) {
      const dir = dirName(f.name);
      const rootForRel = f.inCanvasRoot ? canvasRoot : root;
      const relDir = !rootForRel ? dir : dir.startsWith(rootForRel) ? dir.slice(rootForRel.length) : (dir + '/' === rootForRel ? '' : dir);
      const relAll = relDir.split('/').filter(Boolean);
      const inCanvas = f.inCanvasRoot || relAll.some((s) => /^canvas(es)?$/i.test(s.trim()));
      const rel = relAll.filter((s) => !/^canvas(es)?$/i.test(s.trim()));
      const fname = baseName(f.name);
      const ext = extOf(fname);
      const b = norm(stem(fname));
      const inf = info(dir);
      if (AUDIO_EXT.has(ext)) { if (!inCanvas) audios.push({ file: f, rel, dir }); }
      else if (VIDEO_EXT.has(ext)) {
        if (inCanvas) { if (!globalVideos.has(b)) globalVideos.set(b, f.name); }
        else if (b === 'canvas') inf.albumVideo = f.name;
        else { inf.videos.set(b, f.name); if (!globalVideos.has(b)) globalVideos.set(b, f.name); }
      } else if (ext === '.lrc' || ext === '.txt') { if (!inf.lrc.has(b)) inf.lrc.set(b, f.name); }
      else if (IMG_EXT.has(ext) && COVER_NAMES.includes(b)) inf.covers.set(b, f);
    }
    for (const inf of folderInfo.values()) for (const n of COVER_NAMES) if (inf.covers.has(n)) { inf.cover = inf.covers.get(n); break; }
    return { audios, folderInfo, globalVideos };
  }

  // ---------- Nombres y metadatos ----------
  function fromName(fileName, rel) {
    let name = stem(baseName(fileName)).trim();
    let track = 0;
    const tn = name.match(/^(\d{1,3})\s*[-._)\s]\s*(.+)$/);
    if (tn) { track = parseInt(tn[1], 10); name = tn[2].trim(); }
    let artist = '', album = '', title = name;
    if (rel.length >= 2) { artist = rel[0]; album = rel[1]; }
    else if (rel.length === 1) album = rel[0];
    const parts = name.split(/\s+-\s+/);
    if (parts.length >= 2) {
      if (artist && norm(parts[0]) === norm(artist)) title = parts.slice(1).join(' - ');
      else if (!artist) { artist = parts[0]; title = parts.slice(1).join(' - '); }
    }
    return { title: title || name, artist: artist || 'Artista desconocido', album: album || 'Álbum desconocido', track };
  }

  // Las etiquetas ID3 de un MP3 dicen cuánto miden: así se baja solo lo necesario (no 1 MB por canción)
  async function tagBytesFor(file) {
    const ext = extOf(file.name);
    if (ext !== '.mp3') return download(file.name, `bytes=0-${TAG_BYTES - 1}`);
    let buf = await download(file.name, `bytes=0-${MP3_FIRST - 1}`);
    if (buf.length >= 10 && buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) {
      const size = ((buf[6] & 0x7f) << 21) | ((buf[7] & 0x7f) << 14) | ((buf[8] & 0x7f) << 7) | (buf[9] & 0x7f);
      const need = size + 10 + 4096;
      if (need > buf.length && buf.length >= MP3_FIRST) buf = await download(file.name, `bytes=0-${Math.min(need, 4 * 1024 * 1024) - 1}`);
    }
    return buf;
  }

  async function readTags(file) {
    const ext = extOf(file.name);
    const buf = await tagBytesFor(file);
    const md = await parseBuffer(buf, { mimeType: MIME[ext] || 'audio/mpeg', size: file.size }, { duration: false, skipPostHeaders: true });
    const c = md.common || {}; const f = md.format || {};
    const out = {
      title: c.title || '', artist: c.artist || '', albumArtist: c.albumartist || c.albumArtist || '', album: c.album || '',
      year: c.year || 0, track: (c.track && c.track.no) || 0, disc: (c.disk && c.disk.no) || 1,
      genre: (c.genre || []).join(', '), duration: f.duration || 0, bitrate: f.bitrate ? Math.round(f.bitrate / 1000) : 0,
      sampleRate: f.sampleRate || 0, bits: f.bitsPerSample || 0, codec: f.codec || '', container: f.container || '', lossless: !!f.lossless,
      cover: '', color: ''
    };
    if (!out.duration && f.bitrate && file.size) out.duration = (file.size * 8) / f.bitrate;
    const pic = c.picture && c.picture.length ? (selectCover(c.picture) || c.picture[0]) : null;
    if (pic && pic.data && pic.data.length) {
      const e = /png/i.test(pic.format) ? 'png' : /webp/i.test(pic.format) ? 'webp' : 'jpg';
      const key = bytesKey(pic.data);
      const cname = `b2e_${key}.${e}`;
      const known = cache.emb[key];
      if (known && hasCover(coverRef(cname))) { out.cover = coverRef(cname); out.color = known.color || ''; }
      else {
        // Varias canciones del mismo álbum se leen a la vez: comparten un único guardado
        let job = embJobs.get(key);
        if (!job) {
          job = (async () => {
            const ref = await saveCover(cname, pic.data);
            let color = '';
            try { color = (await getColor(pic.data)) || ''; } catch { color = ''; }
            if (ref) cache.emb[key] = { color };
            return { ref, color };
          })();
          embJobs.set(key, job);
          job.then(() => embJobs.delete(key), () => embJobs.delete(key));
        }
        const r = await job;
        out.cover = r.ref; out.color = r.color;
      }
    }
    return out;
  }

  // ---------- Caché ----------
  const cacheKey = () => { const c = cfg(); return [c.bucket, cleanPrefix(c.prefix), cleanPrefix(c.canvasPrefix)].join('|'); };
  async function loadCache() {
    const j = await kvGet(CACHE_KEY, null);
    if (j && j.version === CACHE_VERSION && j.key === cacheKey()) cache = j;
    else cache = { version: CACHE_VERSION, key: cacheKey(), tags: {}, covers: {}, emb: {}, tracks: [] };
    if (!cache.emb) cache.emb = {};
  }
  const saveCache = () => kvSet(CACHE_KEY, cache);
  const cached = () => (enabled() && cache.key === cacheKey() ? cache.tracks : []);

  function buildTracks(audios, folderInfo, globalVideos) {
    const tracks = [];
    for (const a of audios) {
      const f = a.file;
      const info = folderInfo.get(a.dir) || { videos: new Map(), lrc: new Map(), albumVideo: '', cover: null };
      const guess = fromName(f.name, a.rel);
      const t = (cache.tags[f.name] && cache.tags[f.name].tags) || {};
      const title = t.title || guess.title;
      const artist = t.artist || guess.artist;
      const album = t.album || guess.album;
      const b = norm(stem(baseName(f.name)));
      const lrc = info.lrc.get(b) || '';
      const canvas = info.videos.get(b) || globalVideos.get(norm(title)) || globalVideos.get(norm(`${artist} ${title}`)) || globalVideos.get(norm(`${artist} - ${title}`)) || '';
      const cc = info.cover ? cache.covers[info.cover.name] : null;
      const cover = t.cover || (cc && cc.path) || '';
      const color = t.cover ? t.color : (cc ? cc.color : '');
      tracks.push({
        id: 'b2_' + sha(f.name), path: 'b2:' + f.name, dir: 'b2dir:' + a.dir, remote: true,
        title, artist, albumArtist: t.albumArtist || '', album, year: t.year || 0,
        track: t.track || guess.track || 0, disc: t.disc || 1, genre: t.genre || '', duration: t.duration || 0,
        bitrate: t.bitrate || 0, sampleRate: t.sampleRate || 0, bits: t.bits || 0,
        codec: t.codec || extOf(f.name).slice(1), container: t.container || '', lossless: !!t.lossless,
        hasLyrics: !!lrc, lrc, cover, color,
        added: f.modified || 0, size: f.size || 0,
        canvas: canvas ? 'b2:' + canvas : '', canvasAlbum: info.albumVideo ? 'b2:' + info.albumVideo : ''
      });
    }
    return tracks;
  }

  // ---------- Sincronizar ----------
  async function sync({ onProgress, onPartial } = {}) {
    if (!enabled()) return { tracks: [], error: '' };
    if (cache.key !== cacheKey()) await loadCache();
    let crawled;
    try { crawled = await crawl(); }
    catch (e) { return { tracks: cache.tracks, error: friendly(e) }; }
    const { audios, folderInfo, globalVideos } = crawled;

    const coverFiles = new Map();
    for (const a of audios) { const ci = folderInfo.get(a.dir); if (ci && ci.cover) coverFiles.set(ci.cover.name, ci.cover); }
    await pool([...coverFiles.values()], 4, async (cf) => {
      const prev = cache.covers[cf.name];
      if (prev && prev.modified === cf.modified && hasCover(prev.path)) return;
      try {
        const e = extOf(cf.name) === '.png' ? 'png' : extOf(cf.name) === '.webp' ? 'webp' : 'jpg';
        const buf = await download(cf.name);
        const ref = await saveCover(`b2_${sha(cf.name)}.${e}`, buf);
        if (!ref) return;
        let color = '';
        try { color = (await getColor(buf)) || ''; } catch { /* sin color */ }
        cache.covers[cf.name] = { modified: cf.modified, path: ref, color };
      } catch { /* sin portada */ }
    });

    // Si hay canciones nuevas, se muestran ya (con los datos que dan sus carpetas) mientras se leen sus etiquetas
    const missing = audios.filter((a) => { const p = cache.tags[a.file.name]; return !(p && p.modified === a.file.modified && p.size === a.file.size); }).length;
    if (missing && onPartial) { try { onPartial(buildTracks(audios, folderInfo, globalVideos)); } catch { /* sin vista previa */ } }

    const total = audios.length; let done = 0; let sinceSave = 0;
    await pool(audios, 4, async (a) => {
      const f = a.file;
      const prev = cache.tags[f.name];
      if (!(prev && prev.modified === f.modified && prev.size === f.size)) {
        let tags = null;
        try { tags = await readTags(f); } catch { tags = null; }
        cache.tags[f.name] = { modified: f.modified, size: f.size, tags };
      }
      done++;
      if (onProgress) onProgress(done, total);
      // Guardado por tandas: si se cierra la app a medias, la próxima vez continúa donde iba
      if (missing && ++sinceSave >= 100) { sinceSave = 0; saveCache(); }
    });

    const tracks = buildTracks(audios, folderInfo, globalVideos);
    const alive = new Set(audios.map((a) => a.file.name));
    for (const k of Object.keys(cache.tags)) if (!alive.has(k)) delete cache.tags[k];
    cache.tracks = tracks;
    await saveCache();
    return { tracks, error: '' };
  }

  function friendly(e) {
    const m = String(e && e.message);
    if (/SignatureDoesNotMatch|InvalidAccessKeyId/i.test(m)) return 'Tigris rechazó el Access Key ID o el Secret. Revisa que estén bien copiados.';
    if (/RequestTimeTooSkewed/i.test(m)) return 'La hora del teléfono no está bien: activa la hora automática y vuelve a intentar.';
    if (/NoSuchBucket|S3 404/i.test(m)) return 'No existe el bucket «' + (cfg().bucket || '') + '» en Tigris (los nombres van en minúsculas).';
    if (/AccessDenied|S3 403/i.test(m)) return 'La clave no tiene permiso para leer ese bucket (necesita listar y leer objetos). ' + m;
    if (e instanceof NetError || /fetch failed|timeout|aborted|timed out|unable to resolve|failed to connect/i.test(m)) return 'Sin conexión con Tigris. Revisa tu internet.';
    return m;
  }

  async function test() {
    if (!enabled()) return { ok: false, message: 'Faltan el Access Key ID, el Secret o el nombre del bucket.' };
    try {
      const prefix = cleanPrefix(cfg().prefix);
      const q = { 'list-type': '2', 'max-keys': '1000' }; if (prefix) q.prefix = prefix;
      const xml = (await s3get('', q, 'text')).text || '';
      const n = [...xml.matchAll(/<Key>([\s\S]*?)<\/Key>/g)].filter((m) => AUDIO_EXT.has(extOf(xmlUnescape(m[1])))).length;
      return { ok: true, message: `Conexión correcta con el bucket «${cfg().bucket}» (${n}${/<IsTruncated>true/.test(xml) ? '+' : ''} canciones encontradas en la primera lectura).` };
    } catch (e) {
      return { ok: false, message: friendly(e) };
    }
  }
  const reset = () => { /* sin sesión que reiniciar */ };

  return { enabled, sync, cached, fetchText, test, access, reset, authorize, init: loadCache, signUrl: (name) => sign(name, null) };
}
