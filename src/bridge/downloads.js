// Descargas para escuchar sin internet: los archivos se guardan en la carpeta privada de la app.
// Se piden con la misma firma S3 de b2.js (Filesystem.downloadFile las baja por el sistema, sin cargar el archivo en memoria).
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { kvGet, kvSet } from './store.js';
import { sha1hex, extOf } from './util.js';

const DIR = 'downloads';
const KEY = 'dlindex';

export function createDownloads({ sign }) {
  let idx = null;
  async function load() {
    if (idx) return idx;
    idx = (await kvGet(KEY, null)) || {};
    let present = null;
    try { const r = await Filesystem.readdir({ path: DIR, directory: Directory.Data }); present = new Set((r.files || []).map((f) => (typeof f === 'string' ? f : f.name))); } catch { present = new Set(); }
    let changed = false;
    for (const k of Object.keys(idx)) if (!present.has(idx[k].file.split('/').pop())) { delete idx[k]; changed = true; }
    if (changed) await kvSet(KEY, idx);
    return idx;
  }
  async function urlOf(file) {
    const u = await Filesystem.getUri({ path: file, directory: Directory.Data });
    return Capacitor.convertFileSrc(u.uri);
  }
  async function entry(ref) { const v = idx[ref]; return { url: await urlOf(v.file), size: v.size || 0 }; }

  async function list() {
    await load();
    const items = {}; let total = 0;
    for (const ref of Object.keys(idx)) { items[ref] = await entry(ref); total += idx[ref].size || 0; }
    return { items, total };
  }
  async function get(ref) {
    await load();
    if (idx[ref]) return entry(ref);
    const name = String(ref).replace(/^b2:/, '');
    const file = `${DIR}/${sha1hex(name).slice(0, 20)}${extOf(name) || '.mp3'}`;
    const s = await sign(name);
    try { await Filesystem.mkdir({ path: DIR, directory: Directory.Data, recursive: true }); } catch { /* ya existe */ }
    await Filesystem.downloadFile({ url: s.url, headers: s.headers, path: file, directory: Directory.Data, recursive: true });
    let size = 0;
    try { size = Number((await Filesystem.stat({ path: file, directory: Directory.Data })).size) || 0; } catch { /* sin tamaño */ }
    idx[ref] = { file, size };
    await kvSet(KEY, idx);
    return entry(ref);
  }
  async function remove(refs) {
    await load();
    for (const r of Array.isArray(refs) ? refs : []) {
      if (!idx[r]) continue;
      try { await Filesystem.deleteFile({ path: idx[r].file, directory: Directory.Data }); } catch { /* ya no estaba */ }
      delete idx[r];
    }
    await kvSet(KEY, idx);
    return true;
  }
  async function clear() { await load(); return remove(Object.keys(idx)); }
  return { list, get, remove, clear };
}
