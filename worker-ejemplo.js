// OPCIONAL · Worker de Cloudflare de referencia para el streaming de LocalFy.
// Si tu worker actual (cloudflare-b2.isaioffff.workers.dev) ya funciona, NO lo cambies: LocalFy prueba solo varias rutas.
// Acepta:  /file/<bucket>/<ruta>   y   /<ruta>      (con o sin ?Authorization=...)
// Variables (Settings ▸ Variables and Secrets): B2_KEY_ID, B2_APP_KEY, B2_BUCKET   (la clave solo necesita readFiles)
let auth = null;
async function authorize(env) {
  if (auth && Date.now() - auth.at < 20 * 3600e3) return auth;
  const r = await fetch('https://api.backblazeb2.com/b2api/v2/b2_authorize_account', { headers: { Authorization: 'Basic ' + btoa(env.B2_KEY_ID + ':' + env.B2_APP_KEY) } });
  if (!r.ok) throw new Error('B2 auth ' + r.status);
  const j = await r.json();
  auth = { token: j.authorizationToken, dl: j.downloadUrl, at: Date.now() };
  return auth;
}
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Range', 'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges' };
export default {
  async fetch(req, env, ctx) {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('Método no permitido', { status: 405, headers: cors });
    let key = decodeURIComponent(new URL(req.url).pathname.replace(/^\/+/, ''));
    const pre = 'file/' + env.B2_BUCKET + '/';
    if (key.startsWith(pre)) key = key.slice(pre.length);
    if (!key) return new Response('LocalFy streaming OK', { headers: cors });
    try {
      const a = await authorize(env);
      const headers = { Authorization: a.token };
      const range = req.headers.get('Range'); if (range) headers.Range = range;
      const url = `${a.dl}/file/${env.B2_BUCKET}/${key.split('/').map(encodeURIComponent).join('/')}`;
      const r = await fetch(url, { method: req.method, headers, cf: { cacheEverything: true, cacheTtl: 86400 } });
      const h = new Headers(r.headers); for (const k in cors) h.set(k, cors[k]);
      h.set('Cache-Control', 'public, max-age=86400');
      return new Response(r.body, { status: r.status, headers: h });
    } catch (e) { return new Response('Error: ' + e.message, { status: 502, headers: cors }); }
  }
};
