// FASE 9 · Música y canvas propios del teléfono.
// Los archivos que eliges se COPIAN a la carpeta privada de la app y se quedan ahí: nunca se suben a Tigris ni a Firebase.
//   canciones → localsongs/<clave>.<ext>      (referencia en la biblioteca: «lfloc:song/<clave>.<ext>»)
//   canvas    → localcanvas/<clave>.<ext>     (referencia:                   «lfloc:canvas/<clave>.<ext>»)
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { parseBlob, selectCover } from 'music-metadata';
import { kvGet, kvSet } from './store.js';
import { saveCover, coverRef } from './covers.js';
import { getColor } from './color.js';
import { sha1hex, bytesToB64, extOf, stem } from './util.js';

const SONG_DIR = 'localsongs';
const CANVAS_DIR = 'localcanvas';
const KEY = 'localTracks';
const CHUNK = 3 * 512 * 1024;   // 1,5 MB por tanda (múltiplo de 3: el base64 de cada tanda es completo)
const AUDIO_ACCEPT = 'audio/*,.mp3,.flac,.m4a,.m4b,.aac,.wav,.ogg,.oga,.opus,.wma,.aiff,.aif,.ape,.wv,.mka';
const VIDEO_ACCEPT = 'video/*,.mp4,.webm,.m4v,.mov,.ogv,.mkv';

// Elegir archivos del teléfono (selector del sistema)
function pickFiles(accept, multiple) {
  return new Promise((resolve) => {
    const i = document.createElement('input');
    i.type = 'file'; i.accept = accept; i.multiple = !!multiple; i.style.display = 'none';
    i.onchange = () => { const l = Array.from(i.files || []); i.remove(); resolve(l); };
    i.oncancel = () => { i.remove(); resolve([]); };
    document.body.appendChild(i); i.click();
  });
}

// Copia un archivo a la carpeta privada por tandas (no se carga entero en memoria)
async function copyTo(file, path) {
  try { await Filesystem.deleteFile({ path, directory: Directory.Data }); } catch { /* no existía */ }
  let off = 0, first = true;
  try {
    while (first || off < file.size) {
      const data = bytesToB64(new Uint8Array(await file.slice(off, off + CHUNK).arrayBuffer()));
      if (first) await Filesystem.writeFile({ path, directory: Directory.Data, data, recursive: true });
      else await Filesystem.appendFile({ path, directory: Directory.Data, data });
      first = false; off += CHUNK;
    }
  } catch (e) {
    try { await Filesystem.deleteFile({ path, directory: Directory.Data }); } catch { /* sin restos */ }
    throw e;
  }
}
async function sizeOf(path) {
  try { return Number((await Filesystem.stat({ path, directory: Directory.Data })).size) || 0; } catch { return -1; }
}

// Título / artista / pista a partir del nombre del archivo («03 - Artista - Canción.mp3»)
function guess(fileName) {
  let n = stem(fileName).trim(), track = 0;
  const tn = n.match(/^(\d{1,3})\s*[-._)\s]\s*(.+)$/);
  if (tn) { track = parseInt(tn[1], 10); n = tn[2].trim(); }
  let artist = '', title = n;
  const parts = n.split(/\s+-\s+/);
  if (parts.length >= 2) { artist = parts[0]; title = parts.slice(1).join(' - '); }
  return { title: title || n, artist, track };
}

export function createLocals() {
  let tracks = [];
  let songBase = '', canvasBase = '';

  async function dirBase(dir) {
    try { await Filesystem.mkdir({ path: dir, directory: Directory.Data, recursive: true }); } catch { /* ya existe */ }
    try { return (await Filesystem.getUri({ path: dir, directory: Directory.Data })).uri.replace(/\/+$/, '') + '/'; } catch { return ''; }
  }
  const save = () => kvSet(KEY, tracks);

  async function init() {
    tracks = (await kvGet(KEY, [])) || [];
    if (!Array.isArray(tracks)) tracks = [];
    songBase = await dirBase(SONG_DIR);
    canvasBase = await dirBase(CANVAS_DIR);
    // Si el sistema borró algún archivo, esa canción deja de aparecer (solo si se pudo leer la carpeta)
    try {
      const r = await Filesystem.readdir({ path: SONG_DIR, directory: Directory.Data });
      const present = new Set((r.files || []).map((f) => (typeof f === 'string' ? f : f.name)));
      const alive = tracks.filter((t) => present.has(String(t.path).replace(/^lfloc:song\//, '')));
      if (alive.length !== tracks.length) { tracks = alive; await save(); }
    } catch { /* se deja como está */ }
  }

  // «song/xxx.mp3» o «canvas/xxx.mp4» → enlace que entiende el WebView
  function url(rel) {
    const s = String(rel || '');
    if (s.startsWith('song/') && songBase) return Capacitor.convertFileSrc(songBase + s.slice(5));
    if (s.startsWith('canvas/') && canvasBase) return Capacitor.convertFileSrc(canvasBase + s.slice(7));
    return '';
  }

  async function readTags(file) {
    const md = await parseBlob(file, { duration: true, skipPostHeaders: true });
    const c = md.common || {}, f = md.format || {};
    const out = {
      title: c.title || '', artist: c.artist || '', albumArtist: c.albumartist || c.albumArtist || '', album: c.album || '',
      year: c.year || 0, track: (c.track && c.track.no) || 0, disc: (c.disk && c.disk.no) || 1,
      genre: (c.genre || []).join(', '), duration: f.duration || 0, bitrate: f.bitrate ? Math.round(f.bitrate / 1000) : 0,
      sampleRate: f.sampleRate || 0, bits: f.bitsPerSample || 0, codec: f.codec || '', container: f.container || '', lossless: !!f.lossless,
      pic: null
    };
    const pic = c.picture && c.picture.length ? (selectCover(c.picture) || c.picture[0]) : null;
    if (pic && pic.data && pic.data.length) out.pic = pic;
    return out;
  }

  // Elige y copia canciones. onProgress(hechas, total). Devuelve { added, skipped, failed }
  async function addSongs(onProgress) {
    const files = await pickFiles(AUDIO_ACCEPT, true);
    const res = { added: 0, skipped: 0, failed: 0 };
    let n = 0;
    for (const file of files) {
      n++;
      if (onProgress) onProgress(n, files.length);
      try {
        if (!file.size) { res.failed++; continue; }
        const key = sha1hex(`${file.name}|${file.size}|${file.lastModified || 0}`).slice(0, 16);
        const id = 'loc_' + key;
        if (tracks.some((t) => t.id === id)) { res.skipped++; continue; }
        const ext = extOf(file.name) || '.mp3';
        const fname = key + ext;
        await copyTo(file, `${SONG_DIR}/${fname}`);
        let t = null;
        try { t = await readTags(file); } catch { t = null; }
        t = t || { title: '', artist: '', albumArtist: '', album: '', year: 0, track: 0, disc: 1, genre: '', duration: 0, bitrate: 0, sampleRate: 0, bits: 0, codec: '', container: '', lossless: false, pic: null };
        const g = guess(file.name);
        let cover = '', color = '';
        if (t.pic) {
          const e = /png/i.test(t.pic.format) ? 'png' : /webp/i.test(t.pic.format) ? 'webp' : 'jpg';
          cover = await saveCover(`loc_${key}.${e}`, t.pic.data);
          if (cover) { try { color = (await getColor(t.pic.data)) || ''; } catch { color = ''; } }
        }
        tracks.push({
          id, path: 'lfloc:song/' + fname, dir: 'locdir:', remote: false, local: true,
          title: t.title || g.title, artist: t.artist || g.artist || 'Artista desconocido', albumArtist: t.albumArtist, album: t.album || 'Álbum desconocido',
          year: t.year, track: t.track || g.track || 0, disc: t.disc || 1, genre: t.genre, duration: t.duration,
          bitrate: t.bitrate, sampleRate: t.sampleRate, bits: t.bits, codec: t.codec || ext.slice(1), container: t.container, lossless: t.lossless,
          hasLyrics: false, lrc: '', cover, color, added: Date.now(), size: file.size, canvas: '', canvasAlbum: ''
        });
        res.added++;
        if (res.added % 5 === 0) await save();
      } catch { res.failed++; }
    }
    if (res.added) await save();
    return res;
  }

  async function removeSong(id) {
    const i = tracks.findIndex((t) => t.id === id);
    if (i < 0) return false;
    const t = tracks[i];
    try { await Filesystem.deleteFile({ path: `${SONG_DIR}/${String(t.path).replace(/^lfloc:song\//, '')}`, directory: Directory.Data }); } catch { /* ya no estaba */ }
    tracks.splice(i, 1);
    await save();
    return true;
  }

  // Elige un video del teléfono y lo copia: devuelve «lfloc:canvas/…» o null si no eligió nada
  async function addCanvas() {
    const [file] = await pickFiles(VIDEO_ACCEPT, false);
    if (!file || !file.size) return null;
    const key = sha1hex(`${file.name}|${file.size}|${file.lastModified || 0}`).slice(0, 16);
    const name = key + (extOf(file.name) || '.mp4');
    const path = `${CANVAS_DIR}/${name}`;
    if ((await sizeOf(path)) !== file.size) await copyTo(file, path);   // si ya estaba copiado no se vuelve a copiar
    return 'lfloc:canvas/' + name;
  }

  // Borra los videos que ya no usa ningún canvas (used = referencias «lfloc:canvas/…» en uso)
  async function canvasGc(used) {
    const keep = new Set((Array.isArray(used) ? used : []).map((r) => String(r).replace(/^lfloc:canvas\//, '')));
    try {
      const r = await Filesystem.readdir({ path: CANVAS_DIR, directory: Directory.Data });
      for (const f of r.files || []) {
        const name = typeof f === 'string' ? f : f.name;
        if (!keep.has(name)) { try { await Filesystem.deleteFile({ path: `${CANVAS_DIR}/${name}`, directory: Directory.Data }); } catch { /* ya no estaba */ } }
      }
    } catch { /* sin carpeta */ }
    return true;
  }

  return { init, tracks: () => tracks, url, addSongs, removeSong, addCanvas, canvasGc };
}
