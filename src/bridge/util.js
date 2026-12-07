// Utilidades compartidas (reemplazan a las de Node: crypto, Buffer, path)
export const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const utf8 = (s) => new TextEncoder().encode(String(s));
export const fromUtf8 = (b) => new TextDecoder('utf-8').decode(b);

export function bytesToHex(b) { let s = ''; for (let i = 0; i < b.length; i++) s += b[i].toString(16).padStart(2, '0'); return s; }
export function randBytes(n) { const b = new Uint8Array(n); crypto.getRandomValues(b); return b; }
export const randHex = (n) => bytesToHex(randBytes(n));

export function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
export function bytesToB64(bytes) {
  let s = '';
  const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
  return btoa(s);
}

// Comparación en tiempo constante (texto)
export function tsEq(x, y) {
  const a = String(x), b = String(y);
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// SHA-1 síncrono (los identificadores de canción se calculan igual que en la versión de PC)
export function sha1hex(str) {
  const msg = utf8(str);
  const l = msg.length;
  const total = (((l + 8) >> 6) + 1) << 6;
  const buf = new Uint8Array(total);
  buf.set(msg); buf[l] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(total - 4, (l * 8) >>> 0, false);
  dv.setUint32(total - 8, Math.floor((l * 8) / 4294967296), false);
  let h0 = 0x67452301, h1 = 0xefcdab89, h2 = 0x98badcfe, h3 = 0x10325476, h4 = 0xc3d2e1f0;
  const w = new Uint32Array(80);
  const rol = (x, n) => (x << n) | (x >>> (32 - n));
  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4, false);
    for (let i = 16; i < 80; i++) w[i] = rol(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
    let a = h0, b = h1, c = h2, d = h3, e = h4;
    for (let i = 0; i < 80; i++) {
      let f, k;
      if (i < 20) { f = (b & c) | (~b & d); k = 0x5a827999; }
      else if (i < 40) { f = b ^ c ^ d; k = 0x6ed9eba1; }
      else if (i < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8f1bbcdc; }
      else { f = b ^ c ^ d; k = 0xca62c1d6; }
      const t = (rol(a, 5) + f + e + k + w[i]) >>> 0;
      e = d; d = c; d = d; c = rol(b, 30) >>> 0; b = a; a = t;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0; h4 = (h4 + e) >>> 0;
  }
  return [h0, h1, h2, h3, h4].map((x) => x.toString(16).padStart(8, '0')).join('');
}

// Rutas tipo «a/b/c.mp3»
export const extOf = (n) => { const m = String(n).match(/\.[^./\\]+$/); return m ? m[0].toLowerCase() : ''; };
export const baseName = (n) => n.slice(n.lastIndexOf('/') + 1);
export const stem = (n) => { const b = baseName(n); const e = extOf(b); return e ? b.slice(0, -e.length) : b; };
export const dirName = (n) => (n.includes('/') ? n.slice(0, n.lastIndexOf('/')) : '');

// Debounce simple para guardados
export function debounce(fn, ms) { let t = null; const d = (...a) => { clearTimeout(t); t = setTimeout(() => { t = null; fn(...a); }, ms); }; d.flush = (...a) => { if (t) { clearTimeout(t); t = null; fn(...a); } }; return d; }

// Reparte trabajo en N tareas simultáneas
export async function pool(items, size, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (i < items.length) { const idx = i++; await fn(items[idx], idx); }
  }));
}
