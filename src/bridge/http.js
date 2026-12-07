// Red nativa de Android (CapacitorHttp): no tiene las restricciones CORS del navegador,
// así que Tigris, Firebase, LRCLIB y Deezer funcionan igual que en la versión de PC.
import { CapacitorHttp } from '@capacitor/core';
import { b64ToBytes, fromUtf8 } from './util.js';

function safeBytes(b64) { try { return b64ToBytes(b64); } catch { return null; } }

export class NetError extends Error {}

// opts: { url, method, headers, body (texto), as: 'text' | 'json' | 'bytes', timeout }
export async function http(opts) {
  const { url, method = 'GET', headers = {}, body, as = 'text', timeout = 15000 } = opts;
  let r;
  try {
    r = await CapacitorHttp.request({
      url, method, headers,
      ...(body !== undefined ? { data: body } : {}),
      // Siempre 'arraybuffer': así Capacitor NO intenta interpretar el JSON por su cuenta. Con 'text', una respuesta que es
      // un número suelto (p. ej. una fecha de Firebase: 1796476531124) hacía fallar Java con «For input string: …».
      responseType: 'arraybuffer',
      connectTimeout: timeout, readTimeout: timeout
    });
  } catch (e) {
    const msg = String((e && e.message) || e || 'sin conexión');
    // Firebase contesta a veces con un número suelto (p. ej. la hora del servidor: 1796476531124) y marca la respuesta como JSON.
    // Capacitor (Java) intenta guardarlo en un entero pequeño y falla con «For input string: "1796476531124"», aunque la petición SÍ funcionó.
    // El número viene dentro del propio mensaje de error: se recupera de ahí y se devuelve como una respuesta normal.
    const num = /For input string: "?(-?\d+)"?/.exec(msg);
    if (num) {
      const text = num[1];
      const res = { status: 200, ok: true, headers: {}, text };
      if (as === 'bytes') res.bytes = new Uint8Array(0);
      if (as === 'json') res.json = Number(text);
      return res;
    }
    throw new NetError(msg);
  }
  const status = Number(r.status) || 0;
  const res = { status, ok: status >= 200 && status < 300, headers: r.headers || {} };
  const raw = typeof r.data === 'string' ? safeBytes(r.data) : null;
  if (as === 'bytes') res.bytes = raw || new Uint8Array(0);
  else {
    // Si por algún motivo Capacitor ya devolvió el JSON interpretado (objeto/número), se usa tal cual
    res.text = raw ? fromUtf8(raw) : (r.data == null ? '' : JSON.stringify(r.data));
    if (as === 'json') { try { res.json = res.text === '' ? null : JSON.parse(res.text); } catch { res.json = null; } }
  }
  return res;
}
export { fromUtf8 };
