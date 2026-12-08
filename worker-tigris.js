// Worker de Cloudflare para el streaming de LocalFy con Tigris Data (reemplaza al de Backblaze).
// 1) Cloudflare ▸ Workers ▸ tu worker ▸ Edit code ▸ pega este archivo ▸ Deploy.
// 2) Settings ▸ Variables and Secrets:  S3_KEY_ID, S3_SECRET (secret), S3_BUCKET   (clave de SOLO LECTURA)
// 3) Pon la URL del worker en b2-config.json → "streamBase" (o en Ajustes de LocalFy).
// Acepta:  /file/<bucket>/<ruta>   y   /<ruta>   y la lista del bucket:  /?list-type=2&prefix=...  (la PWA de iPhone lo necesita)
const REGION = 'auto';
const EMPTY = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
const enc = new TextEncoder();
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const rfc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
async function hmac(key, data) {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, typeof data === 'string' ? enc.encode(data) : data));
}
async function signed(env, key, query) {
  const host = `${env.S3_BUCKET}.${env.S3_ENDPOINT || 't3.storage.dev'}`;
  const uri = '/' + key.split('/').map(rfc).join('/');
  const amz = new Date().toISOString().replace(/[:-]|\.\d{3}/g, '');
  const date = amz.slice(0, 8);
  const scope = `${date}/${REGION}/s3/aws4_request`;
  const qs = Object.keys(query || {}).sort().map((k) => `${rfc(k)}=${rfc(query[k])}`).join('&');
  const sh = 'host;x-amz-content-sha256;x-amz-date';
  const canon = ['GET', uri, qs, `host:${host}\nx-amz-content-sha256:${EMPTY}\nx-amz-date:${amz}\n`, sh, EMPTY].join('\n');
  const sts = `AWS4-HMAC-SHA256\n${amz}\n${scope}\n${hex(await crypto.subtle.digest('SHA-256', enc.encode(canon)))}`;
  const k = await hmac(await hmac(await hmac(await hmac(enc.encode('AWS4' + env.S3_SECRET), date), REGION), 's3'), 'aws4_request');
  return {
    url: `https://${host}${uri}${qs ? '?' + qs : ''}`,
    headers: { 'x-amz-date': amz, 'x-amz-content-sha256': EMPTY, Authorization: `AWS4-HMAC-SHA256 Credential=${env.S3_KEY_ID}/${scope}, SignedHeaders=${sh}, Signature=${hex(await hmac(k, sts))}` }
  };
}
// Safari es estricto con el audio: necesita un Content-Type real y respuestas 206 con Accept-Ranges; si Tigris devuelve "octet-stream" se corrige por extensión
const TYPES = { mp3: 'audio/mpeg', m4a: 'audio/mp4', m4b: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', lrc: 'text/plain; charset=utf-8' };
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Range', 'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges' };
export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('Método no permitido', { status: 405, headers: cors });
    const u = new URL(req.url);
    let key = decodeURIComponent(u.pathname.replace(/^\/+/, ''));
    const pre = 'file/' + env.S3_BUCKET + '/';
    if (key.startsWith(pre)) key = key.slice(pre.length);
    let query = null;
    if (!key) {
      if (!u.searchParams.has('list-type')) return new Response('LocalFy streaming OK', { headers: cors });
      query = {};   // lista del bucket (solo estos parámetros)
      for (const k3 of ['list-type', 'prefix', 'continuation-token', 'max-keys', 'delimiter', 'start-after']) if (u.searchParams.has(k3)) query[k3] = u.searchParams.get(k3);
    }
    try {
      const s = await signed(env, key, query);
      const headers = { ...s.headers };
      const range = req.headers.get('Range'); if (range) headers.Range = range;
      const r = await fetch(s.url, query ? { method: req.method, headers } : { method: req.method, headers, cf: { cacheEverything: true, cacheTtl: 86400 } });
      const h = new Headers(r.headers); for (const k2 in cors) h.set(k2, cors[k2]);
      h.set('Cache-Control', query ? 'no-store' : 'public, max-age=86400');
      if (!query) {
        h.set('Accept-Ranges', 'bytes');
        h.delete('Content-Encoding');   // nunca recomprimir audio: cambiaría los tamaños y rompería los rangos
        const ext = (key.split('.').pop() || '').toLowerCase(), ct = h.get('Content-Type') || '';
        if (TYPES[ext] && (!ct || /octet-stream|binary/i.test(ct))) h.set('Content-Type', TYPES[ext]);
      }
      return new Response(r.body, { status: r.status, headers: h });
    } catch (e) { return new Response('Error: ' + e.message, { status: 502, headers: cors }); }
  }
};
