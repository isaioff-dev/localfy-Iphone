// Worker de Cloudflare: proxy con CORS SOLO para Deezer y LRCLIB (la PWA no puede llamarlos directo desde el navegador).
// 1) Cloudflare ▸ Workers ▸ Create ▸ pega este archivo ▸ Deploy.
// 2) (Opcional) Variable ALLOWED_ORIGIN = https://TU_USUARIO.github.io  para que solo tu PWA lo use.
// 3) Pon la URL del Worker en GitHub ▸ Settings ▸ Secrets and variables ▸ Actions ▸ Variables ▸ PROXY_URL.
// Rutas:  /deezer/<ruta>?<consulta>  →  https://api.deezer.com/<ruta>     /lrclib/<ruta>?<consulta>  →  https://lrclib.net/<ruta>
const TARGETS = { deezer: 'https://api.deezer.com', lrclib: 'https://lrclib.net' };
export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin') || '';
    const allow = env.ALLOWED_ORIGIN || '*';
    const cors = { 'Access-Control-Allow-Origin': allow === '*' ? '*' : allow, 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Allow-Headers': '*', 'Access-Control-Max-Age': '86400', Vary: 'Origin' };
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (req.method !== 'GET') return new Response('Método no permitido', { status: 405, headers: cors });
    if (allow !== '*' && origin && origin !== allow) return new Response('Origen no permitido', { status: 403, headers: cors });
    const u = new URL(req.url);
    const m = /^\/(deezer|lrclib)(\/.*)?$/.exec(u.pathname);
    if (!m) return new Response('LocalFy proxy OK (solo /deezer y /lrclib)', { headers: cors });
    try {
      const r = await fetch(TARGETS[m[1]] + (m[2] || '/') + u.search, { headers: { 'User-Agent': 'LocalFy-PWA', 'Lrclib-Client': 'LocalFy-PWA', Accept: 'application/json' }, cf: { cacheEverything: true, cacheTtl: m[1] === 'deezer' ? 3600 : 86400 } });
      const h = new Headers(r.headers); for (const k in cors) h.set(k, cors[k]);
      return new Response(r.body, { status: r.status, headers: h });
    } catch (e) { return new Response('Error: ' + e.message, { status: 502, headers: cors }); }
  }
};
