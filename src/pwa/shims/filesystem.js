import { viaStream } from './net.js';
// PWA: sustituto de @capacitor/filesystem con IndexedDB (archivos = Blob). Solo se usa para portadas y descargas.
export const Directory = { Data: 'DATA', Cache: 'CACHE', Documents: 'DOCUMENTS', External: 'EXTERNAL' };
export const Encoding = { UTF8: 'utf8' };
const DB = 'localfy-fs', ST = 'files';
let dbp = null;
const open = () => dbp || (dbp = new Promise((res, rej) => { const q = indexedDB.open(DB, 1); q.onupgradeneeded = () => q.result.createObjectStore(ST); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }));
async function run(mode, fn) {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(ST, mode); let out;
    const r = fn(t.objectStore(ST));
    if (r) r.onsuccess = () => { out = r.result; };
    t.oncomplete = () => res(out); t.onerror = t.onabort = () => rej(t.error || new Error('idb'));
  });
}
const norm = (p) => String(p || '').replace(/^\/+|\/+$/g, '');
const MIME = { mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac', ogg: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const mimeOf = (p) => MIME[(/\.([a-z0-9]+)$/i.exec(p) || [])[1] && /\.([a-z0-9]+)$/i.exec(p)[1].toLowerCase()] || 'application/octet-stream';
const urls = new Map();
export const urlFor = (u) => { const s = String(u || ''); return s.startsWith('idb:') ? (urls.get(norm(s.slice(4))) || '') : s; };
const setUrl = (k, blob) => { const o = urls.get(k); if (o) URL.revokeObjectURL(o); urls.set(k, URL.createObjectURL(blob)); };
const getBlob = (k) => run('readonly', (s) => s.get(k));
const put = (k, blob) => run('readwrite', (s) => s.put(blob, k));
function toBlob(data, enc, type) {
  if (data instanceof Blob) return data.type ? data : new Blob([data], { type });
  if (enc) return new Blob([String(data)], { type: 'text/plain' });
  const bin = atob(String(data).replace(/^data:[^,]*,/, '')); const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return new Blob([u], { type });
}
export const Filesystem = {
  async mkdir() { return {}; },
  async getUri({ path }) { const k = norm(path); const b = await getBlob(k); if (b && !urls.has(k)) setUrl(k, b); return { uri: 'idb:' + k }; },
  async readdir({ path }) {
    const p = norm(path); const found = new Map(); const blobs = [];
    const db = await open();
    await new Promise((res, rej) => {
      const t = db.transaction(ST, 'readonly');
      const q = t.objectStore(ST).openCursor(IDBKeyRange.bound(p + '/', p + '/\uffff'));
      q.onsuccess = () => { const c = q.result; if (!c) return; const rel = String(c.key).slice(p.length + 1); if (!rel.includes('/')) { found.set(rel, c.value.size || 0); if (p === 'covers') blobs.push([String(c.key), c.value]); } c.continue(); };
      t.oncomplete = res; t.onerror = t.onabort = () => rej(t.error);
    });
    for (const [k, b] of blobs) if (!urls.has(k)) setUrl(k, b);
    return { files: [...found].map(([name, size]) => ({ name, type: 'file', size })) };
  },
  async writeFile({ path, data, encoding }) {
    const k = norm(path); const b = toBlob(data, encoding, mimeOf(k));
    await put(k, b); if (k.startsWith('covers/')) setUrl(k, b); else if (urls.has(k)) { URL.revokeObjectURL(urls.get(k)); urls.delete(k); }
    return { uri: 'idb:' + k };
  },
  async appendFile({ path, data, encoding }) {
    const k = norm(path); const old = await getBlob(k);
    await put(k, new Blob([old || '', toBlob(data, encoding, mimeOf(k))], { type: mimeOf(k) })); return {};
  },
  async deleteFile({ path }) { const k = norm(path); await run('readwrite', (s) => s.delete(k)); if (urls.has(k)) { URL.revokeObjectURL(urls.get(k)); urls.delete(k); } return {}; },
  async stat({ path }) { const k = norm(path); const b = await getBlob(k); if (!b) throw new Error('no existe'); return { type: 'file', size: b.size, mtime: Date.now(), ctime: Date.now(), uri: 'idb:' + k }; },
  async downloadFile({ url, headers, path }) {
    const k = norm(path); const via = viaStream(url, headers); const r = await fetch(via.url, { headers: via.headers || {} });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const b = new Blob([await r.blob()], { type: mimeOf(k) });
    await put(k, b); if (urls.has(k)) { URL.revokeObjectURL(urls.get(k)); urls.delete(k); }
    return { path: k };
  }
};
