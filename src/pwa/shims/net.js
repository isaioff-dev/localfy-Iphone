// PWA: las peticiones firmadas a Tigris (lista de canciones, etiquetas, portadas, letras, descargas) no pueden ir directas desde el
// navegador (el bucket no tiene CORS). Se mandan al Worker de Cloudflare (streamBase), que las firma con sus propias claves.
const HOST = /^https:\/\/[^/]+\.(?:t3\.storage\.dev|fly\.storage\.tigris\.dev)(\/.*)?$/i;
export function streamBase() {
  let l = ''; try { l = localStorage.getItem('lf_stream') || ''; } catch { /* sin almacenamiento */ }
  return String((window.LF_PWA && window.LF_PWA.stream) || l || '').replace(/\/+$/, '');
}
export function viaStream(url, headers) {
  const m = HOST.exec(String(url)); const base = streamBase();
  if (!m || !base) return { url, headers };
  const h = {};
  for (const k in (headers || {})) if (!/^(x-amz-|authorization$)/i.test(k)) h[k] = headers[k];   // la firma la pone el Worker
  return { url: base + (m[1] || '/'), headers: h };
}
