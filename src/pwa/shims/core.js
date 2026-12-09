// PWA: sustituto de @capacitor/core. CapacitorHttp → fetch; Deezer y LRCLIB pasan por el Worker proxy (CORS).
import { urlFor } from './filesystem.js';
import { viaStream } from './net.js';
const b64 = (buf) => { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
const proxyBase = () => { let l = ''; try { l = localStorage.getItem('lf_proxy') || ''; } catch { /* sin almacenamiento */ } return String((window.LF_PWA && window.LF_PWA.proxy) || l || '').replace(/\/+$/, ''); };
function rewrite(url) {
  const m = /^https:\/\/(api\.deezer\.com|lrclib\.net)(\/.*)?$/i.exec(String(url));
  if (!m) return url;
  const p = proxyBase();
  if (!p) {
    if (m[1].toLowerCase() === 'lrclib.net') return String(url);   // sin Worker: LRCLIB se intenta directo (admite CORS); Deezer sí necesita el Worker
    throw new Error('Falta la URL del Worker proxy (Deezer)');
  }
  return p + (m[1].toLowerCase() === 'lrclib.net' ? '/lrclib' : '/deezer') + (m[2] || '/');
}
const FORBIDDEN = /^(user-agent|host|content-length|connection|origin|referer|cookie|accept-encoding)$/i;
export const CapacitorHttp = {
  async request(o) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), o.readTimeout || o.connectTimeout || 15000);
    try {
      const via = viaStream(o.url, o.headers);
      const headers = {};
      for (const k in (via.headers || {})) if (!FORBIDDEN.test(k)) headers[k] = via.headers[k];
      const method = String(o.method || 'GET').toUpperCase();
      const init = { method, headers, signal: ctl.signal, cache: 'no-store' };
      if (o.data !== undefined && method !== 'GET' && method !== 'HEAD') init.body = typeof o.data === 'string' ? o.data : JSON.stringify(o.data);
      const target = rewrite(via.url);
      if (target === via.url && /^https:\/\/lrclib\.net\//i.test(target)) delete headers['Lrclib-Client'];   // directo: sin cabeceras raras para no exigir permiso previo (CORS)
      const r = await fetch(target, init);
      const buf = await r.arrayBuffer();
      const h = {}; r.headers.forEach((v, k) => { h[k] = v; });
      return { status: r.status, headers: h, url: r.url, data: b64(buf) };
    } catch (e) {
      throw new Error(e && e.name === 'AbortError' ? 'tiempo agotado' : String((e && e.message) || e || 'sin conexión'));
    } finally { clearTimeout(t); }
  }
};
export const Capacitor = { isNativePlatform: () => false, getPlatform: () => 'web', convertFileSrc: (u) => urlFor(u) };
export const registerPlugin = () => new Proxy({}, { get: () => () => Promise.resolve({}) });
