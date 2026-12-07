'use strict';
/* ============================================================
   LocalFy – Estadísticas semanales
   - Cada semana (de lunes a domingo) cuenta tus 5 canciones y tus 5 artistas más escuchados.
   - Se calcula en el teléfono con tu historial de escucha (S.log), así que funciona sin internet.
   - Con la cuenta de Amigos iniciada, cada semana se publica en la nube (weekStats/<usuario>/<lunes>):
     así la ves en cualquier aparato y tus amigos pueden verla en tu perfil.
   - Cada semana es una entrada aparte: al empezar la siguiente, la anterior NO se borra.
   Se carga después de wrapped.js y antes de profile.js; usa S, getTrack, norm, primaryArtist… solo al ejecutarse.
   ============================================================ */
(function () {
  const TOP = 5;
  const MIN3 = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const pad = (n) => String(n).padStart(2, '0');
  const acct = () => { try { const s = window.Social && window.Social.snap && window.Social.snap(); return (s && s.me) || ''; } catch { return ''; } };

  // ---------- Semanas (lunes 00:00 → domingo 23:59, hora local) ----------
  function startOf(t) {
    const d = new Date(t); d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return d.getTime();
  }
  const keyOf = (ms) => { const d = new Date(ms); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  function startFromKey(k) { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(k); return m ? new Date(+m[1], +m[2] - 1, +m[3]).getTime() : 0; }
  function addWeeks(ms, n) { const d = new Date(ms); d.setDate(d.getDate() + 7 * n); return d.getTime(); }
  const currentKey = () => keyOf(startOf(Date.now()));

  function label(key) {
    const cur = currentKey();
    if (key === cur) return 'Esta semana';
    if (key === keyOf(addWeeks(startFromKey(cur), -1))) return 'Semana pasada';
    const a = new Date(startFromKey(key)), b = new Date(addWeeks(startFromKey(key), 1) - 864e5);
    const fa = a.getDate() + (a.getMonth() === b.getMonth() ? '' : ' ' + MIN3[a.getMonth()]);
    return `${fa} – ${b.getDate()} ${MIN3[b.getMonth()]} ${b.getFullYear()}`;
  }

  // ---------- Cálculo ----------
  function infoOf(id) {
    const t = typeof getTrack === 'function' ? getTrack(id) : null;
    if (t) return { title: t.title || 'Sin título', artist: primaryArtist(t.artist), album: t.album || '', src: t.remote && /^b2:/.test(t.path || '') ? t.path : '' };
    const m = (S.logMeta || {})[id];
    if (m) return { title: m[0] || 'Sin título', artist: primaryArtist(m[1]), album: m[2] || '', src: /^b2:/.test(id) ? id : '' };
    return { title: 'Canción desconocida', artist: 'Artista desconocido', album: '', src: '' };
  }

  // Devuelve { key, tracks:[{id,title,artist,album,plays,src}], artists:[{name,min,plays}], min, plays } o null si no hay nada
  function compute(key) {
    const start = startFromKey(key); if (!start) return null;
    const end = addWeeks(start, 1);
    const E = (Array.isArray(S.log) ? S.log : []).filter((e) => Array.isArray(e) && e[0] >= start && e[0] < end);
    if (!E.length) return null;
    let secTotal = 0, playsTotal = 0;
    const byTrack = new Map(), byArtist = new Map();
    for (const [, id, sec, c] of E) {
      const s = Number(sec) || 0; secTotal += s; if (c) playsTotal++;
      const tr = byTrack.get(id) || { id, plays: 0, n: 0, sec: 0 }; tr.n++; tr.sec += s; if (c) tr.plays++; byTrack.set(id, tr);
      const inf = infoOf(id), ak = norm(inf.artist);
      const ar = byArtist.get(ak) || { name: inf.artist, sec: 0, plays: 0 }; ar.sec += s; if (c) ar.plays++; byArtist.set(ak, ar);
    }
    const tracks = [...byTrack.values()].filter((t) => t.plays > 0)
      .sort((a, b) => (b.plays - a.plays) || (b.sec - a.sec)).slice(0, TOP)
      .map((t) => Object.assign({ id: t.id, plays: t.plays }, infoOf(t.id)));
    const artists = [...byArtist.values()].filter((a) => a.sec >= 5)
      .sort((a, b) => (b.sec - a.sec) || (b.plays - a.plays)).slice(0, TOP)
      .map((a) => ({ name: a.name, min: Math.max(1, Math.round(a.sec / 60)), plays: a.plays }));
    return { key, tracks, artists, min: Math.round(secTotal / 60), plays: playsTotal };
  }

  // Todas las semanas desde la primera con historial hasta la actual (de la más vieja a la más nueva)
  function localKeys() {
    const log = Array.isArray(S.log) ? S.log : [];
    let first = Infinity;
    for (const e of log) if (Array.isArray(e) && e[0] < first) first = e[0];
    const cur = startOf(Date.now());
    const out = [];
    if (Number.isFinite(first)) for (let t = startOf(first); t <= cur; t = addWeeks(t, 1)) out.push(keyOf(t));
    if (!out.length || out[out.length - 1] !== keyOf(cur)) out.push(keyOf(cur));
    return out;
  }

  // ---------- Publicación en la cuenta ----------
  const toCloud = (w) => ({
    u: Date.now(), m: w.min, p: w.plays,
    t: w.tracks.map((t) => [t.title, t.artist, t.album, t.plays, t.src || '']),
    a: w.artists.map((a) => [a.name, a.min, a.plays])
  });
  const P = { me: '', fp: {}, first: true, busy: false, last: 0, logFp: '' };
  const wfp = (w) => w.min + ':' + w.plays + ':' + w.tracks.map((t) => t.title + t.plays).join('|') + ':' + w.artists.map((a) => a.name + a.min).join('|');

  async function tick(force) {
    const me = acct();
    if (!me || typeof api === 'undefined' || !api.socialWeekStatsPublish) return;
    // Solo cuando el historial ya es el de ESTA cuenta (Wrapped lo baja y lo fusiona al entrar): así nunca se publican datos de otra cuenta
    if (S.wrappedOwner !== me) return;
    if (P.busy) return;
    if (P.me !== me) { P.me = me; P.fp = {}; P.first = true; P.logFp = ''; }
    // Sin cambios en el historial: no se calcula nada
    const log = Array.isArray(S.log) ? S.log : [];
    const last = log.length ? log[log.length - 1] : null;
    const lf = log.length + ':' + (last ? last[0] + ':' + last[2] : '');
    if (!force && lf === P.logFp && !P.first) return;
    // Con la app en segundo plano se publica menos seguido
    if (!force && document.hidden && Date.now() - P.last < 5 * 60e3) return;
    P.busy = true;
    try {
      const keys = localKeys();
      const take = P.first ? keys.slice(-12) : keys.slice(-2);     // la primera vez sube las últimas 12 semanas; luego solo la actual y la anterior
      const body = {}; const fps = {};
      for (const k of take) {
        const w = compute(k); if (!w || (!w.tracks.length && !w.artists.length)) continue;
        const f = wfp(w); fps[k] = f;
        if (P.fp[k] !== f) body[k] = toCloud(w);
      }
      if (Object.keys(body).length) { const r = await api.socialWeekStatsPublish(body); if (!r || !r.ok) throw new Error((r && r.error) || 'no se pudo publicar'); }
      Object.assign(P.fp, fps);
      P.first = false; P.logFp = lf; P.last = Date.now();
    } catch { /* sin internet: se reintenta en la próxima vuelta */ }
    P.busy = false;
  }

  function init() {
    setInterval(() => tick(false), 60e3);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(false); });
    setTimeout(() => tick(false), 8000);
  }
  const accountChanged = () => { P.me = ''; setTimeout(() => tick(true), 1500); };

  window.WeekStats = { init, tick, compute, localKeys, label, currentKey, startFromKey, keyOf, addWeeks, accountChanged };
})();
