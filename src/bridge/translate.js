// Traducción de letras al español. Gratis y sin clave (servicio público de Google Translate).
// Se traduce por tandas de líneas y el resultado se guarda en el teléfono, así cada letra se traduce una sola vez.
import { http } from './http.js';
import { kvGet, kvSet } from './store.js';
import { sha1hex, debounce, pool } from './util.js';

const KEY = 'translate';
const MAX_ITEMS = 300;
const CHUNK = 600;        // caracteres por petición (va en la URL)
const BASE = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=es&dt=t&q=';

export function createTranslate() {
  let cache = { v: 1, items: {} };
  async function init() {
    const j = await kvGet(KEY, null);
    cache = j && typeof j.items === 'object' ? j : { v: 1, items: {} };
  }
  const flush = debounce(() => {
    const keys = Object.keys(cache.items);
    if (keys.length > MAX_ITEMS) {
      keys.sort((a, b) => (cache.items[a].at || 0) - (cache.items[b].at || 0));
      for (const k of keys.slice(0, keys.length - MAX_ITEMS)) delete cache.items[k];
    }
    kvSet(KEY, cache);
  }, 1500);

  async function ask(text) {
    const res = await http({ url: BASE + encodeURIComponent(text), as: 'json', timeout: 12000 });
    if (!res.ok || !Array.isArray(res.json) || !Array.isArray(res.json[0])) throw new Error('Traductor ' + res.status);
    return { text: res.json[0].map((s) => (s && typeof s[0] === 'string' ? s[0] : '')).join(''), lang: String(res.json[2] || '') };
  }

  // Traduce una lista de líneas. Devuelve { same: true } si ya está en español, o { lines: [...] } con la misma cantidad de líneas.
  async function lyrics(lines) {
    const src = (Array.isArray(lines) ? lines : []).map((l) => String(l == null ? '' : l));
    if (!src.some((l) => l.trim())) return { same: true };
    const key = sha1hex(src.join('\n'));
    const hit = cache.items[key];
    if (hit) { hit.at = Date.now(); return hit.same ? { same: true } : { lines: hit.lines }; }

    // Solo se envían las líneas con texto; las vacías se quedan vacías
    const idx = [];
    src.forEach((l, i) => { if (l.trim()) idx.push(i); });
    const chunks = [];
    let cur = [], len = 0;
    for (const i of idx) {
      if (cur.length && len + src[i].length > CHUNK) { chunks.push(cur); cur = []; len = 0; }
      cur.push(i); len += src[i].length + 1;
    }
    if (cur.length) chunks.push(cur);

    const out = src.map(() => '');
    let lang = '';
    await pool(chunks, 3, async (ids) => {
      const r = await ask(ids.map((i) => src[i].replace(/\s*\n\s*/g, ' ')).join('\n'));
      if (!lang) lang = r.lang;
      const parts = r.text.split('\n');
      if (parts.length === ids.length) { ids.forEach((i, k) => { out[i] = parts[k].trim(); }); return; }
      // El traductor juntó o partió líneas: se traduce una por una para no desalinear la letra
      await pool(ids, 4, async (i) => { out[i] = (await ask(src[i])).text.trim(); });
    });

    const same = lang.toLowerCase().startsWith('es') || idx.every((i) => out[i].toLowerCase() === src[i].trim().toLowerCase());
    cache.items[key] = same ? { at: Date.now(), same: true } : { at: Date.now(), lines: out };
    flush();
    return same ? { same: true } : { lines: out };
  }
  return { init, lyrics, flush: () => flush.flush() };
}
