'use strict';
/* ============================================================
   LocalFy – Wrapped
   - Registra tu historial de escucha (fecha, canción, segundos)
   - Calcula el recuento de cada periodo
   - Muestra las diapositivas (mismo diseño que localfy_2_0_wrapped)
   Fechas de aparición: 31 mar (Q1), 30 jun (Q2), 30 sep (Q3) y 31 dic (año completo)
   Este archivo se carga ANTES que app.js y usa sus variables
   (S, h, api, save, toast, getTrack…) solo cuando se ejecuta.
   ============================================================ */
(function () {
  const DAY = 864e5;
  const MIN_SEC = 5;               // una escucha se registra a partir de 5 s
  const SESSION_GAP = 30 * 60e3;   // pausa máxima dentro de una misma sesión
  const UNLOCK_DELAY_DAYS = 5;     // el Wrapped aparece 5 días después del cierre del periodo
  const AUTO_WINDOW = 60 * DAY;    // cuánto tiempo después sigue saliendo solo si no lo viste

  const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const MON3 = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  const nf = (n) => Number(n || 0).toLocaleString('es');
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const escDeep = (o) => {
    if (typeof o === 'string') return esc(o);
    if (Array.isArray(o)) return o.map(escDeep);
    if (o && typeof o === 'object') { const r = {}; for (const k of Object.keys(o)) r[k] = escDeep(o[k]); return r; }
    return o;
  };

  // ============================================================
  //  1. Registro de escucha
  // ============================================================
  let sess = null;       // sesión de la canción que suena
  let lastT = 0;
  let saveTimer = 0;

  function ensureState() {
    if (!Array.isArray(S.log)) S.log = [];
    if (!S.logMeta || typeof S.logMeta !== 'object') S.logMeta = {};
    if (!S.firstSeen || typeof S.firstSeen !== 'object') S.firstSeen = {};
    if (!S.wrapped || typeof S.wrapped !== 'object') S.wrapped = {};
    if (!S.wrappedSeen || typeof S.wrappedSeen !== 'object') S.wrappedSeen = {};
  }
  function persistNow() {
    clearTimeout(saveTimer); saveTimer = 0;
    api.saveState({ log: S.log, logMeta: S.logMeta, firstSeen: S.firstSeen, wrapped: S.wrapped, wrappedSeen: S.wrappedSeen, logStart: S.logStart, wrappedOwner: S.wrappedOwner || '' });
    cloudSoon();
  }
  function scheduleSave() { if (!saveTimer) saveTimer = setTimeout(persistNow, 10000); }


  // ============================================================
  //  1b. Cuenta y nube
  //  Wrapped solo funciona con una cuenta de Amigos. El historial de escucha se guarda en la nube (Firebase) por cuenta:
  //  wrapped/<usuario>/{log/<AAAA-MM>, meta, first, seen, start}. Al entrar con tu cuenta en otro aparato se baja y se fusiona.
  // ============================================================
  const acct = () => { try { const s = window.Social && window.Social.snap && window.Social.snap(); return (s && s.me) || ''; } catch { return ''; } };
  const C = { me: '', ok: false, busy: false, pushT: 0, fp: {}, at: 0, err: '' };
  const encK = (k) => String(k).replace(/[.$#\[\]\/%]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'));
  const decK = (k) => String(k).replace(/%([0-9A-F]{2})/g, (_m, x) => String.fromCharCode(parseInt(x, 16)));
  const monthOf = (t) => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
  const unw = (r) => { if (!r || !r.ok) throw new Error((r && r.error) || 'No se pudo completar la acción.'); return r.data; };
  const asList = (v) => (Array.isArray(v) ? v : (v && typeof v === 'object' ? Object.values(v) : []));
  const encMap = (m) => { const o = {}; for (const k of Object.keys(m || {})) o[encK(k)] = m[k]; return o; };
  const isLoc = (id) => /^loc_/.test(String(id));   // canciones del teléfono: cuentan en tu Wrapped, pero su historial se queda en este aparato
  const noLoc = (m) => { const o = {}; for (const k of Object.keys(m || {})) if (!isLoc(k)) o[k] = m[k]; return o; };
  const decMap = (m) => { const o = {}; if (m && typeof m === 'object') for (const k of Object.keys(m)) o[decK(k)] = m[k]; return o; };
  const fpMonth = (arr) => arr.length + ':' + arr.reduce((a, e) => a + (e[2] || 0) + (e[3] ? 1 : 0), 0);
  const fpMap = (m) => String(Object.keys(m || {}).length);

  async function cloudPull(me) {
    const cloud = unw(await api.socialWrappedGet()) || {};
    ensureState();
    // Si otra cuenta usó antes este aparato, sus datos no se mezclan con los de esta cuenta
    if (S.wrappedOwner && S.wrappedOwner !== me) { S.log = S.log.filter((e) => Array.isArray(e) && isLoc(e[1])); S.logMeta = {}; S.firstSeen = {}; S.wrapped = {}; S.wrappedSeen = {}; S.logStart = 0; }   // lo local es del aparato: se conserva
    S.wrappedOwner = me;
    C.fp = {};
    let changed = false;
    const have = new Map();
    for (const e of S.log) if (Array.isArray(e)) have.set(e[0] + '|' + e[1], e);
    const cl = cloud.log && typeof cloud.log === 'object' ? cloud.log : {};
    for (const mk of Object.keys(cl)) {
      const arr = asList(cl[mk]).map((e) => (Array.isArray(e) ? e : asList(e))).filter((e) => typeof e[0] === 'number' && typeof e[1] === 'string');
      C.fp['log/' + mk] = fpMonth(arr);
      for (const e of arr) {
        const key = e[0] + '|' + e[1], ex = have.get(key);
        if (!ex) { const n = [e[0], e[1], Number(e[2]) || 0, e[3] ? 1 : 0]; S.log.push(n); have.set(key, n); changed = true; }
        else {
          if ((Number(e[2]) || 0) > ex[2]) { ex[2] = Number(e[2]); changed = true; }
          if (e[3] && !ex[3]) { ex[3] = 1; changed = true; }
        }
      }
    }
    if (changed) S.log.sort((a, b) => a[0] - b[0]);
    const cm = decMap(cloud.meta); C.fp.meta = fpMap(cm);
    for (const k of Object.keys(cm)) if (!S.logMeta[k] && Array.isArray(cm[k])) { S.logMeta[k] = cm[k]; changed = true; }
    const cf = decMap(cloud.first); C.fp.first = fpMap(cf);
    for (const k of Object.keys(cf)) if (typeof cf[k] === 'number' && (S.firstSeen[k] === undefined || cf[k] < S.firstSeen[k])) { S.firstSeen[k] = cf[k]; changed = true; }
    const cs = decMap(cloud.seen); C.fp.seen = fpMap(cs);
    for (const k of Object.keys(cs)) if (typeof cs[k] === 'number' && !(S.wrappedSeen[k] >= cs[k])) { S.wrappedSeen[k] = cs[k]; changed = true; }
    const cst = Number(cloud.start) || 0; C.fp.start = String(cst);
    if (cst && (!S.logStart || cst < S.logStart)) { S.logStart = cst; changed = true; }
    if (!S.logStart) S.logStart = Date.now();
    C.ok = true;
    persistNow();
    return changed;
  }

  async function cloudPush() {
    ensureState();
    const months = {};
    for (const e of S.log) if (Array.isArray(e) && !isLoc(e[1])) (months[monthOf(e[0])] = months[monthOf(e[0])] || []).push(e);
    const jobs = [];
    for (const mk of Object.keys(months)) { const fp = fpMonth(months[mk]); if (C.fp['log/' + mk] !== fp) jobs.push(['log/' + mk, months[mk], fp]); }
    const maps = { meta: noLoc(S.logMeta), first: noLoc(S.firstSeen), seen: S.wrappedSeen };
    for (const k of Object.keys(maps)) {
      const n = Object.keys(maps[k] || {}).length;
      if (n && C.fp[k] !== String(n)) jobs.push([k, encMap(maps[k]), String(n)]);
    }
    if (S.logStart && C.fp.start !== String(S.logStart)) jobs.push(['start', S.logStart, String(S.logStart)]);
    for (const [name, data, fp] of jobs) {
      unw(await api.socialWrappedPut(name, data));
      C.fp[name] = fp;
    }
  }

  function repaintIfOpen() {
    try { if (typeof route !== 'undefined' && route.name === 'wrapped' && typeof rerender === 'function') rerender(true); } catch { /* sin pantalla */ }
  }
  function cloudTick() {
    const me = acct();
    if (!me) { C.ok = false; C.me = ''; return; }
    if (C.busy) return;
    if (C.me !== me) { C.me = me; C.ok = false; }
    C.busy = true;
    (async () => {
      let pulled = false;
      try {
        if (!C.ok) { await cloudPull(me); pulled = true; }
        await cloudPush();
        C.at = Date.now(); C.err = '';
      } catch (e) { C.err = String((e && e.message) || e || 'sin conexión'); }
      C.busy = false;
      if (pulled && C.ok) { refreshBadge(); repaintIfOpen(); }
    })();
  }
  function cloudSoon() {
    if (C.pushT || !acct()) return;
    C.pushT = setTimeout(() => { C.pushT = 0; cloudTick(); }, 45000);
  }
  // Lo llama Amigos cuando alguien entra o sale de su cuenta
  function accountChanged() {
    const me = acct();
    if (me !== C.me) { C.me = me; C.ok = false; }
    refreshBadge(); repaintIfOpen();
    if (me) cloudTick();
  }

  // Se llama una sola vez al arrancar, con el estado ya cargado
  function migrate(stateLoaded) {
    ensureState();
    let dirty = false;
    if (!S.logStart) {
      S.logStart = Date.now(); dirty = true;
      // Las canciones que ya tenían reproducciones antes de esta versión cuentan como "clásicos"
      for (const id of Object.keys(S.plays || {})) if (S.firstSeen[id] === undefined) S.firstSeen[id] = 0;
    }
    if (dirty) persistNow();
  }

  function endSess() { sess = null; }
  function onLoad() { endSess(); lastT = 0; }
  function onLoop() { endSess(); lastT = 0; }

  function onTime() {
    if (audio.paused) return;
    const id = currentId(); if (!id) return;
    const ct = audio.currentTime || 0;
    if (!sess || sess.id !== id) { sess = { id, t: Date.now(), sec: 0, entry: null, c: 0 }; lastT = ct; return; }
    const d = ct - lastT; lastT = ct;
    if (d > 0 && d < 2) sess.sec += d;
    if (!sess.entry && sess.sec >= MIN_SEC) {
      ensureState();
      sess.entry = [sess.t, id, Math.round(sess.sec), 0];
      S.log.push(sess.entry);
      if (S.firstSeen[id] === undefined) S.firstSeen[id] = sess.t;
      const t = getTrack(id);
      if (t) S.logMeta[id] = [t.title || '', t.artist || '', t.album || '', t.genre || '', t.color || ''];
    }
    if (sess.entry) {
      if (!sess.c && sess.sec >= Math.min(30, (audio.duration && isFinite(audio.duration) ? audio.duration : 60) / 2)) { sess.c = 1; sess.entry[3] = 1; }
      sess.entry[2] = Math.round(sess.sec);
      scheduleSave();
      refreshBadgeSoon();
    }
  }

  // ============================================================
  //  2. Periodos y calendario
  // ============================================================
  function periodsOfYear(y) {
    const mk = (key, kind, q, m0, m1) => {
      const lastDay = new Date(y, m1 + 1, 0);
      return {
        key, kind, q, year: y,
        start: new Date(y, m0, 1).getTime(),
        unlock: new Date(y, m1, lastDay.getDate() + UNLOCK_DELAY_DAYS).getTime(), // 00:00, 5 días después del cierre del periodo
        end: new Date(y, m1, lastDay.getDate(), 23, 59, 59, 999).getTime(),
        lastDay: lastDay.getDate(), lastMonth: m1, firstMonth: m0
      };
    };
    return [mk(`${y}-Q1`, 'Q', 1, 0, 2), mk(`${y}-Q2`, 'Q', 2, 3, 5), mk(`${y}-Q3`, 'Q', 3, 6, 8), mk(`${y}-Y`, 'Y', 0, 0, 11)];
  }
  function allPeriods(now) {
    const y = new Date(now).getFullYear();
    const first = S.logStart ? new Date(S.logStart).getFullYear() : y;
    const out = [];
    for (let yy = Math.min(first, y); yy <= y + 1; yy++) out.push(...periodsOfYear(yy));
    return out.sort((a, b) => a.unlock - b.unlock || (a.kind === 'Y' ? 1 : -1));
  }
  const periodLabel = (p) => (p.kind === 'Y' ? `ANUAL ${p.year}` : `TRIMESTRE Q${p.q} · ${p.year}`);
  const periodName = (p) => (p.kind === 'Y' ? `Resumen anual ${p.year}` : `Trimestre Q${p.q} · ${p.year}`);
  const periodRange = (p) => (p.kind === 'Y' ? `Enero – diciembre ${p.year}` : `${cap(MONTHS[p.firstMonth])} – ${MONTHS[p.lastMonth]} ${p.year}`);
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const unlockText = (p) => { const d = new Date(p.unlock); return `${d.getDate()} de ${MONTHS[d.getMonth()]} de ${d.getFullYear()}`; };
  const isUnlocked = (p, now) => now >= p.unlock;

  // ============================================================
  //  3. Cálculo de estadísticas del periodo
  // ============================================================
  function infoOf(id) {
    const t = getTrack(id);
    if (t) return { title: t.title || 'Sin título', artist: primaryArtist(t.artist), album: t.album || '', genre: t.genre || '', color: t.color || '' };
    const m = (S.logMeta || {})[id];
    if (m) return { title: m[0] || 'Sin título', artist: primaryArtist(m[1]), album: m[2] || '', genre: m[3] || '', color: m[4] || '' };
    return { title: 'Canción desconocida', artist: 'Artista desconocido', album: '', genre: '', color: '' };
  }
  const genreOf = (g) => {
    const first = String(g || '').split(/[;,/]/)[0].trim();
    return first || 'Sin género';
  };
  const dayKey = (t) => { const d = new Date(t); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY; };
  const fmtDay = (t) => { const d = new Date(t); return `${d.getDate()} ${MON3[d.getMonth()]}`; };
  const GENRE_COLORS = ['#e879f9', '#818cf8', '#1ED760', '#38bdf8'];

  function compute(p) {
    ensureState();
    const E = S.log.filter((e) => e[0] >= p.start && e[0] <= p.end);
    if (!E.length) return null;
    E.sort((a, b) => a[0] - b[0]);
    let secTotal = 0, playsTotal = 0;
    const byTrack = new Map(), byArtist = new Map(), byGenre = new Map(), days = new Map();
    const hours = new Array(24).fill(0);
    let weekendSec = 0;
    let sessions = 0, prevEnd = -Infinity;
    let newSec = 0, classicSec = 0;
    const curY = p.year, byAlbum = new Map(); let yrSec = 0, yrSum = 0;
    const newTracks = new Map(), classicTracks = new Map();

    for (const [t, id, sec, c] of E) {
      secTotal += sec; if (c) playsTotal++;
      const inf = infoOf(id);
      { const tt = getTrack(id), yy = tt && Number(tt.year); if (yy > 1900 && yy <= curY) { yrSec += sec; yrSum += yy * sec; } }
      { const abk = norm(inf.album || '') || ('~' + id); const ab = byAlbum.get(abk) || { name: inf.album || '', artist: inf.artist, sec: 0, tracks: new Map() }; ab.sec += sec; ab.tracks.set(id, (ab.tracks.get(id) || 0) + sec); byAlbum.set(abk, ab); }
      const tr = byTrack.get(id) || { id, sec: 0, plays: 0, n: 0 }; tr.sec += sec; tr.n++; if (c) tr.plays++; byTrack.set(id, tr);
      const ak = norm(inf.artist);
      const ar = byArtist.get(ak) || { name: inf.artist, sec: 0, tracks: new Map() }; ar.sec += sec; ar.tracks.set(id, (ar.tracks.get(id) || 0) + sec); byArtist.set(ak, ar);
      const g = genreOf(inf.genre); byGenre.set(g, (byGenre.get(g) || 0) + sec);
      const d = new Date(t); hours[d.getHours()] += sec;
      const wd = d.getDay(); if (wd === 0 || wd === 6) weekendSec += sec;
      const dk = dayKey(t);
      const dd = days.get(dk) || { t, sec: 0, plays: new Map() }; dd.sec += sec; if (c) dd.plays.set(id, (dd.plays.get(id) || 0) + 1); days.set(dk, dd);
      if (t - prevEnd > SESSION_GAP) sessions++;
      prevEnd = Math.max(prevEnd, t + sec * 1000);
      const fs = S.firstSeen[id];
      const isNew = fs !== undefined && fs > 0 && fs >= p.start && fs <= p.end;
      if (isNew) { newSec += sec; newTracks.set(id, (newTracks.get(id) || 0) + sec); }
      else { classicSec += sec; classicTracks.set(id, (classicTracks.get(id) || 0) + sec); }
    }
    if (!playsTotal) playsTotal = E.length;

    // Canción #1
    const tops = [...byTrack.values()].sort((a, b) => (b.plays - a.plays) || (b.n - a.n) || (b.sec - a.sec));
    const topT = tops[0]; const ti = infoOf(topT.id);
    // Artista #1
    const arts = [...byArtist.values()].sort((a, b) => b.sec - a.sec);
    const topA = arts[0];
    const topATrackId = [...topA.tracks.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const topIdOf = (m) => [...m.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const albs = [...byAlbum.values()].filter((a) => a.name).sort((a, b) => b.sec - a.sec);
    const albumTop = albs[0] ? { name: albs[0].name, artist: albs[0].artist, tid: topIdOf(albs[0].tracks), minutes: Math.round(albs[0].sec / 60) } : null;
    const plRank = [];
    for (const pl of (S.playlists || [])) {
      let sec = 0, n = 0, best = null, bs = 0;
      for (const id of (pl.ids || [])) { const tr = byTrack.get(id); if (tr) { sec += tr.sec; n++; if (tr.sec > bs) { bs = tr.sec; best = id; } } }
      if (sec >= 60 && n) plRank.push({ name: pl.name || 'Playlist', minutes: Math.round(sec / 60), n, tid: best });
    }
    plRank.sort((a, b) => b.minutes - a.minutes);
    // Géneros (top 3 + otros)
    const gens = [...byGenre.entries()].sort((a, b) => b[1] - a[1]);
    let gl = gens.slice(0, gens.length > 4 ? 3 : 4).map(([name, sec]) => ({ name, sec }));
    if (gens.length > 4) gl.push({ name: 'Otros', sec: gens.slice(3).reduce((s, x) => s + x[1], 0) });
    const gSum = gl.reduce((s, x) => s + x.sec, 0) || 1;
    let acc = 0;
    gl.forEach((x, i) => { x.pct = i === gl.length - 1 ? Math.max(0, 100 - acc) : Math.round((100 * x.sec) / gSum); acc += x.pct; x.color = x.name === 'Otros' ? '#a1a1aa' : GENRE_COLORS[i % GENRE_COLORS.length]; });
    gl = gl.filter((x) => x.pct > 0).map(({ name, pct, color }) => ({ name, pct, color }));
    // Ranking para el Wrapped interactivo: top 5 de géneros (con % real), de artistas y portadas candidatas
    const gTot = gens.reduce((s, x) => s + x[1], 0) || 1;
    const genreRank = gens.slice(0, 5).map(([name, sec]) => ({ name, pct: Math.max(1, Math.round((100 * sec) / gTot)) }));
    const artistRank = arts.slice(0, 5).map((x) => ({ name: x.name, minutes: Math.round(x.sec / 60), tid: topIdOf(x.tracks) }));
    const coverIds = []; const albSeen = new Set();
    for (const x of tops) {
      const inf = infoOf(x.id); const ak = norm(inf.album || '') || x.id;
      if (albSeen.has(ak)) continue; albSeen.add(ak); coverIds.push(x.id);
      if (coverIds.length >= 12) break;
    }
    const top5Songs = tops.slice(0, 5).map((x) => { const i = infoOf(x.id); return { id: x.id, title: i.title, artist: i.artist, plays: Math.max(1, x.plays || x.n) }; });
    // Hora pico
    let peakHour = 0; hours.forEach((v, i) => { if (v > hours[peakHour]) peakHour = i; });
    const hmax = Math.max(...hours, 1);
    // Racha de días
    const dayNums = [...days.keys()].sort((a, b) => a - b);
    let streak = 1, run = 1;
    for (let i = 1; i < dayNums.length; i++) { run = dayNums[i] === dayNums[i - 1] + 1 ? run + 1 : 1; if (run > streak) streak = run; }
    // Momento clave
    let keyMoment = '';
    let bestRep = { n: 0 };
    for (const dd of days.values()) for (const [id, n] of dd.plays) if (n > bestRep.n) bestRep = { n, id, t: dd.t };
    if (bestRep.n >= 5) keyMoment = `${fmtDay(bestRep.t)} · ${bestRep.n} repeticiones de ${infoOf(bestRep.id).title}`;
    else {
      const bd = [...days.values()].sort((a, b) => b.sec - a.sec)[0];
      const mm = Math.round(bd.sec / 60);
      keyMoment = `${fmtDay(bd.t)} · ${mm >= 60 ? `${Math.floor(mm / 60)} h ${mm % 60} min` : `${mm} min`} de música en un día`;
    }
    const bestOf = (m) => { const e = [...m.entries()].sort((a, b) => b[1] - a[1])[0]; if (!e) return '—'; const i = infoOf(e[0]); return `${i.title} — ${i.artist}`; };
    const tot = newSec + classicSec || 1;
    const newPct = Math.round((100 * newSec) / tot);

    return {
      key: p.key, label: periodLabel(p), period: periodLabel(p), isAnnual: p.kind === 'Y', year: p.year, q: p.q,
      minutes: Math.max(1, Math.round(secTotal / 60)),
      playsTotal,
      topSong: { id: topT.id, title: ti.title, artist: ti.artist, album: ti.album || 'Sin álbum', plays: Math.max(1, topT.plays || topT.n), color: ti.color },
      topArtist: { name: topA.name, minutes: Math.round(topA.sec / 60), sharePct: Math.round((100 * topA.sec) / (secTotal || 1)), uniqueArtists: arts.length, topTrack: infoOf(topATrackId).title, topTrackId: topATrackId },
      genreRank, artistRank, coverIds, top5Songs,
      genres: gl.length ? gl : [{ name: 'Sin género', pct: 100, color: GENRE_COLORS[0] }],
      peakHour, hourDist: hours.map((v) => Math.round((v / hmax) * 1000) / 1000),
      newTracksPct: newPct, classicTracksPct: 100 - newPct,
      topDiscovery: bestOf(newTracks), topClassic: bestOf(classicTracks),
      streakDays: streak, weekendSharePct: Math.round((100 * weekendSec) / (secTotal || 1)),
      avgSessionMin: Math.max(1, Math.round(secTotal / 60 / Math.max(1, sessions))),
      keyMoment, computedAt: Date.now(),
      v: 2, albumTop, playlistRank: plRank.slice(0, 5), avgYear: yrSec >= secTotal * 0.3 && yrSec > 0 ? Math.round(yrSum / yrSec) : 0
    };
  }

  function statsFor(p, now) {
    ensureState();
    const old = S.wrapped[p.key];
    if (now > p.end && old && old.v === 2) return old;
    const s = compute(p);      // los recuentos guardados antes de las escenas nuevas se recalculan con tu historial
    if (now > p.end && !s && old) return old;
    if (s && now > p.end) { S.wrapped[p.key] = s; persistNow(); }
    return s;
  }

  // ============================================================
  //  4. Cuándo mostrarlo
  // ============================================================
  function pendingPeriod(now) {
    ensureState();
    const list = allPeriods(now).filter((p) => isUnlocked(p, now) && now - p.unlock <= AUTO_WINDOW && !S.wrappedSeen[p.key]);
    return list.length ? list[list.length - 1] : null;
  }
  function unseenCount(now) {
    ensureState();
    if (!acct()) return 0;
    return allPeriods(now).filter((p) => isUnlocked(p, now) && now - p.unlock <= AUTO_WINDOW * 2 && !S.wrappedSeen[p.key] && S.log.some((e) => e[0] >= p.start && e[0] <= p.end)).length;
  }
  function check() {
    if (!acct()) return;
    if (!S.loaded && !(S.tracks && S.tracks.length) && !(S.log && S.log.length)) return;
    if (document.getElementById('wrapped')) return;
    if ($('#modalRoot').firstChild) return;
    const now = Date.now();
    const p = pendingPeriod(now);
    if (!p) return;
    const s = statsFor(p, now);
    if (!s) { S.wrappedSeen[p.key] = now; persistNow(); return; }   // no hay datos: se omite
    open(p, { auto: true });
  }
  let badgeTimer = 0;
  function refreshBadgeSoon() { if (badgeTimer) return; badgeTimer = setTimeout(() => { badgeTimer = 0; refreshBadge(); }, 4000); }
  function refreshBadge() {
    const b = document.querySelector('.nav-item[data-route="wrapped"]');
    if (b) b.classList.toggle('has-new', unseenCount(Date.now()) > 0);
  }
  let timerId = 0;
  function init() {
    clearInterval(timerId);
    timerId = setInterval(() => { check(); bannerCheck(); cloudTick(); }, 60 * 1000);
    setTimeout(() => { check(); bannerCheck(); cloudTick(); }, 1500);
    refreshBadge();
  }

  // ============================================================
  //  5. Variaciones dinámicas (mismas reglas que el diseño original)
  // ============================================================
  function hourStr(hh) { return `${String(hh % 12 === 0 ? 12 : hh % 12).padStart(2, '0')}:00 ${hh >= 12 ? 'PM' : 'AM'}`; }
  function evaluateVariations(s) {
    const scopeLabel = s.isAnnual ? 'Resumen Anual' : 'Resumen Trimestral';
    const activityTag = s.minutes > 25000 ? 'Alta Intensidad' : s.minutes >= 3000 ? 'Ritmo Activo' : 'Escucha Tranquila';

    const hours = (s.minutes / 60).toFixed(1);
    let timeMode = 'Ritmo constante', timeTitle = 'Un flujo constante en tu reproductor local.', timeSub = `Acumulaste ${hours} horas sin depender de internet.`;
    if (s.minutes > 25000) { timeMode = 'Modo maratón'; timeTitle = 'Maratón sonora en tu escritorio.'; timeSub = `Son ${hours} horas (${(s.minutes / 1440).toFixed(1)} días completos) acompañando tus jornadas.`; }
    else if (s.minutes < 3000) { timeMode = 'Oyente casual'; timeTitle = 'Pausas breves, bien elegidas.'; timeSub = `Sumaste ${hours} horas en ${nf(s.playsTotal)} reproducciones puntuales.`; }

    let songMode = 'Favorita constante', songBadge = 'FAVORITA CONSTANTE', songDesc = `Sonó ${s.topSong.plays} veces y marcó el pulso de este periodo.`;
    if (s.topSong.plays >= 100) { songMode = 'Modo Bucle (≥100)'; songBadge = 'MODO BUCLE · +100 PLAYS'; songDesc = `La repetiste ${s.topSong.plays} veces en bucle. Tu tema refugio indiscutible.`; }
    else if (s.topSong.plays < 30) { songMode = 'Escucha relajada'; songBadge = 'ESCUCHA RELAJADA'; songDesc = `Con ${s.topSong.plays} reproducciones fue tu canción más recurrente sin saturar.`; }

    let artistMode = 'Oyente variado', artistBadge = 'OYENTE VARIADO', artistDesc = `Repartiste tu tiempo entre ${s.topArtist.uniqueArtists} artistas con ${s.topArtist.name} al frente.`;
    if (s.topArtist.minutes >= 4500 || s.topArtist.sharePct >= 25) { artistMode = 'Top 0.5% / Fan devoto'; artistBadge = 'TOP 0.5% · FAN DEVOTO'; artistDesc = `${nf(s.topArtist.minutes)} min (${s.topArtist.sharePct}% de tu tiempo) dedicados a ${s.topArtist.name}.`; }
    else if (s.topArtist.uniqueArtists >= 100) { artistMode = 'Explorador de artistas'; artistBadge = 'EXPLORADOR DE ARTISTAS'; artistDesc = `Descubriste y rotaste ${s.topArtist.uniqueArtists} artistas, encabezados por ${s.topArtist.name}.`; }

    const lead = s.genres[0] || { name: 'General', pct: 40 };
    let genreMode = 'Mezcla equilibrada', genreBadge = 'MEZCLA EQUILIBRADA', genreDesc = `Balance entre ${lead.name} (${lead.pct}%) y estilos complementarios.`;
    if (lead.name === 'Sin género') { genreMode = 'Sin etiquetas de género'; genreBadge = 'GÉNEROS SIN ETIQUETAR'; genreDesc = 'Tus archivos no traen género en sus metadatos. Agrégalo (etiqueta GENRE) y aquí verás tu mezcla.'; }
    else if (lead.pct > 55) { genreMode = 'Especialista en un género'; genreBadge = 'ESPECIALISTA EN UN GÉNERO'; genreDesc = `${lead.name} dominó con ${lead.pct}% de tu biblioteca activa.`; }
    else if (lead.pct < 35) { genreMode = 'Fusión ecléctica'; genreBadge = 'FUSIÓN ECLÉCTICA'; genreDesc = 'Ningún género superó el 35%: tu mezcla es abierta y cambiante.'; }

    const hh = s.peakHour; const hs = hourStr(hh);
    let timeOfDayMode = 'Tarde / noche', timeOfDayBadge = 'RITMO TARDE / NOCHE', timeOfDayDesc = 'Tu mayor actividad ocurrió entre la tarde y la noche.', timeIcon = 'fa-sun';
    if (hh >= 0 && hh <= 4) { timeOfDayMode = 'Búho nocturno'; timeOfDayBadge = 'BÚHO NOCTURNO'; timeOfDayDesc = 'Tus picos de escucha llegan en la madrugada, lejos del ruido.'; timeIcon = 'fa-moon'; }
    else if (hh >= 5 && hh <= 11) { timeOfDayMode = 'Madrugador'; timeOfDayBadge = 'MADRUGADOR'; timeOfDayDesc = 'Empiezas el día con música en las primeras horas de la mañana.'; timeIcon = 'fa-mug-saucer'; }

    let discoveryMode = 'Balanceado', discoveryBadge = 'EQUILIBRIO NUEVO / CLÁSICO', discoveryDesc = `Alternaste entre temas recientes (${s.newTracksPct}%) y clásicos (${s.classicTracksPct}%).`;
    if (s.newTracksPct >= 60) { discoveryMode = 'Cazador de novedades'; discoveryBadge = 'CAZADOR DE NOVEDADES'; discoveryDesc = `El ${s.newTracksPct}% de tus escuchas fueron pistas que descubriste en este periodo.`; }
    else if (s.classicTracksPct >= 65) { discoveryMode = 'Nostálgico / clásicos'; discoveryBadge = 'NOSTÁLGICO · CLÁSICOS'; discoveryDesc = `El ${s.classicTracksPct}% de tu escucha volvió a tus temas de siempre.`; }

    let streakMode = 'Fines de semana intensos', streakBadge = 'FINES DE SEMANA INTENSOS', streakDesc = `${s.weekendSharePct}% de tu escucha se concentró en fines de semana (${s.streakDays}d de racha).`;
    if (s.streakDays >= 21) { streakMode = 'Racha larga de días'; streakBadge = `RACHA LARGA · ${s.streakDays} DÍAS`; streakDesc = `Mantuviste ${s.streakDays} días consecutivos escuchando música en LocalFy.`; }
    else if (s.avgSessionMin < 35 && s.weekendSharePct < 50) { streakMode = 'Sesiones cortas'; streakBadge = 'SESIONES CORTAS'; streakDesc = `Promedio de ${s.avgSessionMin} min por sesión: ráfagas rápidas durante el día.`; }

    return { scopeLabel, activityTag, hours, timeMode, timeTitle, timeSub, songMode, songBadge, songDesc, artistMode, artistBadge, artistDesc, genreMode, genreBadge, genreDesc, hourStr: hs, timeOfDayMode, timeOfDayBadge, timeOfDayDesc, timeIcon, discoveryMode, discoveryBadge, discoveryDesc, streakMode, streakBadge, streakDesc };
  }

  // ============================================================
  //  6. Reproductor interactivo (diseño Wrapped 2026)
  //  3 escenas en una sola línea de tiempo continua (570 fotogramas a 30 fps):
  //  0-210 apertura con portadas · 210-420 ranking · 420-570 canción #1
  // ============================================================
  const CARD_THEMES = [
    { name: 'Esmeralda', c1: '#1ED760', c2: '#064e3b', c3: '#09090b', accent: '#1ED760' },
    { name: 'Violeta', c1: '#c084fc', c2: '#4c1d95', c3: '#09090b', accent: '#e879f9' },
    { name: 'Atardecer', c1: '#fb923c', c2: '#881337', c3: '#09090b', accent: '#fbbf24' },
    { name: 'Cian', c1: '#38bdf8', c2: '#1e3a8a', c3: '#09090b', accent: '#38bdf8' }
  ];

  const hueFrom = (seed, color) => {
    const m = /^#?([0-9a-f]{6})$/i.exec(color || '');
    if (m) {
      const n = parseInt(m[1], 16); const r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
      if (d > 0.06) { let hh = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return Math.round((hh * 60 + 360) % 360); }
    }
    return hueOf(String(seed || 'x'));
  };

  const FPS = 30, SW = 720, SH = 1280;
  let TOTAL = 570, SCENES = [0, 210, 420], SCENE_NAMES = ['Apertura', 'Ranking', 'Canción #1'];
  const BAR_COLORS = ['#b2fef5', '#d5f772', '#4e00f9', '#1e1416', '#fefefe'];
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  function interp(v, [a, b], [c, d], cl = true) { let p = (v - a) / (b - a); if (cl) p = clamp(p, 0, 1); return c + (d - c) * p; }
  function spring(frame, cfg = {}) {
    if (frame <= 0) return 0;
    const m = cfg.mass ?? 1, c = cfg.damping ?? 10, k = cfg.stiffness ?? 100, t = frame / FPS;
    const z = c / (2 * Math.sqrt(k * m)), w0 = Math.sqrt(k / m);
    if (z < 1) { const w1 = w0 * Math.sqrt(1 - z * z); return 1 - Math.exp(-z * w0 * t) * (Math.cos(w1 * t) + (z * w0 / w1) * Math.sin(w1 * t)); }
    return 1 - Math.exp(-w0 * t) * (1 + w0 * t);
  }
  const mk = (tag, cls, parent, css) => { const e = document.createElement(tag); if (cls) e.className = cls; if (css) e.style.cssText = css; if (parent) parent.appendChild(e); return e; };
  const cut = (s, n) => { s = String(s || ''); return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s; };

  // ---- Paleta: negros apagados o el color del álbum (si hay varios álbumes, negro apagado)
  const PAL = { base: '#16131a', mid: '#241e2b', deep: '#1c1722', ac: '#d6cfe0', ac2: '#a9a1b8', e1: '#3a3128', e2: '#4a3f33', e3: '#2e2720', grad: '' };
  const hx2 = (h) => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
  const rgb2 = (a) => '#' + a.map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join('');
  const mixc = (a, b, k) => { const A = hx2(a), B = hx2(b); return rgb2(A.map((v, i) => v + (B[i] - v) * k)); };
  function setPal(raw) {
    const seen = new Set(), cols = [];
    const ids = [raw.topSong && raw.topSong.id].concat(raw.coverIds || [], raw.albumTop && raw.albumTop.tid ? [raw.albumTop.tid] : []);
    for (const id of ids) { const t = id && getTrack(id); const u = trackUrl(t); if (!t || !u || seen.has(u)) continue; seen.add(u); if (/^#[0-9a-f]{6}$/i.test(t.color || '')) cols.push(t.color); }
    const tn = cols.length && seen.size < 3;
    if (tn) {
      const t0 = mixc(cols[0], '#555555', 0.25);
      PAL.base = mixc(t0, '#000000', 0.86); PAL.mid = mixc(t0, '#000000', 0.68); PAL.deep = mixc(t0, '#000000', 0.78);
      PAL.ac = mixc(t0, '#ffffff', 0.72); PAL.ac2 = mixc(t0, '#ffffff', 0.45);
    } else Object.assign(PAL, { base: '#16131a', mid: '#241e2b', deep: '#1c1722', ac: '#d6cfe0', ac2: '#a9a1b8' });
    PAL.iri = tn ? `conic-gradient(${[mixc(PAL.mid, '#000000', 0.3), PAL.mid, mixc(PAL.mid, '#ffffff', 0.12), mixc(PAL.deep, '#000000', 0.2), mixc(PAL.mid, '#000000', 0.3)].join(',')})` : 'conic-gradient(#2a2530,#3b3542,#1f1b26,#4a4254,#2a2530)';
    PAL.e1 = mixc(PAL.mid, '#8a7a5a', 0.22); PAL.e2 = mixc(PAL.mid, '#8a7a5a', 0.34); PAL.e3 = mixc(PAL.base, '#8a7a5a', 0.2);
    PAL.grad = `linear-gradient(to bottom,${[PAL.base, PAL.mid, PAL.deep, PAL.mid, PAL.base].join(',')})`;
    GRAD_STOPS = [PAL.base, PAL.mid, PAL.deep, PAL.mid, PAL.base];
  }
  function recolor(stage) {
    const M = {}, add = (h, v) => { const a = hx2(h); M[`rgb(${a[0]}, ${a[1]}, ${a[2]})`] = v; };
    add('#d4148e', PAL.mid); add('#4e00f9', PAL.deep); add('#2f0199', PAL.deep); add('#1e1416', PAL.base); add('#d5f772', PAL.ac); add('#b2fef5', PAL.ac2);
    add('#fefefe', PAL.ac); add('#3a2a55', PAL.mid); add('#b98400', PAL.e1); add('#e6b417', PAL.e2); add('#cf9a0b', PAL.e3);
    stage.querySelectorAll('[style]').forEach((el) => { const st = el.getAttribute('style'); if (st && st.indexOf('rgb(') >= 0) el.setAttribute('style', st.replace(/rgb\(\d+, \d+, \d+\)/g, (m) => M[m] || m)); });
    [['--wr-base', PAL.base], ['--wr-mid', PAL.mid], ['--wr-ac', PAL.ac], ['--wr-ac2', PAL.ac2]].forEach(([k, v]) => stage.style.setProperty(k, v));
  }
  function makeGrad(parent, hh) {
    const g = mk('div', 'wr-grad', parent); mk('div', '', g); mk('div', '', g); g._h = hh; return g;
  }
  function updGrad(g, frame) {
    const hh = g._h * 1.5, off = hh * ((frame % 120) / 120);
    const [a, b] = g.children;
    a.style.cssText = `top:0;height:${hh}px;background:${PAL.grad};transform:translateY(${-off}px)`;
    b.style.cssText = `top:${hh - 1}px;height:${hh}px;background:${PAL.grad};transform:translateY(${-off}px)`;
  }

  // Portada de respaldo (si la canción no trae imagen)
  function placeholderCover(seed, color) {
    try {
      const c = document.createElement('canvas'); c.width = c.height = 320;
      const x = c.getContext('2d'); const hu = hueFrom(seed, color);
      const g = x.createLinearGradient(0, 0, 320, 320); g.addColorStop(0, `hsl(${hu} 60% 46%)`); g.addColorStop(1, `hsl(${(hu + 50) % 360} 62% 20%)`);
      x.fillStyle = g; x.fillRect(0, 0, 320, 320);
      x.fillStyle = 'rgba(255,255,255,.85)'; x.font = '800 150px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillText((String(seed || '♪').trim().charAt(0) || '♪').toUpperCase(), 160, 168);
      return c.toDataURL('image/jpeg', 0.8);
    } catch { return ''; }
  }

  // Une tus datos reales con el diseño: portadas, ranking y textos
  const trackUrl = (t) => (t && t.cover ? (typeof fileUrl === 'function' ? fileUrl(t.cover) : t.cover) : '');
  const findTrack = (id, title, artist) => (id && getTrack(id)) || (S.tracks || []).find((t) => t.title === title && primaryArtist(t.artist) === artist) || null;

  function buildData(raw, prevMin) { setPal(raw); return extendData(buildData0(raw, prevMin), raw); }
  function buildData0(raw, prevMin) {
    const isY = raw.isAnnual;
    const per = isY ? 'del año' : 'del trimestre';
    const topId = raw.topSong && raw.topSong.id;
    const ids = [].concat(topId ? [topId] : [], raw.coverIds || []);
    const seen = new Set(); const covers = [];
    for (const id of ids) {
      const u = trackUrl(getTrack(id));
      if (!u || seen.has(u)) continue; seen.add(u); covers.push(u);
    }
    const songT = findTrack(topId, raw.topSong.title, raw.topSong.artist);
    const songCover = trackUrl(songT) || covers[0] || placeholderCover(raw.topSong.title, raw.topSong.color);
    const pool = covers.filter((u) => u !== songCover);
    const faces = [];
    for (let i = 0; i < 3; i++) faces.push(pool.length ? pool[i % pool.length] : (covers.length ? covers[0] : placeholderCover(raw.topArtist.name + i, '')));
    faces.push(songCover);    // la última es la portada de tu canción #1

    // Ranking: géneros; si tus archivos no traen género, artistas
    const genres = Array.isArray(raw.genreRank) && raw.genreRank.length ? raw.genreRank : (raw.genres || []).filter((g) => g.name !== 'Otros').map((g) => ({ name: g.name, pct: g.pct }));
    const noGenre = !genres.length || (genres.length === 1 && genres[0].name === 'Sin género');
    let title = 'Tus géneros top fueron', rank;
    if (noGenre && Array.isArray(raw.artistRank) && raw.artistRank.length) {
      title = 'Tus artistas top fueron';
      rank = raw.artistRank.slice(0, 5).map((a) => ({ name: a.name, info: `${nf(a.minutes)} min escuchados` }));
    } else rank = genres.slice(0, 5).map((g) => ({ name: g.name, info: `${g.pct}% de tu tiempo` }));

    const pl = raw.topSong.plays;
    // Minutos + comparación con el periodo anterior
    let cmp = `${nf(raw.playsTotal)} reproducciones`;
    if (prevMin && prevMin > 0) {
      const pc = Math.round(((raw.minutes - prevMin) / prevMin) * 100);
      cmp = pc === 0 ? `Igual que ${isY ? 'el año' : 'el trimestre'} anterior` : `${pc > 0 ? '▲' : '▼'} ${Math.abs(pc)}% ${pc > 0 ? 'más' : 'menos'} que ${isY ? 'el año' : 'el trimestre'} anterior`;
    }
    const hrs = raw.minutes / 60;
    const v = evaluateVariations(raw);
    const songs = (raw.top5Songs || []).slice(0, 5).map((x) => {
      const t = findTrack(x.id, x.title, x.artist);
      return { id: x.id, title: cut(x.title, 24), artist: cut(x.artist, 22), plays: x.plays, cover: trackUrl(t) || placeholderCover(x.title, '') };
    });
    const aT = findTrack(raw.topArtist.topTrackId, raw.topArtist.topTrack, raw.topArtist.name);
    return {
      head: (isY ? `${raw.year}` : `Q${raw.q} ${raw.year}`),
      per, title, rank, faces, coverPool: covers, songCover, topId: topId || '', topTitle: raw.topSong.title, topArtistName: raw.topSong.artist,
      songTitle: pl >= 100 ? 'Una canción no te soltó\nni un momento' : pl < 30 ? 'Una canción te acompañó\nsin prisa' : 'Una canción te ayudó\na superarlo todo',
      songLine: `Tu canción top ${per} es ${cut(raw.topSong.title, 60)}.`,
      songArtist: `${cut(raw.topSong.artist, 40)} · ${nf(pl)} ${pl === 1 ? 'reproducción' : 'reproducciones'}`,
      minutes: raw.minutes, hours: hrs >= 100 ? nf(Math.round(hrs)) : hrs.toFixed(1), days: (raw.minutes / 1440).toFixed(1), cmp,
      songs,
      artist: { name: raw.topArtist.name, min: raw.topArtist.minutes, share: raw.topArtist.sharePct, uniq: raw.topArtist.uniqueArtists,
        cover: trackUrl(aT) || songCover, playId: (aT && aT.id) || '', topTrack: raw.topArtist.topTrack },
      hour: { peak: raw.peakHour, str: hourStr(raw.peakHour), dist: raw.hourDist || [], tag: v.timeOfDayMode, streak: raw.streakDays, weekend: raw.weekendSharePct,
        np: raw.newTracksPct, cl: raw.classicTracksPct }
    };
  }

  // ---- Escenas: cada una devuelve { name, len, render(lf) }
  function sceneOpen(stage, d) {
    const s = mk('div', 'wr-scene wr-s1', stage);
    const bg1 = makeGrad(s, SH);
    const pool = d.coverPool && d.coverPool.length ? d.coverPool : d.faces, SZ = 190;
    const tiles = [];
    for (let i = 0; i < 12; i++) {
      const col = i % 3, row = Math.floor(i / 3);
      const el = mk('div', 'wr-tile', s, `left:${30 + col * (SZ + 45)}px;top:${120 + row * 280 + (col === 1 ? 70 : 0)}px;width:${SZ}px;height:${SZ}px`);
      el.dataset.tile = i;
      const im = mk('img', '', el); im.src = pool[(i * 5 + col) % pool.length]; im.alt = ''; im.draggable = false;
      tiles.push({ el, col, row, rot: (i % 2 ? 1 : -1) * (3 + (i % 4)), bump: 0 });
    }
    W.tiles = tiles;
    const circle1 = mk('div', 'wr-circle1', s); const cg = makeGrad(circle1, SH);
    const card = mk('div', 'wr-card1', s); const cardT = mk('h1', '', card);
    cardT.append(document.createTextNode(d.head), document.createElement('br'), document.createTextNode('Wrapped'));
    if (d.head.length > 6) cardT.style.fontSize = '76px';
    return { name: 'Apertura', len: 210, el: s, render(f) {
      updGrad(bg1, f);
      tiles.forEach((o, i) => {
        const lf = f - 7 * i;
        if (lf < 0) { o.el.style.display = 'none'; return; }
        o.el.style.display = '';
        const p = spring(lf, { damping: 12, stiffness: 120 }), cp = clamp(p, 0, 1);
        const bt = (performance.now() - o.bump) / 1000, bump = bt < 1.2 ? Math.exp(-bt * 4) * Math.sin(bt * 18) * 0.12 : 0;
        const fy = Math.sin((f + i * 13) / 28) * 9, px = (W.mx || 0) * (10 + o.col * 6), py = (W.my || 0) * (10 + o.row * 4);
        o.el.style.opacity = clamp(p * 1.4, 0, 1);
        o.el.style.transform = `translate(${px}px,${fy + py + interp(p, [0, 1], [160, 0], false)}px) rotate(${o.rot * (1.6 - 0.6 * cp) + bump * 40}deg) scale(${interp(p, [0, 1], [0.3, 1], false) + bump})`;
      });
      const lf1 = f - 120;
      if (lf1 < 0) circle1.style.display = 'none'; else {
        circle1.style.display = '';
        const p = spring(lf1, { mass: 4, damping: 1000 });
        circle1.style.transform = `scale(${p})`; circle1.style.opacity = clamp(p, 0, 1);
        updGrad(cg, lf1);
      }
      const lf2 = f - 160;
      if (lf2 < 0) card.style.display = 'none'; else {
        card.style.display = 'flex';
        const p = spring(lf2, { damping: 200 }), tp = spring(lf2 - 15, { damping: 200 });
        card.style.transform = `scale(${interp(p, [0, 1], [0.7, 1])})`;
        card.style.opacity = clamp(p, 0, 1);
        cardT.style.opacity = clamp(tp, 0, 1);
      }
    } };
  }

  function sceneMinutes(stage, d) {
    const s = mk('div', 'wr-scene', stage, 'background:#d5f772');
    const g = mk('div', 'wr-abs', s, 'inset:0');
    const circ = mk('div', 'wr-circle3', g, 'top:800px;left:110px'); const cgd = makeGrad(circ, 500);
    const t1 = mk('div', 'wr-t wr-dk', g, 'top:170px;font-size:46px;line-height:1.15'); t1.textContent = `Ese ${d.per.replace('del ', '')} escuchaste`;
    t1.textContent = d.per === 'del año' ? 'Este año escuchaste' : 'Este trimestre escuchaste';
    const num = mk('div', 'wr-t wr-pk', g, 'top:260px;font-size:200px;font-weight:800;line-height:1'); num.textContent = '0';
    const unit = mk('div', 'wr-t wr-dk', g, 'top:490px;font-size:64px;font-weight:800'); unit.textContent = 'minutos';
    const sub = mk('div', 'wr-t wr-dk', g, 'top:610px;font-size:34px;line-height:1.3'); sub.textContent = `≈ ${d.hours} horas · ${d.days} días completos`;
    const cmp = mk('div', 'wr-t wr-pk', g, 'top:690px;font-size:40px;line-height:1.2'); cmp.textContent = d.cmp;
    return { name: 'Minutos', len: 150, el: s, render(lf) {
      const p = spring(lf - 6, { damping: 200 });
      num.textContent = nf(Math.round(d.minutes * clamp(p, 0, 1)));
      num.style.opacity = clamp(p * 3, 0, 1); num.style.transform = `scale(${interp(p, [0, 1], [0.8, 1])})`;
      t1.style.opacity = clamp(spring(lf, { damping: 200 }), 0, 1);
      unit.style.opacity = clamp(spring(lf - 20, { damping: 200 }), 0, 1);
      sub.style.opacity = clamp(spring(lf - 40, { damping: 200 }), 0, 1);
      cmp.style.opacity = clamp(spring(lf - 60, { damping: 200 }), 0, 1);
      const cp = spring(lf - 10, { damping: 200 });
      circ.style.opacity = clamp(cp, 0, 1); circ.style.transform = `scale(${interp(cp, [0, 1], [0.4, 1])})`;
      updGrad(cgd, lf);
    } };
  }

  function sceneRanking(stage, d) {
    const s = mk('div', 'wr-scene wr-s2', stage);
    const g2 = mk('div', 'wr-abs', s, 'inset:0');
    const t2 = mk('div', 'wr-t', g2, 'top:150px;font-size:50px;line-height:1.1'); t2.textContent = d.title;
    const bars = d.rank.map((it, i) => {
      const rank = i + 1;
      const row = mk('div', 'wr-row', g2, `top:${290 + i * 170}px`); row.dataset.row = i;
      const bar = mk('div', 'wr-bar', row); bar.style.background = BAR_COLORS[i];
      const lbl = mk('div', 'wr-lbl', row);
      const nm = cut(it.name, 15);
      lbl.append(document.createTextNode('#' + rank), document.createElement('br'), document.createTextNode(nm));
      if (nm.length > 11) lbl.style.fontSize = '24px';
      const info = mk('div', 'wr-rinfo', lbl); info.textContent = it.info; info.style.display = 'none';
      return { rank, bar, lbl, info, end: SW / 2 - 40 * i };
    });
    return { name: 'Ranking', len: 210, el: s, render(lf) {
      const mv = spring(lf, { damping: 200 });
      g2.style.transform = `translateY(${interp(mv, [0, 1], [SH / 2 - 150 - 50, 0], false)}px)`;
      bars.forEach(({ rank, bar, lbl, info, end }, i) => {
        bar.style.opacity = clamp((lf - (5 - rank) * 3 - 10) / 12, 0, 1);
        const wp = spring(lf - 60 - rank * 3, { damping: 200 });
        bar.style.width = interp(wp, [0, 1], [160, end + 100], false) + 'px';
        bar.style.marginLeft = interp(wp, [0, 1], [SW / 2 - 80, -60], false) + 'px';
        const lp = spring(lf - 90 - rank * 20, { damping: 200, mass: 0.6 });
        lbl.style.opacity = clamp(lp, 0, 1);
        lbl.style.transform = `translateY(${interp(lp, [0, 1], [40, 0], false)}px)`;
        info.style.display = W.rowOpen === i ? 'block' : 'none';
      });
    } };
  }

  function sceneTop5(stage, d) {
    const s = mk('div', 'wr-scene', stage, 'background:#1e1416');
    const g = mk('div', 'wr-abs', s, 'inset:0');
    const t = mk('div', 'wr-t', g, 'top:110px;font-size:52px;line-height:1.1'); t.textContent = 'Tus canciones top';
    const rows = d.songs.map((x, i) => {
      const row = mk('div', 'wr-srow', g, `top:${230 + i * 192}px`);
      const rk = mk('div', 'wr-srk', row, `color:${BAR_COLORS[i] === '#1e1416' ? '#d4148e' : BAR_COLORS[i]}`); rk.textContent = i + 1;
      const cv = mk('div', 'wr-scv wr-hit', row); cv.dataset.play = x.id || ''; cv.dataset.t = x.title;
      const im = mk('img', '', cv); im.src = x.cover; im.alt = ''; im.draggable = false;
      const tx = mk('div', 'wr-stx', row);
      const a = mk('div', 'wr-stt', tx); a.textContent = x.title;
      const b = mk('div', 'wr-sta', tx); b.textContent = `${x.artist} · ${nf(x.plays)} ${x.plays === 1 ? 'vez' : 'veces'}`;
      return row;
    });
    return { name: 'Canciones', len: 210, el: s, render(lf) {
      t.style.opacity = clamp(spring(lf, { damping: 200 }), 0, 1);
      rows.forEach((row, i) => {
        const p = spring(lf - 14 - i * 12, { damping: 200 });
        row.style.opacity = clamp(p, 0, 1);
        row.style.transform = `translateX(${interp(p, [0, 1], [180, 0], false)}px)`;
      });
    } };
  }

  function sceneArtist(stage, d) {
    const s = mk('div', 'wr-scene', stage, 'background:#b2fef5');
    const g = mk('div', 'wr-abs', s, 'inset:0');
    const t1 = mk('div', 'wr-t wr-pk', g, 'top:140px;font-size:48px'); t1.textContent = 'Tu artista #1';
    const circ = mk('div', 'wr-circle3', g, 'top:260px'); const cgd = makeGrad(circ, 500);
    const cover = mk('div', 'wr-cover wr-hit', g, 'top:310px'); cover.dataset.play = d.artist.playId;
    const im = mk('img', '', cover); im.src = d.artist.cover; im.alt = ''; im.draggable = false;
    const nm = d.artist.name;
    const name = mk('div', 'wr-t wr-dk', g, `top:830px;font-size:${nm.length > 22 ? 46 : nm.length > 14 ? 62 : 80}px;font-weight:800;line-height:1.05`); name.textContent = cut(nm, 34);
    const l1 = mk('div', 'wr-t wr-dk', g, 'top:1010px;font-size:36px'); l1.textContent = `${nf(d.artist.min)} min · ${d.artist.share}% de tu tiempo`;
    const l2 = mk('div', 'wr-t wr-pk', g, 'top:1080px;font-size:28px;line-height:1.3'); l2.textContent = `Entre ${nf(d.artist.uniq)} ${d.artist.uniq === 1 ? 'artista' : 'artistas'} distintos`;
    return { name: 'Artista', len: 150, el: s, render(lf) {
      const p = spring(lf, { damping: 200 });
      t1.style.opacity = clamp(p, 0, 1);
      circ.style.opacity = clamp(p, 0, 1); circ.style.transform = `scale(${interp(p, [0, 1], [3, 1], false)})`;
      cover.style.opacity = interp(p, [0.7, 1], [0, 1]); cover.style.transform = `scale(${interp(p, [0.6, 1], [0.7, 1])})`;
      updGrad(cgd, lf);
      name.style.opacity = clamp(spring(lf - 30, { damping: 200 }), 0, 1);
      name.style.transform = `translateY(${interp(spring(lf - 30, { damping: 200 }), [0, 1], [40, 0], false)}px)`;
      l1.style.opacity = clamp(spring(lf - 48, { damping: 200 }), 0, 1);
      l2.style.opacity = clamp(spring(lf - 62, { damping: 200 }), 0, 1);
    } };
  }

  function sceneHours(stage, d) {
    const s = mk('div', 'wr-scene', stage, 'background:#2f0199');
    const g = mk('div', 'wr-abs', s, 'inset:0');
    const tag = mk('div', 'wr-t', g, 'top:130px;font-size:34px;color:#d5f772;font-weight:800;letter-spacing:.04em'); tag.textContent = String(d.hour.tag).toUpperCase();
    const t1 = mk('div', 'wr-t', g, 'top:190px;font-size:52px;line-height:1.1'); t1.textContent = `Tu hora pico: ${d.hour.str}`;
    const bars = [];
    for (let i = 0; i < 24; i++) {
      const b = mk('div', 'wr-hbar', g, `left:${48 + i * 26}px;top:800px`);
      b.style.background = i === d.hour.peak ? '#d5f772' : '#b2fef5';
      bars.push(b);
    }
    [[0, '12 AM'], [6, '6 AM'], [12, '12 PM'], [18, '6 PM']].forEach(([i, txt]) => { const l = mk('div', 'wr-hlbl', g, `left:${48 + i * 26 - 12}px;top:830px`); l.textContent = txt; });
    const l1 = mk('div', 'wr-t', g, 'top:930px;font-size:40px;line-height:1.2'); l1.textContent = `Racha máxima: ${d.hour.streak} ${d.hour.streak === 1 ? 'día' : 'días'} seguidos`;
    const l2 = mk('div', 'wr-t', g, 'top:1000px;font-size:30px;line-height:1.3'); l2.textContent = `${d.hour.weekend}% de tu música fue en fin de semana`;
    const l3 = mk('div', 'wr-t', g, 'top:1060px;font-size:30px;line-height:1.3'); l3.textContent = `${d.hour.np}% novedades · ${d.hour.cl}% clásicos`;
    return { name: 'Horario', len: 180, el: s, render(lf) {
      tag.style.opacity = clamp(spring(lf, { damping: 200 }), 0, 1);
      t1.style.opacity = clamp(spring(lf - 8, { damping: 200 }), 0, 1);
      bars.forEach((b, i) => {
        const v = clamp(d.hour.dist[i] || 0, 0, 1);
        const p = spring(lf - 20 - i * 2, { damping: 200 });
        const hgt = Math.max(6, 420 * v * clamp(p, 0, 1.05));
        b.style.height = hgt + 'px'; b.style.transform = `translateY(${-hgt}px)`;
      });
      l1.style.opacity = clamp(spring(lf - 70, { damping: 200 }), 0, 1);
      l2.style.opacity = clamp(spring(lf - 84, { damping: 200 }), 0, 1);
      l3.style.opacity = clamp(spring(lf - 98, { damping: 200 }), 0, 1);
    } };
  }

  function sceneSong(stage, d) {
    const s = mk('div', 'wr-scene wr-s3', stage);
    const g3 = mk('div', 'wr-abs', s, 'inset:0');
    const ttl = mk('div', 'wr-t', g3, 'top:300px;font-size:50px;white-space:pre-line'); ttl.textContent = d.songTitle;
    const art = mk('div', 'wr-t', g3, 'top:1030px;font-size:25px'); art.textContent = d.songArtist;
    const sng = mk('div', 'wr-t', g3, 'top:1100px;font-size:38px;line-height:1.2'); sng.textContent = d.songLine;
    const circle3 = mk('div', 'wr-circle3', g3); const g3g = makeGrad(circle3, 500);
    const cover = mk('div', 'wr-cover wr-hit', g3); cover.dataset.play = d.topId; cover.dataset.t = d.topTitle; cover.dataset.a = d.topArtistName;
    const cim = mk('img', '', cover); cim.src = d.songCover; cim.alt = ''; cim.draggable = false;
    return { name: 'Canción #1', len: 150, el: s, render(lf) {
      const p = spring(lf, { damping: 200 }), UP = 60, up = spring(lf - UP, { damping: 200 });
      g3.style.transform = `translateY(${interp(up, [0, 1], [0, -100], false)}px)`;
      ttl.style.opacity = lf < UP ? interp(p, [0.9, 1], [0, 1]) : interp(up, [0, 1], [1, 0]);
      art.style.opacity = clamp(spring(lf - UP - 43, { mass: 0.45 }), 0, 1);
      sng.style.opacity = clamp(spring(lf - UP - 15, { mass: 0.45 }), 0, 1);
      circle3.style.opacity = clamp(p, 0, 1);
      circle3.style.transform = `scale(${interp(p, [0, 1], [4, 1], false)})`;
      updGrad(g3g, lf);
      cover.style.opacity = interp(p, [0.7, 1], [0, 1]);
      cover.style.transform = `scale(${interp(p, [0.6, 1], [0.7, 1])})`;
    } };
  }

  // ---- Datos extra para las escenas nuevas
  function soundState(raw) {
    const hh = raw.peakHour;
    if (raw.newTracksPct >= 50 || raw.topArtist.uniqueArtists >= 80) return { name: 'Explorador', desc: 'Siempre con los binoculares arriba: buscas música nueva y la encuentras.' };
    if (raw.topArtist.sharePct >= 25) return { name: 'Fan fiel', desc: `Tu mirada se quedó en ${cut(raw.topArtist.name, 30)}: gran parte de tu tiempo fue suyo.` };
    if (hh >= 0 && hh <= 4) return { name: 'Vigía nocturno', desc: 'Tu mejor música llega de madrugada, cuando todo lo demás está en silencio.' };
    if (raw.weekendSharePct >= 55) return { name: 'Observador de fin de semana', desc: 'Tu música cobra vida cuando el calendario se pone en sábado y domingo.' };
    if (raw.classicTracksPct >= 65) return { name: 'Guardián de clásicos', desc: 'Cuidas tus temas de siempre y vuelves a ellos una y otra vez.' };
    if (raw.streakDays >= 21) return { name: 'Vigía constante', desc: `${raw.streakDays} días seguidos con música: nunca bajas la guardia.` };
    return { name: 'Atento al horizonte', desc: 'Tu escucha es equilibrada: un poco de todo y siempre con curiosidad.' };
  }
  function extendData(d, raw) {
    const cv = (id, seed) => trackUrl(id ? getTrack(id) : null) || placeholderCover(seed || 'x', '');
    d.artists5 = (raw.artistRank || []).slice(0, 5).map((a) => ({ t: cut(a.name, 22), s: `${nf(a.minutes)} min`, cover: cv(a.tid, a.name), play: a.tid || '' }));
    if (d.artists5.length < 2) d.artists5 = [];
    d.playlists = (raw.playlistRank || []).slice(0, 5).map((x) => ({ t: cut(x.name, 22), s: `${nf(x.minutes)} min · ${x.n} ${x.n === 1 ? 'canción' : 'canciones'}`, cover: cv(x.tid, x.name), play: x.tid || '' }));
    d.age = raw.avgYear && raw.year ? { year: raw.avgYear, age: clamp(raw.year - raw.avgYear + 16, 12, 99) } : null;
    d.state = soundState(raw);
    const g1 = raw.genreRank && raw.genreRank[0] && raw.genreRank[0].name !== 'Sin género' ? raw.genreRank[0].name : '';
    const al = raw.albumTop, pl1 = (raw.playlistRank || [])[0];
    d.quad = [
      { k: 'ARTISTA #1', n: cut(raw.topArtist.name, 22), cover: d.artist.cover, play: d.artist.playId },
      { k: 'CANCIÓN #1', n: cut(raw.topSong.title, 22), cover: d.songCover, play: d.topId },
      { k: 'ÁLBUM #1', n: al ? cut(al.name, 22) : '—', cover: al ? cv(al.tid, al.name) : placeholderCover('álbum', ''), play: al ? al.tid : '' },
      pl1 ? { k: 'PLAYLIST #1', n: cut(pl1.name, 22), cover: cv(pl1.tid, pl1.name), play: pl1.tid || '' }
        : { k: 'GÉNERO #1', n: g1 ? cut(g1, 22) : '—', cover: placeholderCover(g1 || 'género', ''), play: '' }
    ];
    const hasDisc = raw.topDiscovery && raw.topDiscovery !== '—';
    const disc = hasDisc ? raw.topDiscovery : (raw.topClassic || '—');
    const pc = (i) => (d.coverPool && (d.coverPool[i] || d.coverPool[0])) || d.songCover;
    const dp = String(disc).split(' — '), dT = findTrack(null, dp[0], dp[1]);
    d.cards = [
      { k: 'CANCIÓN #1', big: cut(raw.topSong.title, 28), small: cut(raw.topSong.artist, 30), cover: d.songCover },
      { k: 'ARTISTA #1', big: cut(raw.topArtist.name, 24), small: `${nf(raw.topArtist.minutes)} min`, cover: d.artist.cover },
      { k: 'HORA PICO', big: d.hour.str, small: d.hour.tag, cover: pc(1) },
      { k: 'RACHA MÁXIMA', big: `${raw.streakDays} ${raw.streakDays === 1 ? 'día' : 'días'}`, small: 'seguidos', cover: pc(2) },
      { k: hasDisc ? 'TU DESCUBRIMIENTO' : 'TU CLÁSICO', big: cut(String(disc).split(' — ')[0], 26), small: cut(String(disc).split(' — ')[1] || '', 28), cover: trackUrl(dT) || pc(0) }
    ];
    d.final = { songs: d.songs.slice(0, 3), artists: (raw.artistRank || []).slice(0, 3).map((a) => cut(a.name, 20)) };
    return d;
  }

  // ---- Escenas nuevas (estilo Wrapped 2026): listas, edad musical, estado sonoro, resumen, sobre de cartas y tarjeta final
  function sceneList(stage, o) {
    const s = mk('div', 'wr-scene', stage, `background:${o.bg}`);
    const g = mk('div', 'wr-abs', s, 'inset:0');
    const t = mk('div', 'wr-t', g, 'top:110px;font-size:52px;line-height:1.1'); t.textContent = o.title;
    const rows = o.rows.map((x, i) => {
      const row = mk('div', 'wr-srow', g, `top:${230 + i * 192}px`);
      const rk = mk('div', 'wr-srk', row, `color:${o.rk[i % o.rk.length]}`); rk.textContent = i + 1;
      const cv = mk('div', 'wr-scv wr-hit', row, o.round ? 'border-radius:50%' : ''); if (x.play) cv.dataset.play = x.play;
      const im = mk('img', '', cv); im.src = x.cover; im.alt = ''; im.draggable = false;
      const tx = mk('div', 'wr-stx', row);
      const a = mk('div', 'wr-stt', tx); a.textContent = x.t;
      const b = mk('div', 'wr-sta', tx, 'color:#e6dcf3'); b.textContent = x.s;
      return row;
    });
    return { name: o.name, len: 150, el: s, render(lf) {
      t.style.opacity = clamp(spring(lf, { damping: 200 }), 0, 1);
      rows.forEach((row, i) => {
        const p = spring(lf - 14 - i * 10, { damping: 200 });
        row.style.opacity = clamp(p, 0, 1);
        row.style.transform = `translateX(${interp(p, [0, 1], [180, 0], false)}px)`;
      });
    } };
  }

  function sceneAge(stage, d) {
    const s = mk('div', 'wr-scene', stage, 'background:#d5f772');
    const g = mk('div', 'wr-abs', s, 'inset:0');
    const circ = mk('div', 'wr-circle3', g, 'top:820px;left:110px'); const cgd = makeGrad(circ, 500);
    const t1 = mk('div', 'wr-t wr-pk', g, 'top:150px;font-size:48px'); t1.textContent = 'Tu edad musical';
    const num = mk('div', 'wr-t wr-pk', g, 'top:230px;font-size:260px;font-weight:800;line-height:1'); num.textContent = '0';
    const unit = mk('div', 'wr-t wr-dk', g, 'top:520px;font-size:64px;font-weight:800'); unit.textContent = 'años';
    const l1 = mk('div', 'wr-t wr-dk', g, 'top:640px;font-size:36px;line-height:1.25'); l1.textContent = `Tu música suena a ${d.age.year}`;
    const l2 = mk('div', 'wr-t wr-dk', g, 'top:720px;font-size:25px;line-height:1.3;font-weight:600'); l2.textContent = 'Estimación: el año promedio de tus canciones + 16.';
    return { name: 'Edad musical', len: 120, el: s, render(lf) {
      const p = spring(lf - 6, { damping: 200 });
      num.textContent = String(Math.round(d.age.age * clamp(p, 0, 1)));
      num.style.opacity = clamp(p * 3, 0, 1); num.style.transform = `scale(${interp(p, [0, 1], [0.8, 1])})`;
      t1.style.opacity = clamp(spring(lf, { damping: 200 }), 0, 1);
      unit.style.opacity = clamp(spring(lf - 20, { damping: 200 }), 0, 1);
      l1.style.opacity = clamp(spring(lf - 36, { damping: 200 }), 0, 1);
      l2.style.opacity = clamp(spring(lf - 52, { damping: 200 }), 0, 1);
      const cp = spring(lf - 10, { damping: 200 });
      circ.style.opacity = clamp(cp, 0, 1); circ.style.transform = `scale(${interp(cp, [0, 1], [0.4, 1])})`;
      updGrad(cgd, lf);
    } };
  }

  function sceneState(stage, d) {
    const s = mk('div', 'wr-scene', stage, 'background:#2f0199');
    const g = mk('div', 'wr-abs', s, 'inset:0');
    const tag = mk('div', 'wr-t', g, 'top:110px;font-size:34px;color:#d5f772;font-weight:800;letter-spacing:.04em'); tag.textContent = 'TU ESTADO SONORO';
    const bin = mk('div', 'wr-abs', g, 'left:0;top:230px;width:720px;height:560px');
    const c1 = esc(d.faces[0]), c2 = esc(d.faces[1] || d.faces[0]);
    const lens = (cx, id, src) => `<circle cx="${cx}" cy="330" r="172" fill="#1e1416" stroke="#d5f772" stroke-width="8"/><image href="${src}" x="${cx - 150}" y="180" width="300" height="300" preserveAspectRatio="xMidYMid slice" clip-path="url(#${id})"/><circle cx="${cx}" cy="330" r="150" fill="none" stroke="rgba(255,255,255,.35)" stroke-width="4"/><path d="M${cx - 85} 270 A110 110 0 0 1 ${cx - 5} 215" stroke="rgba(255,255,255,.65)" stroke-width="10" stroke-linecap="round" fill="none"/>`;
    bin.innerHTML = `<svg viewBox="0 0 720 560" width="720" height="560" xmlns="http://www.w3.org/2000/svg"><defs><clipPath id="wrb1"><circle cx="205" cy="330" r="150"/></clipPath><clipPath id="wrb2"><circle cx="515" cy="330" r="150"/></clipPath></defs><rect x="150" y="60" width="110" height="130" rx="30" fill="#1e1416"/><rect x="460" y="60" width="110" height="130" rx="30" fill="#1e1416"/><rect x="300" y="250" width="120" height="90" fill="#3a2a55"/>${lens(205, 'wrb1', c1)}${lens(515, 'wrb2', c2)}</svg>`;
    const nm = mk('div', 'wr-t', g, 'top:830px;font-size:66px;font-weight:800;line-height:1.05;color:#d5f772'); nm.textContent = d.state.name;
    const ds = mk('div', 'wr-t', g, 'top:950px;font-size:32px;line-height:1.3'); ds.textContent = d.state.desc;
    return { name: 'Estado sonoro', len: 150, el: s, render(lf) {
      tag.style.opacity = clamp(spring(lf, { damping: 200 }), 0, 1);
      const p = spring(lf - 6, { damping: 14, stiffness: 90 });
      bin.style.opacity = clamp(p * 2, 0, 1);
      bin.style.transform = `translateX(${Math.sin(lf / 18) * 12}px) scale(${interp(p, [0, 1], [0.6, 1], false)})`;
      const a = spring(lf - 40, { damping: 200 }), b = spring(lf - 58, { damping: 200 });
      nm.style.opacity = clamp(a, 0, 1); nm.style.transform = `translateY(${interp(a, [0, 1], [30, 0], false)}px)`;
      ds.style.opacity = clamp(b, 0, 1);
    } };
  }

  function sceneQuad(stage, d) {
    const s = mk('div', 'wr-scene', stage, 'background:#d4148e');
    const g = mk('div', 'wr-abs', s, 'inset:0');
    const t = mk('div', 'wr-t', g, 'top:80px;font-size:52px;line-height:1.1'); t.textContent = 'Tu Wrapped en 4';
    const cols = ['#d5f772', '#b2fef5', '#ffffff', '#d5f772'];
    const tiles = d.quad.map((q, i) => {
      const tl = mk('div', 'wr-abs', g, `left:${i % 2 ? 370 : 40}px;top:${i < 2 ? 190 : 650}px;width:310px`);
      const cv = mk('div', 'wr-hit', tl, 'width:310px;height:310px;overflow:hidden;box-shadow:0 0 8px rgba(0,0,0,.6);background:#000'); if (q.play) cv.dataset.play = q.play;
      const im = mk('img', '', cv, 'width:100%;height:100%;object-fit:cover;display:block;pointer-events:none;max-width:none'); im.src = q.cover; im.alt = ''; im.draggable = false;
      const k = mk('div', '', tl, `margin-top:14px;font-size:20px;letter-spacing:.06em;font-weight:800;color:${cols[i]}`); k.textContent = q.k;
      const n = mk('div', '', tl, 'font-size:30px;font-weight:800;line-height:1.15;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis'); n.textContent = q.n;
      return tl;
    });
    return { name: 'Resumen', len: 150, el: s, render(lf) {
      t.style.opacity = clamp(spring(lf, { damping: 200 }), 0, 1);
      tiles.forEach((tl, i) => {
        const p = spring(lf - 10 - i * 12, { damping: 200 });
        tl.style.opacity = clamp(p, 0, 1); tl.style.transform = `translateY(${interp(p, [0, 1], [60, 0], false)}px) scale(${interp(p, [0, 1], [0.85, 1])})`;
      });
    } };
  }

  function sceneEnvelope(stage, d) {
    const s = mk('div', 'wr-scene', stage, 'background:#1e1416');
    const g = mk('div', 'wr-abs', s, 'inset:0');
    const t = mk('div', 'wr-t', g, 'top:80px;font-size:52px;line-height:1.1'); t.textContent = 'Tu sobre de cartas';
    const hint = mk('div', 'wr-t', g, 'top:150px;font-size:26px;font-weight:600;color:#c9bfd6'); hint.textContent = 'Toca una carta para voltearla';
    const COLS = [['#d4148e', '#ffffff'], ['#4e00f9', '#ffffff'], ['#d5f772', '#1e1416'], ['#b2fef5', '#1e1416'], ['#fefefe', '#1e1416']];
    mk('div', '', g, 'position:absolute;left:100px;top:700px;width:520px;height:360px;background:#b98400;border-radius:0 0 26px 26px');
    const clip = mk('div', '', g, 'position:absolute;left:0;top:0;width:720px;height:1280px;clip-path:inset(0 0 220px 0);pointer-events:none');
    const cards = d.cards.map((c, i) => {
      const el = mk('div', 'wr-hit', clip, `position:absolute;left:235px;top:380px;width:250px;height:360px;border-radius:24px;overflow:hidden;box-shadow:0 6px 18px rgba(0,0,0,.5);background:${COLS[i][0]};color:${COLS[i][1]};pointer-events:auto`);
      el.dataset.card = i;
      const front = mk('div', '', el, 'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:130px;font-weight:800;opacity:.9'); front.textContent = '?';
      const back = mk('div', '', el, `position:absolute;inset:0;padding:26px 18px;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;text-align:center;gap:10px;color:#fff;background:linear-gradient(180deg,rgba(0,0,0,.05) 0%,rgba(0,0,0,.35) 45%,rgba(0,0,0,.88) 100%)${c.cover ? `,url("${c.cover}") center/cover` : ''}`);
      const k = mk('div', '', back, 'font-family:"Space Mono",monospace;font-size:17px;letter-spacing:.06em;font-weight:700;opacity:.85'); k.textContent = c.k;
      const b = mk('div', '', back, `text-shadow:0 2px 8px rgba(0,0,0,.7);font-size:${c.big.length > 14 ? 30 : 40}px;font-weight:800;line-height:1.1;word-break:break-word`); b.textContent = c.big;
      const sm = mk('div', '', back, 'font-size:22px;font-weight:700;opacity:.85'); sm.textContent = c.small;
      return { el, front, back };
    });
    const front = mk('div', '', g, 'position:absolute;left:100px;top:790px;width:520px;height:270px;background:#e6b417;border-radius:0 0 26px 26px;z-index:3;display:flex;align-items:center;justify-content:center;color:#1e1416;font-size:34px;font-weight:800;box-shadow:0 8px 22px rgba(0,0,0,.5)'); front.textContent = 'LocalFy Wrapped';
    const flap = mk('div', '', g, 'position:absolute;left:100px;top:700px;width:0;height:0;border-left:260px solid transparent;border-right:260px solid transparent;border-top:190px solid #cf9a0b;transform-origin:50% 0;z-index:4');
    const obj = { name: 'Sobre de cartas', len: 300, el: s, sel: -1, selT: 0, start: 0,
      select(i) { this.sel = i; this.selT = W.t - this.start - (W.playing ? 0 : 20); },
      render(lf) {
        t.style.opacity = clamp(spring(lf, { damping: 200 }), 0, 1);
        hint.style.opacity = clamp(spring(lf - 20, { damping: 200 }), 0, 1);
        const op = clamp(spring(lf - 30, { damping: 200 }), 0, 1);
        flap.style.transform = `perspective(900px) rotateX(${op * 180}deg)`; flap.style.zIndex = lf < 40 ? 4 : 0;
        let cur = -1, curT = 0;
        if (this.sel >= 0) { cur = this.sel; curT = this.selT; } else if (lf >= 90) { cur = clamp(Math.floor((lf - 90) / 36), 0, cards.length - 1); curT = 90 + cur * 36; }
        cards.forEach((c, i) => {
          const ep = clamp(spring(lf - 50 - i * 4, { damping: 200 }), 0, 1);
          let dx = 0, dy = 260, sc = 0.8, z = 1;
          if (lf >= 50) {
            const isCur = i === cur;
            const bigP = isCur ? clamp(spring(lf - curT, { damping: 14, stiffness: 120 }), 0, 1.15) : 0;
            const sx = -280 + i * 140, sy = -220;
            dx = interp(ep, [0, 1], [0, isCur ? 0 : sx], false); dy = interp(ep, [0, 1], [260, isCur ? 40 : sy], false);
            sc = isCur ? interp(bigP, [0, 1], [0.8, 1.3], false) : interp(ep, [0, 1], [0.8, 0.42], false); z = isCur ? 20 : 10 + i;
            if (isCur && ep >= 1) { dx = 0; dy = 40; }
            if (!isCur && cur >= 0 && i < cur) sc = 0.42;
          }
          const fl = i === cur ? clamp((lf - curT) / 14, 0, 1) : 1;
          const showBack = i < cur || (i === cur && fl >= 0.5);
          c.el.style.zIndex = z; c.el.style.opacity = lf < 50 ? 0 : 1;
          c.el.style.transform = `translate(${dx}px,${dy}px) scale(${sc * (i === cur && fl < 1 ? Math.max(0.02, Math.abs(Math.cos(Math.PI * fl))) : 1)}, ${sc})`;
          c.front.style.display = showBack ? 'none' : 'flex'; c.back.style.display = showBack ? 'flex' : 'none';
        });
        clip.style.zIndex = cur >= 0 ? 5 : 1;
      } };
    W.envScene = obj;
    return obj;
  }

  function sceneFinal(stage, d) {
    const s = mk('div', 'wr-scene', stage, 'background:linear-gradient(160deg,#4e00f9,#d4148e)');
    const g = mk('div', 'wr-abs', s, 'inset:0');
    const t = mk('div', 'wr-t', g, 'top:90px;font-size:64px;font-weight:800;color:#d5f772'); t.textContent = `Wrapped ${d.head}`;
    const m = mk('div', 'wr-t', g, 'top:200px;font-size:72px;font-weight:800;line-height:1.05'); m.textContent = `${nf(d.minutes)} minutos`;
    const m2 = mk('div', 'wr-t', g, 'top:295px;font-size:32px;color:#e6dcf3'); m2.textContent = `≈ ${d.hours} horas`;
    const col = (x, title, items) => {
      const w = mk('div', 'wr-abs', g, `left:${x}px;top:410px;width:290px`);
      const k = mk('div', '', w, 'font-size:24px;font-weight:800;color:#d5f772;margin-bottom:14px'); k.textContent = title;
      items.forEach((it, i) => { const r = mk('div', '', w, 'font-size:28px;font-weight:700;line-height:1.2;margin-bottom:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#fff'); r.textContent = `${i + 1}. ${it}`; });
      return w;
    };
    const c1 = col(60, 'CANCIONES TOP', d.final.songs.map((x) => x.title)), c2 = col(380, 'ARTISTAS TOP', d.final.artists);
    const info = mk('div', 'wr-t', g, 'top:700px;font-size:30px;line-height:1.5;font-weight:700');
    info.textContent = [`Hora pico: ${d.hour.str}`, `Racha máxima: ${d.hour.streak} ${d.hour.streak === 1 ? 'día' : 'días'}`, d.age ? `Edad musical: ${d.age.age} años` : '', `Estado sonoro: ${d.state.name}`].filter(Boolean).join('\n');
    info.style.whiteSpace = 'pre-line';
    const btn = (y, label, act, bg, fg) => { const b = mk('button', '', g, `position:absolute;left:100px;top:${y}px;width:520px;height:90px;border-radius:45px;background:${bg};color:${fg};font-size:30px;font-weight:800;font-family:inherit`); b.dataset.act = act; b.textContent = label; return b; };
    const b1 = btn(1010, 'Guardar tarjeta', 'png', '#d5f772', '#1e1416'), b2 = btn(1120, 'Video para historias', 'video', '#ffffff', '#1e1416');
    return { name: 'Tarjeta final', len: 120, el: s, render(lf) {
      [t, m, m2, c1, c2, info, b1, b2].forEach((el, i) => { const p = spring(lf - i * 8, { damping: 200 }); el.style.opacity = clamp(p, 0, 1); el.style.transform = `translateY(${interp(p, [0, 1], [40, 0], false)}px)`; });
    } };
  }


  // ======= Wrapped: port fiel de Wrapped_2026.html (11 escenas), con datos reales y colores del álbum / negro apagado =======
  function buildRefStage(stage, d, raw) {
    const Wd = 720, Hd = 1280, el = mk;
    const root = mk('div', '', stage, 'position:absolute;inset:0'); root.id = 'wr-ref';
    root.style.setProperty('--wr-iri', PAL.iri);
    [['--wr-mid', PAL.mid], ['--wr-deep', PAL.deep], ['--wr-ac2', PAL.ac2], ['--wr-base', PAL.base]].forEach(([k, v]) => root.style.setProperty(k, v));
    const SE = {}; for (let i = 1; i <= 11; i++) { SE['s' + i] = mk('div', 'scene', root); SE['s' + i].id = 's' + i; }
    const $ = (id) => SE[id];
    const g1 = raw.genreRank && raw.genreRank[0] && raw.genreRank[0].name !== 'Sin género' ? raw.genreRank[0].name : '';
    const artists = d.artists5 && d.artists5.length ? d.artists5 : [{ t: d.artist.name, cover: d.artist.cover, play: d.artist.playId }];
    const CONFIG = {
      year: d.head, genresTitle: d.title, ranking: d.rank.map((r) => r.name), songTitle: d.songTitle, songName: raw.topSong.title, songArtist: d.songArtist, brand: 'LOCALFY',
      minutes: raw.minutes, cmp: d.cmp, favGenre: g1 || d.artist.name, genreLabel: g1 ? 'Género top' : 'Artista top',
      topSongs: d.songs.map((x) => ({ n: x.title, a: x.artist, img: x.cover })),
      topArtists: artists.map((a) => ({ n: a.t, img: a.cover })),
      ageYear: d.age ? d.age.year : '', listeningAge: d.age ? d.age.age : 0, topPlaylists: d.playlists.map((p) => ({ n: p.t, img: p.cover })),
      soundStatus: d.state.name, stateDesc: d.state.desc || '',
      l3: d.quad[2].k === 'ÁLBUM #1' ? 'Álbum top' : 'Top', l4: d.quad[3].k === 'PLAYLIST #1' ? 'Playlist top' : 'Género top',
      topSummary: {
        artist: { n: d.quad[0].n, note: `${nf(raw.topArtist.minutes)} min`, img: d.quad[0].cover },
        song: { n: d.quad[1].n, note: `${nf(raw.topSong.plays)} reproducciones`, img: d.quad[1].cover },
        podcast: { n: d.quad[2].n, note: raw.albumTop && raw.albumTop.minutes ? `${nf(raw.albumTop.minutes)} min` : '', img: d.quad[2].cover },
        album: { n: d.quad[3].n, note: (raw.playlistRank && raw.playlistRank[0]) ? `${nf(raw.playlistRank[0].minutes)} min` : '', img: d.quad[3].cover }
      }
    };
    const IMGS = d.faces.slice(0, 4); while (IMGS.length < 4) IMGS.push(d.songCover);

/* ===== Escena 1 (portadas separadas) ===== */
const s1=$('s1');
const bg1=makeGrad(s1,Hd);
const pool1=d.coverPool&&d.coverPool.length?d.coverPool:IMGS, SZ=190, tiles=[];
for(let i=0;i<12;i++){
  const col=i%3,row=Math.floor(i/3);
  const t1=mk('div','wr-tile',s1,`left:${30+col*(SZ+45)}px;top:${120+row*280+(col===1?70:0)}px;width:${SZ}px;height:${SZ}px`);
  t1.dataset.tile=i; const im=mk('img','',t1); im.src=pool1[(i*5+col)%pool1.length]; im.alt=''; im.draggable=false;
  tiles.push({el:t1,col,row,rot:(i%2?1:-1)*(3+(i%4)),bump:0});
}
W.tiles=tiles;
const circle1=el('div','',s1); circle1.id='circle1';
const cg=makeGrad(circle1,Hd);
const card=el('div','',s1); card.id='card';
const cardT=el('h1','',card); cardT.innerHTML=CONFIG.year+'<br>Wrapped';
if(String(CONFIG.year).length>6) cardT.style.fontSize='76px';
function renderS1(f){
  updGrad(bg1,f);
  tiles.forEach((o,i)=>{
    const lf=f-7*i;
    if(lf<0){o.el.style.display='none';return;}
    o.el.style.display='';
    const p=spring(lf,{damping:12,stiffness:120}),cp=clamp(p,0,1);
    const bt=(performance.now()-o.bump)/1000,bump=bt<1.2?Math.exp(-bt*4)*Math.sin(bt*18)*0.12:0;
    const fy=Math.sin((f+i*13)/28)*9,px=(W.mx||0)*(10+o.col*6),py=(W.my||0)*(10+o.row*4);
    o.el.style.opacity=clamp(p*1.4,0,1);
    o.el.style.transform=`translate(${px}px,${fy+py+interp(p,[0,1],[160,0],false)}px) rotate(${o.rot*(1.6-0.6*cp)+bump*40}deg) scale(${interp(p,[0,1],[0.3,1],false)+bump})`;
  });
  const lf1=f-120;
  if(lf1<0){circle1.style.display='none';}else{
    circle1.style.display='';
    const p=spring(lf1,{mass:4,damping:1000});
    circle1.style.transform=`scale(${p})`; circle1.style.opacity=clamp(p,0,1);
    updGrad(cg,lf1);
  }
  const lf2=f-160;
  if(lf2<0){card.style.display='none';}else{
    card.style.display='flex';
    const p=spring(lf2,{damping:200}),tp=spring(lf2-15,{damping:200});
    card.style.transform=`scale(${interp(p,[0,1],[0.7,1])})`;
    card.style.opacity=clamp(p,0,1);
    cardT.style.opacity=clamp(tp,0,1);
  }
}
/* ===== Escena 2 ===== */
const s2=$('s2');
const g2=el('div','abs',s2,'inset:0');
const t2=el('div','t',g2,'top:150px;font-size:50px;line-height:1'); t2.textContent=CONFIG.genresTitle;
const BAR_COLORS=[PAL.ac2,PAL.ac,mixc(PAL.mid,'#ffffff',.3),PAL.base,mixc(PAL.ac,'#ffffff',.45)];
const bars=CONFIG.ranking.map((name,i)=>{
  const rank=i+1;
  const row=el('div','row',g2,`top:${290+i*170}px`);
  const bar=el('div','bar',row); bar.style.background=BAR_COLORS[i];
  const lbl=el('div','lbl',row); lbl.innerHTML='#'+rank+'<br>'+name.replace(/</g,'&lt;');
  return {rank,bar,lbl,end:Wd/2-40*i};
});
function renderS2(lf){
  const mv=spring(lf,{damping:200});
  g2.style.transform=`translateY(${interp(mv,[0,1],[Hd/2-150-50,0],false)}px)`;
  bars.forEach(({rank,bar,lbl,end})=>{
    const op=clamp((lf-(5-rank)*3-10)/12,0,1);
    const wp=spring(lf-60-rank*3,{damping:200});
    bar.style.opacity=op;
    bar.style.width=interp(wp,[0,1],[160,end+100],false)+'px';
    bar.style.marginLeft=interp(wp,[0,1],[Wd/2-80,-60],false)+'px';
    const lp=spring(lf-90-rank*20,{damping:200,mass:0.6});
    lbl.style.opacity=clamp(lp,0,1);
    lbl.style.transform=`translateY(${interp(lp,[0,1],[40,0],false)}px)`;
  });
}

/* ===== Escena 3 ===== */
const s3=$('s3');
const g3=el('div','abs',s3,'inset:0');
const ttl=el('div','t',g3,'top:300px;font-size:50px;white-space:pre-line'); ttl.textContent=CONFIG.songTitle;
const art=el('div','t',g3,'top:1030px;font-size:25px'); art.textContent=CONFIG.songArtist;
const sng=el('div','t',g3,'top:1100px;font-size:40px'); sng.textContent='Tu canción top del año es '+CONFIG.songName+'.';
const circle3=el('div','',g3); circle3.id='circle3';
const g3g=makeGrad(circle3,500);
const cover=el('div','',g3); cover.id='cover';
const cim=el('img','',cover); cim.src=IMGS[3]; cim.alt='';
function renderS3(lf){
  const p=spring(lf,{damping:200});
  const UP=60;
  const up=spring(lf-UP,{damping:200});
  g3.style.transform=`translateY(${interp(up,[0,1],[0,-100],false)}px)`;
  const to=lf<UP?interp(p,[0.9,1],[0,1]):interp(up,[0,1],[1,0]);
  ttl.style.opacity=to;
  art.style.opacity=clamp(spring(lf-UP-43,{mass:0.45}),0,1);
  sng.style.opacity=clamp(spring(lf-UP-15,{mass:0.45}),0,1);
  circle3.style.opacity=clamp(p,0,1);
  circle3.style.transform=`scale(${interp(p,[0,1],[4,1],false)})`;
  updGrad(g3g,lf);
  cover.style.opacity=interp(p,[0.7,1],[0,1]);
  cover.style.transform=`scale(${interp(p,[0.6,1],[0.7,1])})`;
}

/* ===== Utilidades de las tarjetas nuevas ===== */
const SAL=PAL.ac, LAV=PAL.ac2, LIME=mixc(PAL.ac,'#ffffff',.3);
const esc=x=>String(x).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
const fmtN=n=>String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g,',');
const up=(e,q,d=30)=>{e.style.opacity=clamp(q,0,1);e.style.transform=`translateY(${interp(q,[0,1],[d,0],false)}px)`;};
const SNG=CONFIG.topSongs.slice(0,5), ART=CONFIG.topArtists.map(a=>typeof a==='string'?{n:a}:a).slice(0,5);
const imgOf=(o,i)=>o.img||IMGS[i%IMGS.length];
const setImg=(e,src)=>{e.style.backgroundImage=`url("${src}")`;e.style.backgroundSize='cover';e.style.backgroundPosition='center';};
function iri(parent,h){ /* mancha tornasolada que gira, difuminada hacia abajo */
  const w=el('div','abs',parent,`left:0;top:0;width:100%;height:${h}px;overflow:hidden;-webkit-mask-image:linear-gradient(#000 45%,transparent);mask-image:linear-gradient(#000 45%,transparent)`);
  return el('div','iri',w);
}
const updIri=(b,f)=>{b.style.transform=`translate(-50%,-50%) rotate(${f*.9}deg) scale(${1+.06*Math.sin(f/20)})`;};
function foot(p,col){
  const f=el('div','abs',p,'left:0;bottom:0;width:100%;height:100px;display:flex;align-items:center;justify-content:space-between;padding:0 40px');
  f.innerHTML=`<svg width="58" height="58" viewBox="0 0 60 60"><circle cx="30" cy="30" r="30" fill="${col}"/><path d="M14 22q16-5 32 3M16 31q14-4 27 3M18 39q11-3 22 2" stroke="#121212" stroke-width="4" fill="none" stroke-linecap="round"/></svg><div class="dsp" style="font-size:26px;color:${col};letter-spacing:1px">${esc(CONFIG.brand)} WRAPPED</div>`;
}
const dd=Math.floor(CONFIG.minutes/1440), hh=Math.floor(CONFIG.minutes%1440/60);

/* ===== Escena 4: minutos escuchados ===== */
const s4=$('s4'); s4.style.background='#121212';
const i4=iri(s4,680);
const t4a=el('div','t dsp',s4,`top:620px;font-size:48px;color:${LIME};text-shadow:none`); t4a.textContent='Mis minutos escuchados';
const num4=el('div','t dsp',s4,`top:710px;font-size:170px;line-height:1;padding:0;white-space:nowrap;color:${LIME};text-shadow:none;font-variant-numeric:tabular-nums`);
const t4c=el('div','t',s4,'top:950px;font-size:32px;line-height:1.45;color:#e9e4f5;text-shadow:none');
t4c.innerHTML=`Eso son <b>${dd} días</b> y <b>${hh} horas</b> de música.<br><span style="opacity:.75">${esc(CONFIG.cmp)}</span>`;
foot(s4,LIME);
function renderS4(lf){
  updIri(i4,lf);
  up(t4a,spring(lf-5,{damping:200}),30);
  num4.textContent=fmtN(CONFIG.minutes*spring(lf-15,{damping:200,mass:1.5}));
  num4.style.opacity=clamp(spring(lf-10,{damping:200}),0,1);
  up(t4c,spring(lf-50,{damping:200}),20);
}

/* ===== Escena 5: sobre de cartas + top 5 artistas ===== */
const s5=$('s5'); s5.style.background=`radial-gradient(circle at 15% 100%,${PAL.mid},transparent 55%),${PAL.base}`;
const t5=el('div','t dsp',s5,`top:80px;font-size:52px;color:${LAV};text-shadow:none`); t5.textContent='Mis artistas top';
const pan5=el('div','',s5,'position:absolute;left:40px;top:170px;width:640px;height:660px;border-radius:40px;background:linear-gradient(160deg,rgba(255,255,255,.10),rgba(255,255,255,.03));border:1px solid rgba(255,255,255,.2)');
const C5=[[30,30,280],[370,90,230],[40,370,170],[240,410,150],[440,470,120]];
const circ5=C5.map(([x,y,d],i)=>{
  const c=el('div','',pan5,`position:absolute;left:${x}px;top:${y}px;width:${d}px;height:${d}px;border-radius:50%;border:4px solid rgba(255,255,255,.65);box-shadow:0 8px 24px rgba(0,0,0,.4)`);
  setImg(c,imgOf(ART[i]||{},i)); return c;
});
const list5=ART.map((a,i)=>{
  const r=el('div','abs ell',s5,`left:80px;width:560px;top:${860+i*54}px;font-size:34px;color:${LAV}`);
  r.innerHTML=`<span style="opacity:.7;margin-right:18px">${i+1}</span><b class="dsp">${esc(a.n)}</b>`; return r;
});
const pk=el('div','',s5); pk.id='pack'; pk.style.backgroundImage=`linear-gradient(120deg,${PAL.ac},${PAL.ac2},${mixc(PAL.ac,'#ffffff',.5)},${PAL.ac2},${PAL.ac},${PAL.ac2})`;
pk.innerHTML=`<h2>Tus 5 artistas top</h2><div class="v">${esc(CONFIG.year)} WRAPPED</div><div class="b">PACK DE CARTAS</div><div class="n">#1-5</div>`;
const cap5=el('div','t',s5,'top:1050px;font-size:30px;color:#cfc8ff;text-shadow:none'); cap5.textContent='*crinkle crinkle*';
foot(s5,LAV);
function renderS5(lf){
  const q=clamp((lf-52)/22,0,1);
  pk.style.display=q>=1?'none':'';
  pk.style.backgroundPosition=`${(lf*3)%300}% 50%`;
  pk.style.transform=`translateY(${-q*140}px) rotate(${Math.sin(lf/8)*2*(1-q)-q*8}deg) scale(${1+q*.4})`;
  pk.style.opacity=1-q; cap5.style.opacity=(1-q)*.9;
  up(t5,spring(lf-62,{damping:200}),-30);
  const p=spring(lf-64,{damping:200}); pan5.style.opacity=clamp(p,0,1); pan5.style.transform=`scale(${interp(p,[0,1],[.9,1],false)})`;
  circ5.forEach((c,i)=>{const z=spring(lf-72-i*8,{damping:12,stiffness:120});c.style.opacity=clamp(z*2,0,1);c.style.transform=`scale(${clamp(z,0,1.25)})`;});
  list5.forEach((r,i)=>up(r,spring(lf-100-i*8,{damping:200,mass:.7}),20));
}

/* ===== Escena 6: top 5 canciones ===== */
const s6=$('s6'); s6.style.background='#141414';
const i6=iri(s6,600);
const t6=el('div','t dsp',s6,`top:540px;font-size:56px;color:${SAL};text-shadow:none`); t6.textContent='Mis canciones top';
const rows6=SNG.map((x,i)=>{
  const r=el('div','abs',s6,`left:60px;top:${650+i*104}px;width:600px;height:88px;display:flex;align-items:center;gap:22px;color:${SAL}`);
  r.innerHTML=`<span class="dsp" style="width:30px;font-size:36px;opacity:.8">${i+1}</span><div class="cv" style="width:88px;height:88px;flex:none;box-shadow:0 4px 14px rgba(0,0,0,.5)"></div><div style="min-width:0;flex:1"><b class="dsp ell" style="display:block;font-size:34px;line-height:1.2">${esc(x.n)}</b><span class="ell" style="display:block;font-size:24px;opacity:.85">${esc(x.a)}</span></div>`;
  setImg(r.querySelector('.cv'),imgOf(x,i)); return r;
});
foot(s6,SAL);
function renderS6(lf){
  updIri(i6,lf); up(t6,spring(lf-5,{damping:200}),30);
  rows6.forEach((r,i)=>up(r,spring(lf-20-i*9,{damping:200,mass:.7}),40));
}

/* ===== Escena 7: tarjeta final ===== */
const s7=$('s7'); s7.style.background='#121212';
const i7=iri(s7,780);
const cv7=el('div','',s7,'position:absolute;left:150px;top:90px;width:420px;height:420px;box-shadow:0 20px 50px rgba(0,0,0,.55)');
setImg(cv7,imgOf(SNG[0]||{},3));
const mkL=(txt,x,y)=>{const e=el('div','abs',s7,`left:${x}px;top:${y}px;font-size:24px;color:#e9e4f5`); e.textContent=txt; return e;};
const hd7=[mkL('Artistas top',40,640),mkL('Canciones top',380,640)];
const it7=[];
ART.forEach((a,i)=>{const e=el('div','abs ell',s7,`left:40px;width:310px;top:${688+i*46}px;font-size:28px;color:${SAL}`);e.innerHTML=`<span style="margin-right:12px">${i+1}</span><b class="dsp">${esc(a.n)}</b>`;it7.push(e);});
SNG.forEach((a,i)=>{const e=el('div','abs ell',s7,`left:380px;width:300px;top:${688+i*46}px;font-size:28px;color:${SAL}`);e.innerHTML=`<span style="margin-right:12px">${i+1}</span><b class="dsp">${esc(a.n)}</b>`;it7.push(e);});
const ml7=mkL('Minutos escuchados',40,960), gl7=mkL(CONFIG.genreLabel,380,960);
const mn7=el('div','abs dsp',s7,`left:40px;top:1000px;font-size:80px;line-height:1;color:${SAL};font-variant-numeric:tabular-nums`);
const gn7=el('div','abs dsp ell',s7,`left:380px;top:1012px;width:310px;font-size:54px;line-height:1.1;color:${SAL}`); gn7.textContent=CONFIG.favGenre;
foot(s7,SAL);
function renderS7(lf){
  updIri(i7,lf);
  const p=spring(lf,{damping:14,stiffness:90});
  cv7.style.opacity=clamp(p*2,0,1); cv7.style.transform=`scale(${clamp(interp(p,[0,1],[.6,1],false),0,1.15)}) rotate(${interp(p,[0,1],[-14,-3],false)}deg)`;
  hd7.forEach((e,i)=>up(e,spring(lf-30-i*6,{damping:200}),20));
  it7.forEach((e,i)=>up(e,spring(lf-38-(i%5)*6-(i>=5?4:0),{damping:200,mass:.7}),20));
  [ml7,gl7].forEach((e,i)=>up(e,spring(lf-80-i*6,{damping:200}),20));
  mn7.textContent=fmtN(CONFIG.minutes*spring(lf-84,{damping:200,mass:1.5})); up(mn7,spring(lf-84,{damping:200}),20);
  up(gn7,spring(lf-90,{damping:200}),20);
}

/* ===== Escena 8: edad musical ===== */
const s8=$('s8'); s8.style.background='#121212';
const i8=iri(s8,620); 
const t8=el('div','t dsp',s8,`top:420px;font-size:56px;color:${LAV};text-shadow:none`); t8.textContent='Mi edad musical';
const n8=el('div','t dsp',s8,`top:490px;font-size:430px;line-height:1.05;padding:0;white-space:nowrap;color:${LAV};text-shadow:none;font-variant-numeric:tabular-nums`);
const c8=el('div','t',s8,`top:1000px;font-size:32px;line-height:1.45;color:#d9d2f5;text-shadow:none`);
c8.innerHTML=`Tu música promedio es de <b>${CONFIG.ageYear}</b>.<br>Esa es tu edad musical.`;
foot(s8,LAV);
function renderS8(lf){
  updIri(i8,lf); up(t8,spring(lf-5,{damping:200}),30);
  const p=spring(lf-14,{damping:200,mass:1.4});
  n8.textContent=Math.round(CONFIG.listeningAge*p);
  n8.style.opacity=clamp(spring(lf-10,{damping:200}),0,1);
  n8.style.transform=`scale(${interp(p,[0,1],[.85,1],false)})`;
  up(c8,spring(lf-50,{damping:200}),20);
}

/* ===== Escena 9: playlists top ===== */
const s9=$('s9'); s9.style.background='#121212';
const i9=iri(s9,760);
const PL=CONFIG.topPlaylists.map(a=>typeof a==='string'?{n:a}:a).slice(0,5);
const sq9=[[400,120,130,6],[80,320,120,-5],[470,320,120,4]].map(([x,y,d,r],i)=>{
  const c=el('div','',s9,`position:absolute;left:${x}px;top:${y}px;width:${d}px;height:${d}px;box-shadow:0 8px 24px rgba(0,0,0,.45);filter:brightness(.7)`);
  setImg(c,imgOf(PL[i+1]||{},i+1)); c._r=r; return c;
});
const big9=el('div','',s9,'position:absolute;left:190px;top:150px;width:340px;height:340px;box-shadow:0 20px 50px rgba(0,0,0,.55)');
setImg(big9,imgOf(PL[0]||{},0));
const t9=el('div','t dsp',s9,`top:640px;font-size:44px;color:${SAL};text-shadow:none`); t9.textContent='Mis playlists top';
const f9=el('div','t dsp ell',s9,`top:710px;font-size:84px;line-height:1.1;color:${LIME};text-shadow:none`); f9.textContent=PL[0]?PL[0].n:'';
const l9=PL.slice(1).map((a,i)=>{
  const e=el('div','t dsp ell',s9,`top:${850+i*58}px;font-size:36px;color:${LIME};text-shadow:none;padding:0 70px`);
  e.innerHTML=`<span style="opacity:.8;margin-right:14px">${i+2}</span>${esc(a.n)}`; return e;
});
foot(s9,LIME);
function renderS9(lf){
  updIri(i9,lf);
  const p=spring(lf-4,{damping:14,stiffness:90});
  big9.style.opacity=clamp(p*2,0,1); big9.style.transform=`scale(${clamp(interp(p,[0,1],[.6,1],false),0,1.12)}) rotate(${interp(p,[0,1],[-10,0],false)}deg)`;
  sq9.forEach((c,i)=>{const z=spring(lf-14-i*7,{damping:12,stiffness:110});c.style.opacity=clamp(z*2,0,1);c.style.transform=`scale(${clamp(z,0,1.2)}) rotate(${c._r}deg)`;});
  up(t9,spring(lf-34,{damping:200}),20); up(f9,spring(lf-42,{damping:200}),24);
  l9.forEach((e,i)=>up(e,spring(lf-58-i*7,{damping:200,mass:.7}),20));
}

/* ===== Escena 10: estado sonoro ===== */
const s10=$('s10'); s10.style.background=`radial-gradient(circle at 0% 100%,${PAL.mid} 0,transparent 50%),radial-gradient(circle at 100% 0%,${PAL.deep} 0,transparent 45%),${PAL.base}`;
const k10=el('div','t dsp',s10,`top:110px;font-size:40px;color:${LAV};text-shadow:none`); k10.textContent='Mi estado sonoro';
const st10=el('div','t dsp',s10,`top:170px;font-size:104px;line-height:1.1;color:${LAV};text-shadow:none`); st10.textContent=CONFIG.soundStatus;
const bin=el('div','abs',s10,'left:110px;top:360px;width:500px;height:430px');
bin.innerHTML=`<svg viewBox="0 0 400 344" width="500" height="430">
<defs>
<linearGradient id="bgA" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffb08a"/><stop offset=".45" stop-color="#ff5fa2"/><stop offset="1" stop-color="#8b5bff"/></linearGradient>
<linearGradient id="bgB" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd0b0"/><stop offset="1" stop-color="#d4478a"/></linearGradient>
<linearGradient id="bgH" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#d5f772"/><stop offset=".5" stop-color="#ff9b8a"/><stop offset="1" stop-color="#8aa0ff"/></linearGradient>
</defs>
<rect x="52" y="14" width="96" height="40" rx="14" fill="url(#bgB)"/><rect x="252" y="14" width="96" height="40" rx="14" fill="url(#bgB)"/>
<rect x="28" y="44" width="144" height="236" rx="34" fill="url(#bgA)"/><rect x="228" y="44" width="144" height="236" rx="34" fill="url(#bgA)"/>
<path d="M44 110h112M44 140h112M244 110h112M244 140h112" stroke="rgba(255,255,255,.35)" stroke-width="5" stroke-linecap="round"/>
<rect x="160" y="120" width="80" height="64" rx="18" fill="url(#bgB)"/>
<path d="M200 170c-20-14-22-30-10-33 6-1 10 3 10 8 0-5 4-9 10-8 12 3 10 19-10 33z" fill="#ffe3ee" opacity=".95"/>
<ellipse cx="100" cy="282" rx="82" ry="44" fill="#2a0e2a"/><ellipse cx="300" cy="282" rx="82" ry="44" fill="#2a0e2a"/>
<path d="M100 314C58 288 60 252 84 254c9 1 14 8 16 14 2-6 7-13 16-14 24-2 26 34-16 60z" fill="#120614" stroke="url(#bgH)" stroke-width="5"/>
<path d="M300 314c-42-26-40-62-16-60 9 1 14 8 16 14 2-6 7-13 16-14 24-2 26 34-16 60z" fill="#120614" stroke="url(#bgH)" stroke-width="5"/>
</svg>`;
const d10=el('div','t',s10,'top:880px;font-size:32px;line-height:1.5;color:#d9d2f5;text-shadow:none;padding:0 70px');
d10.textContent=CONFIG.stateDesc;
foot(s10,LAV);
function renderS10(lf){
  up(k10,spring(lf-4,{damping:200}),20); up(st10,spring(lf-12,{damping:200}),24);
  const p=spring(lf-20,{damping:13,stiffness:90});
  bin.style.opacity=clamp(p*2,0,1); bin.style.transform=`translateY(${Math.sin(lf/14)*8}px) scale(${clamp(interp(p,[0,1],[.6,1],false),0,1.1)}) rotate(${interp(p,[0,1],[-8,0],false)+Math.sin(lf/18)*1.5}deg)`;
  up(d10,spring(lf-60,{damping:200}),20);
}

/* ===== Escena 11: resumen con 4 portadas ===== */
const s11=$('s11'); s11.style.background='#121212';
const i11=iri(s11,720); 
const TS=CONFIG.topSummary;
const sq11=[[170,60,270],[440,130,210],[50,250,220],[290,340,260]].map(([x,y,d],i)=>{
  const c=el('div','',s11,`position:absolute;left:${x}px;top:${y}px;width:${d}px;height:${d}px;box-shadow:0 10px 30px rgba(0,0,0,.45)`);
  setImg(c,imgOf([TS.artist,TS.song,TS.podcast,TS.album][i]||{},i+1)); return c;
});
const G11=[['Artista top',TS.artist,40,730],['Canción top',TS.song,380,730],[CONFIG.l3,TS.podcast,40,900],[CONFIG.l4,TS.album,380,900]];
const g11=G11.map(([lab,o,x,y])=>{
  const e=el('div','abs',s11,`left:${x}px;top:${y}px;width:300px;color:${LAV}`);
  e.innerHTML=`<div style="font-size:22px;color:#e9e4f5">${lab}</div><div class="dsp ell" style="font-size:44px;line-height:1.15">${esc(o.n)}</div><div style="font-size:24px;color:#d9d2f5">${esc(o.note)}</div>`; return e;
});
foot(s11,LAV);
function renderS11(lf){
  updIri(i11,lf);
  sq11.forEach((c,i)=>{const z=spring(lf-4-i*8,{damping:13,stiffness:100});c.style.opacity=clamp(z*2,0,1);c.style.transform=`scale(${clamp(z,0,1.15)}) rotate(${[-3,4,-5,3][i]}deg)`;});
  g11.forEach((e,i)=>up(e,spring(lf-44-i*7,{damping:200,mass:.7}),20));
}


    // portadas tocables (reproducen la canción)
    try {
      rows6.forEach((r, i) => { const c = r.querySelector('.cv'); if (c && d.songs[i] && d.songs[i].id) { c.dataset.play = d.songs[i].id; c.dataset.t = d.songs[i].title; c.dataset.a = d.songs[i].artist; } });
      circ5.forEach((c, i) => { if (artists[i] && artists[i].play) c.dataset.play = artists[i].play; });
      if (d.topId) cv7.dataset.play = d.topId;
    } catch (e) { /* ignorar */ }
    const SCs = [['open', s1, renderS1, 210, 'Apertura'], ['rank', s2, renderS2, 210, 'Ranking'], ['song', s3, renderS3, 150, 'Canción #1'], ['min', s4, renderS4, 150, 'Minutos'],
      d.age && ['age', s8, renderS8, 150, 'Edad musical'], ['art5', s5, renderS5, 240, 'Artistas'], d.songs.length && ['top5', s6, renderS6, 180, 'Canciones'],
      d.playlists.length && ['pl', s9, renderS9, 180, 'Playlists'], ['state', s10, renderS10, 180, 'Estado sonoro'], ['quad', s11, renderS11, 150, 'Resumen'], ['final', s7, renderS7, 240, 'Tarjeta final']].filter(Boolean);
    let acc = 0; SCENES = [];
    const list = SCs.map(([k, e, fn, len, nm]) => { const o = { k, el: e, fn, len, nm, a: acc }; SCENES.push(acc); acc += len; o.b = acc; return o; });
    TOTAL = acc; SCENE_NAMES = list.map((o) => o.nm); SCENE_KEYS = list.map((o) => o.k); W.envScene = null;
    const TR = 22;
    return function render(f) {
      const idx = f >= TOTAL ? list.length - 1 : Math.max(0, list.findIndex((s) => f >= s.a && f < s.b));
      const lf = Math.min(f, TOTAL) - list[idx].a;
      list.forEach((s, j) => {
        const prev = j === idx - 1 && idx >= 3 && lf < TR;
        s.el.style.display = (j === idx || prev) ? '' : 'none'; s.el.style.clipPath = '';
        if (prev) s.fn(s.b - s.a);
      });
      if (idx >= 3 && lf < TR) { const t = lf / TR; list[idx].el.style.clipPath = `circle(${(1 - Math.pow(1 - t, 3)) * 1100}px at 50% 50%)`; }
      list[idx].fn(lf);
    };
  }

  // Arma las escenas disponibles (si faltan datos de un periodo viejo, se omite esa escena)
  function buildStage(stage, d, raw) {
    W.envScene = null;
    try { return buildRefStage(stage, d, raw); } catch (err) { try { console.error('Wrapped (port):', err); } catch (e2) { /* ignorar */ } stage.innerHTML = ''; }
    const L = [['open', sceneOpen(stage, d)], ['min', sceneMinutes(stage, d)], ['rank', sceneRanking(stage, d)]];
    if (d.songs.length) L.push(['top5', sceneTop5(stage, d)]);
    if (d.artists5.length) L.push(['art5', sceneList(stage, { name: 'Artistas', bg: '#4e00f9', title: 'Tus artistas top', rows: d.artists5, round: true, rk: ['#d5f772', '#b2fef5', '#ffffff', '#d5f772', '#b2fef5'] })]);
    L.push(['artist', sceneArtist(stage, d)]);
    if (d.playlists.length) L.push(['pl', sceneList(stage, { name: 'Playlists', bg: '#d4148e', title: 'Tus playlists top', rows: d.playlists, round: false, rk: ['#ffffff', '#d5f772', '#b2fef5', '#ffffff', '#d5f772'] })]);
    if (d.age) L.push(['age', sceneAge(stage, d)]);
    if (d.hour.dist.length === 24) L.push(['hours', sceneHours(stage, d)]);
    L.push(['state', sceneState(stage, d)], ['song', sceneSong(stage, d)], ['quad', sceneQuad(stage, d)], ['env', sceneEnvelope(stage, d)], ['final', sceneFinal(stage, d)]);
    const list = L.map((x) => x[1]);
    SCENES = []; let acc = 0;
    for (const sc of list) { SCENES.push(acc); acc += sc.len; sc.start = SCENES[SCENES.length - 1]; }
    TOTAL = acc; SCENE_NAMES = list.map((x) => x.name); SCENE_KEYS = L.map((x) => x[0]);
    recolor(stage);
    return function render(f) {
      let k = list.length - 1; while (k > 0 && f < list[k].start) k--;
      list.forEach((sc, i) => { sc.el.style.display = i === k ? '' : 'none'; });
      list[k].render(f - list[k].start);
    };
  }

  // Minutos del periodo anterior del mismo tipo (para comparar)
  function prevMinutes(p) {
    try {
      const list = allPeriods(Date.now()).filter((x) => x.kind === p.kind).sort((a, b) => a.start - b.start);
      const i = list.findIndex((x) => x.key === p.key);
      if (i <= 0) return 0;
      const q = list[i - 1];
      if (q.end < (S.logStart || 0)) return 0;
      const st = S.wrapped[q.key] || compute(q);
      return st ? st.minutes : 0;
    } catch { return 0; }
  }

  const W = { open: false, p: null, s: null, raw: null, theme: 0, preview: false, keyFn: null, resizeFn: null, visFn: null,
    t: 0, playing: true, last: 0, raf: 0, render: null, rowOpen: -1, d: null, sharing: false };
  let SCENE_KEYS = [];

  const sceneOf = (f) => { let k = SCENES.length - 1; while (k > 0 && f < SCENES[k]) k--; return k; };
  const ICON_PAUSE = '<rect x="3" y="2" width="4" height="12"/><rect x="9" y="2" width="4" height="12"/>';
  const ICON_PLAY = '<path d="M4 2l10 6-10 6z"/>';
  const fmtT = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');

  function draw() {
    if (!W.open || !W.render) return;
    W.render(W.t);
    const seek = document.getElementById('wr-seek'), time = document.getElementById('wr-time');
    if (seek) seek.value = W.t;
    if (time) time.textContent = fmtT(W.t / FPS) + ' / ' + fmtT(TOTAL / FPS);
    const sc = sceneOf(W.t);
    document.querySelectorAll('#wrapped .wr-chip').forEach((b, i) => {
      b.classList.toggle('on', i === sc);
      const len = (SCENES[i + 1] === undefined ? TOTAL : SCENES[i + 1]) - SCENES[i];
      const fl = b.firstChild; if (fl) fl.style.width = (i < sc ? 100 : i === sc ? clamp(((W.t - SCENES[i]) / len) * 100, 0, 100) : 0) + '%';
    });
  }
  function syncUI() {
    const i = document.getElementById('wr-ppi'), b = document.getElementById('wr-pp');
    if (i) i.innerHTML = W.playing ? ICON_PAUSE : ICON_PLAY;
    if (b) b.setAttribute('aria-label', W.playing ? 'Pausar' : 'Reproducir');
    const root = document.getElementById('wrapped'); if (root) root.classList.toggle('is-ended', !W.playing && W.t >= TOTAL);
    musicSync();
  }
  function frameLoop(now) {
    W.raf = 0; if (!W.open) return;
    const dt = Math.min(0.1, Math.max(0, (now - W.last) / 1000)); W.last = now;
    if (W.playing) { W.t += dt * FPS; if (W.t >= TOTAL) { W.t = TOTAL; W.playing = false; syncUI(); } }
    draw();
    if (W.playing && !document.hidden) W.raf = requestAnimationFrame(frameLoop);
  }
  function kick() { if (W.open && !W.raf) { W.last = performance.now(); W.raf = requestAnimationFrame(frameLoop); } }
  function togglePause() { if (W.t >= TOTAL - 0.5) { W.t = 0; W.playing = true; } else W.playing = !W.playing; syncUI(); draw(); kick(); }
  function replay() { W.t = 0; W.playing = true; W.rowOpen = -1; syncUI(); draw(); kick(); }
  function goScene(i) { W.t = SCENES[clamp(i, 0, SCENES.length - 1)]; W.playing = true; W.rowOpen = -1; syncUI(); draw(); kick(); }
  function nextScene() { const i = sceneOf(W.t); if (i < SCENES.length - 1) goScene(i + 1); else { W.t = TOTAL; W.playing = false; syncUI(); draw(); } }
  function prevScene() { const i = sceneOf(W.t); if (W.t - SCENES[i] > 45) goScene(i); else goScene(Math.max(0, i - 1)); }
  function seekTo(f) { W.t = clamp(f, 0, TOTAL); W.playing = false; syncUI(); draw(); }

  function playById(id, title, artist) {
    const t = findTrack(id, title, artist);
    if (t && typeof playTracks === 'function') { musicKill(); playTracks([t], 0); toast('Reproduciendo ' + t.title); }
    else toast('Esa canción ya no está en tu biblioteca');
  }
  function ripple(e) {
    try {
      const fr = document.getElementById('wr-frame'), r = fr.getBoundingClientRect();
      const d = document.createElement('div'); d.className = 'wr-rip'; d.style.left = (e.clientX - r.left) + 'px'; d.style.top = (e.clientY - r.top) + 'px';
      fr.appendChild(d); setTimeout(() => d.remove(), 700); if (navigator.vibrate) navigator.vibrate(8);
    } catch { /* ignorar */ }
  }
  function tapAt(e) {
    if (e.target.closest && e.target.closest('[data-act]')) return;   // los botones dentro de la escena los maneja onClick
    ripple(e);
    const tl = e.target.closest && e.target.closest('[data-tile]');
    if (tl && W.tiles && W.tiles[+tl.dataset.tile]) { W.tiles[+tl.dataset.tile].bump = performance.now(); draw(); return; }
    const hit = e.target.closest && e.target.closest('[data-row],[data-play],[data-card]');
    if (hit && hit.dataset.card != null) { if (W.envScene) { W.envScene.select(Number(hit.dataset.card)); draw(); } return; }
    if (hit && hit.dataset.row != null) { const i = Number(hit.dataset.row); W.rowOpen = W.rowOpen === i ? -1 : i; draw(); return; }
    if (hit) { playById(hit.dataset.play, hit.dataset.t, hit.dataset.a); return; }
    const r = document.getElementById('wr-frame').getBoundingClientRect();
    const fx = (e.clientX - r.left) / r.width;
    if (fx < 0.3) prevScene(); else if (fx > 0.7) nextScene();
  }
  function bindFrame(frame) {
    let pd = null, holdT = 0;
    const release = () => { clearTimeout(holdT); if (pd && pd.paused) { W.playing = true; syncUI(); kick(); } pd = null; };
    frame.addEventListener('pointerdown', (e) => {
      pd = { x: e.clientX, y: e.clientY, held: false, paused: false };
      const me = pd;
      holdT = setTimeout(() => { if (pd === me) { me.held = true; if (W.playing) { W.playing = false; me.paused = true; syncUI(); } } }, 380);
    });
    frame.addEventListener('pointerup', (e) => {
      if (!pd) return;
      clearTimeout(holdT);
      const d = pd, dx = e.clientX - d.x, dy = e.clientY - d.y; pd = null;
      if (d.held) { if (d.paused) { W.playing = true; syncUI(); kick(); } return; }
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) { if (dx < 0) nextScene(); else prevScene(); return; }
      tapAt(e);
    });
    frame.addEventListener('pointermove', (e) => { const r = frame.getBoundingClientRect(); W.mx = ((e.clientX - r.left) / r.width - 0.5) * 2; W.my = ((e.clientY - r.top) / r.height - 0.5) * 2; if (!W.playing) draw(); });
    frame.addEventListener('pointercancel', release);
    frame.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  function fit() {
    const root = document.getElementById('wrapped'); if (!root) return;
    const frame = $('#wr-frame'), stage = $('#wr-stage'); if (!frame || !stage) return;
    const cs = getComputedStyle(root), gap = parseFloat(cs.rowGap) || 10;
    const parts = [...root.children].filter((c) => c !== frame);
    const used = parts.reduce((s, c) => s + c.offsetHeight, 0) + gap * parts.length;
    const aw = root.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const ah = root.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - used;
    const sc = Math.max(0.1, Math.min(aw / SW, ah / SH));
    stage.style.transform = `scale(${sc})`;
    frame.style.width = SW * sc + 'px'; frame.style.height = SH * sc + 'px';
    root.style.setProperty('--fw', SW * sc + 'px');
  }

  // ---------- Tarjeta PNG ----------
  async function exportPng() {
    const s = W.raw; const v = evaluateVariations(s); const th = CARD_THEMES[W.theme];
    try { await Promise.all([document.fonts.load('800 40px "Plus Jakarta Sans"'), document.fonts.load('700 26px "Space Mono"')]); } catch { /* usa la fuente por defecto */ }
    const SANS = '"Plus Jakarta Sans", "Segoe UI", sans-serif', MONO = '"Space Mono", Consolas, monospace';
    const canvas = document.createElement('canvas'); canvas.width = 1080; canvas.height = 1350;
    const ctx = canvas.getContext('2d');
    const fit = (text, maxW) => { let t = String(text); if (ctx.measureText(t).width <= maxW) return t; while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1); return t + '…'; };
    const grad = ctx.createLinearGradient(0, 0, 1080, 1350);
    grad.addColorStop(0, th.c1); grad.addColorStop(0.48, th.c2); grad.addColorStop(1, th.c3);
    ctx.fillStyle = grad; ctx.fillRect(0, 0, 1080, 1350);
    ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 4; ctx.strokeRect(48, 48, 984, 1254);
    ctx.fillStyle = '#fff'; ctx.font = `800 42px ${SANS}`; ctx.fillText('LocalFy', 90, 135);
    ctx.textAlign = 'right'; ctx.font = `700 26px ${MONO}`; ctx.fillText(s.period, 990, 132); ctx.textAlign = 'left';
    ctx.font = `800 62px ${SANS}`; ctx.fillText('MI WRAPPED', 90, 240);
    ctx.font = `700 24px ${MONO}`; ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.fillText('CANCIÓN #1', 90, 350);
    ctx.fillStyle = '#fff'; ctx.font = `800 46px ${SANS}`; ctx.fillText(fit(s.topSong.title, 900), 90, 415);
    ctx.font = `700 30px ${SANS}`; ctx.fillStyle = th.accent; ctx.fillText(fit(`${s.topSong.artist} · ${s.topSong.plays} reproducciones`, 900), 90, 465);
    ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.font = `700 24px ${MONO}`; ctx.fillText('ARTISTA #1', 90, 565);
    ctx.fillStyle = '#fff'; ctx.font = `800 44px ${SANS}`; ctx.fillText(fit(s.topArtist.name, 900), 90, 625);
    ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(90, 760, 900, 380);
    ctx.strokeStyle = 'rgba(255,255,255,0.2)'; ctx.lineWidth = 2; ctx.strokeRect(90, 760, 900, 380);
    ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.font = `700 24px ${MONO}`; ctx.fillText('MINUTOS ESCUCHADOS', 140, 840); ctx.fillText('RITMO DIARIO', 580, 840);
    ctx.fillStyle = '#fff'; ctx.font = `800 72px ${SANS}`; ctx.fillText(nf(s.minutes), 140, 930);
    ctx.font = `800 38px ${SANS}`; ctx.fillText(fit(v.timeOfDayMode, 380), 580, 920);
    ctx.fillStyle = th.accent; ctx.font = `700 28px ${MONO}`;
    ctx.fillText(fit(`RACHA MÁXIMA: ${s.streakDays} DÍAS · GÉNERO: ${s.genres[0].name.toUpperCase()}`, 800), 140, 1060);
    ctx.fillStyle = 'rgba(255,255,255,0.65)'; ctx.font = `22px ${MONO}`; ctx.fillText('LocalFy · Historial local sin conexión', 90, 1255);
    const link = document.createElement('a');
    link.download = `LocalFy_Wrapped_${s.key}.png`; link.href = canvas.toDataURL('image/png');
    document.body.appendChild(link); link.click(); link.remove();
    toast('Tarjeta PNG lista para guardar');
  }

  // ============================================================
  //  6b. Fase 2: música de fondo, compartir escena y comparar con amigos
  // ============================================================
  // ---------- Música de fondo (un <audio> aparte: no toca tu cola ni cuenta como escucha) ----------
  const MU = { a: null, on: true, state: '', fade: 0, blocked: false };
  try { MU.on = localStorage.getItem('lf_wr_music') !== '0'; } catch { /* sin almacenamiento */ }
  function musicFade(to, ms, done) {
    clearInterval(MU.fade); const a = MU.a; if (!a) return;
    const from = a.volume, t0 = performance.now();
    MU.fade = setInterval(() => {
      const k = clamp((performance.now() - t0) / ms, 0, 1);
      try { a.volume = clamp(from + (to - from) * k, 0, 1); } catch { /* ignorar */ }
      if (k >= 1) { clearInterval(MU.fade); if (done) done(); }
    }, 60);
  }
  function musicKill() {
    clearInterval(MU.fade); const a = MU.a; MU.a = null; MU.state = '';
    if (a) { try { a.pause(); a.removeAttribute('src'); a.load(); } catch { /* ignorar */ } }
  }
  function musicStart() {
    if (!MU.on || MU.a || !W.open) return;
    try {
      if (typeof audio !== 'undefined' && audio && audio.paused === false) return;   // ya suena otra cosa: no se mezcla
      const r = W.raw.topSong, t = findTrack(r.id, r.title, r.artist);
      if (!t || !t.path) return;
      if (!t.remote && !t.local && typeof NEEDS_CONVERT !== 'undefined' && typeof extOf === 'function' && NEEDS_CONVERT.has(extOf(t.path))) return;
      const a = new Audio(); a.preload = 'auto'; a.volume = 0; MU.a = a; MU.try = 0; MU.fs = -1; MU.looping = false;
      const urls = [fileUrl(t.path), fileUrl(t.path, true)].filter((u, i, A) => u && A.indexOf(u) === i);
      const load = () => { const u = urls[MU.try]; if (!u) { musicKill(); return; } a.src = u; a.load(); };
      const seek = () => { try { const D = a.duration; if (isFinite(D) && D > 0 && MU.fs < 0) { MU.fs = D > 75 ? Math.max(0, Math.min(D * 0.33, D - 45)) : 0; a.currentTime = MU.fs; } } catch { /* ignorar */ } };
      a.addEventListener('loadedmetadata', seek); a.addEventListener('canplay', seek);
      a.addEventListener('timeupdate', () => {     // fragmento de ~26 s que se repite con fade
        if (MU.a !== a || MU.fs < 0 || MU.looping) return;
        if (a.currentTime > MU.fs + 26) { MU.looping = true; musicFade(0, 500, () => { try { a.currentTime = MU.fs; } catch { /* ignorar */ } musicFade(0.55, 700); MU.looping = false; }); }
      });
      a.addEventListener('ended', () => { try { a.currentTime = Math.max(0, MU.fs); a.play(); } catch { /* ignorar */ } });
      a.addEventListener('error', () => {
        if (MU.a !== a) return;
        if (++MU.try < urls.length) { MU.state = ''; load(); musicSync(); } else { musicKill(); try { toast('No pude reproducir el fragmento de fondo'); } catch { /* ignorar */ } }
      });
      load(); musicSync();
    } catch { musicKill(); }
  }
  function musicSync() {
    const a = MU.a; if (!a || !MU.on) return;
    const want = W.playing && !document.hidden ? 'play' : 'pause';
    if (MU.state === want) return;
    MU.state = want;
    if (want === 'play') a.play().then(() => musicFade(0.55, 1200)).catch(() => { MU.blocked = true; MU.state = ''; });
    else musicFade(0, 350, () => { try { a.pause(); } catch { /* ignorar */ } });
  }
  function musicToggle() {
    MU.on = !MU.on;
    try { localStorage.setItem('lf_wr_music', MU.on ? '1' : '0'); } catch { /* ignorar */ }
    if (MU.on) { MU.state = ''; if (!MU.a) musicStart(); else musicSync(); } else if (MU.a) { MU.state = 'pause'; musicFade(0, 250, () => { try { MU.a && MU.a.pause(); } catch { /* ignorar */ } }); }
    syncActs();
  }
  function syncActs() {
    const b = document.getElementById('wr-mu'); if (!b) return;
    b.classList.toggle('off', !MU.on);
    const l = b.querySelector('span'); if (l) l.textContent = MU.on ? 'Música' : 'Sin música';
  }

  // ---------- Compartir la escena actual como imagen (1080×1920) ----------
  let GRAD_STOPS = ['#92a77d', '#ccd56a', '#e6b417', '#e37e10', '#dc2407', '#470905', '#090416', '#2f0199', '#736bdb', '#adc1d3', '#aecdbf'];
  function loadImg(src) {
    return new Promise((res) => {
      if (!src) return res(null);
      const mkImg = (u, cors, bad) => { const im = new Image(); if (cors) im.crossOrigin = 'anonymous'; im.onload = () => res(im); im.onerror = bad; im.src = u; };
      const plain = () => mkImg(src, false, () => res(null));
      const anon = () => mkImg(src, true, plain);
      if (/^data:/i.test(src)) return mkImg(src, false, () => res(null));
      fetch(src).then((r) => r.blob()).then((b) => mkImg(URL.createObjectURL(b), false, anon)).catch(anon);
    });
  }
  function wrapLines(ctx, text, maxW) {
    const words = String(text).split(/\s+/), lines = []; let cur = '';
    for (const w of words) { const t = cur ? cur + ' ' + w : w; if (ctx.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t; }
    if (cur) lines.push(cur); return lines;
  }
  function drawCoverSq(ctx, im, x, y, w, hh) {
    if (!im) { ctx.fillStyle = '#3a2a55'; ctx.fillRect(x, y, w, hh); return; }
    const s = Math.max(w / im.width, hh / im.height), dw = im.width * s, dh = im.height * s;
    ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, hh); ctx.clip(); ctx.drawImage(im, x + (w - dw) / 2, y + (hh - dh) / 2, dw, dh); ctx.restore();
  }
  async function renderSceneCanvas(key, noImgs) {
    const d = W.d, raw = W.raw, K = 1.5;
    const c = document.createElement('canvas'); c.width = SW * K; c.height = SH * K;
    const ctx = c.getContext('2d'); ctx.scale(K, K);
    const SANS = '"Plus Jakarta Sans", "Segoe UI", sans-serif';
    const get = (src) => (noImgs ? loadImg(placeholderCover(src || 'x', '')) : loadImg(src));
    const fill = (col) => { ctx.fillStyle = col; ctx.fillRect(0, 0, SW, SH); };
    const text = (t, y, size, col, wgt = 700, maxW = 620) => {
      ctx.font = `${wgt} ${size}px ${SANS}`; ctx.fillStyle = col; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      let yy = y; for (const ln of wrapLines(ctx, t, maxW)) { ctx.fillText(ln, SW / 2, yy); yy += size * 1.2; } return yy;
    };
    const circleGrad = (cx, cy, r) => {
      const g = ctx.createLinearGradient(0, cy - r, 0, cy + r); GRAD_STOPS.forEach((col, i) => g.addColorStop(i / (GRAD_STOPS.length - 1), col));
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    };
    const rr = (x, y, w, hh, r) => { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + hh, r); ctx.arcTo(x + w, y + hh, x, y + hh, r); ctx.arcTo(x, y + hh, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); };
    if (key === 'open') {
      const g = ctx.createLinearGradient(0, 0, 0, SH); GRAD_STOPS.forEach((col, i) => g.addColorStop(i / (GRAD_STOPS.length - 1), col)); ctx.fillStyle = g; ctx.fillRect(0, 0, SW, SH);
      const im = await get(d.faces[3]);
      [[0, 0, -1, 1], [360, 0, 1, 1], [0, 640, -1, -1], [360, 640, 1, -1]].forEach(([qx, qy, sx, sy]) => {
        ctx.save(); ctx.beginPath(); ctx.rect(qx, qy, 360, 640); ctx.clip(); ctx.translate(qx + 180, qy + 320); ctx.scale(sx, sy); drawCoverSq(ctx, im, -180, -320, 360, 640); ctx.restore();
      });
      ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.4)'; ctx.shadowBlur = 14; ctx.fillStyle = PAL.ac2; ctx.fillRect(60, 80, 600, 1120); ctx.restore();
      const sz = d.head.length > 6 ? 76 : 90;
      text(d.head, 640 - sz * 1.1, sz, '#d21c8c', 800); text('Wrapped', 640 + 4, sz, '#d21c8c', 800);
    } else if (key === 'min') {
      fill(PAL.ac);
      text(d.per === 'del año' ? 'Este año escuchaste' : 'Este trimestre escuchaste', 170, 46, PAL.base, 700);
      text(nf(d.minutes), 260, 200, '#d21c8c', 800); text('minutos', 490, 64, PAL.base, 800);
      text(`≈ ${d.hours} horas · ${d.days} días completos`, 610, 34, PAL.base, 700); text(d.cmp, 690, 40, '#d21c8c', 700);
      circleGrad(360, 1050, 250);
    } else if (key === 'rank') {
      fill(PAL.mid); text(d.title, 150, 50, '#fff', 700);
      d.rank.forEach((it, i) => {
        const end = SW / 2 - 40 * i, y = 300 + i * 170;
        ctx.fillStyle = BAR_COLORS[i]; rr(-60, y, end + 100, 160, 80); ctx.fill();
        const x = end + 80; ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.fillStyle = '#fff';
        ctx.font = `800 28px ${SANS}`; ctx.fillText('#' + (i + 1), x, y + 36);
        ctx.font = `800 ${cut(it.name, 15).length > 11 ? 24 : 28}px ${SANS}`; ctx.fillText(cut(it.name, 15), x, y + 74);
      });
    } else if (key === 'top5') {
      fill(PAL.base); text('Tus canciones top', 110, 52, '#fff', 800);
      const ims = await Promise.all(d.songs.map((x) => get(x.cover)));
      d.songs.forEach((x, i) => {
        const y = 245 + i * 192; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = BAR_COLORS[i] === PAL.base ? PAL.mid : BAR_COLORS[i];
        ctx.font = `800 76px ${SANS}`; ctx.fillText(String(i + 1), 44 + 28, y + 70);
        ctx.save(); rr(122, y, 140, 140, 10); ctx.clip(); drawCoverSq(ctx, ims[i], 122, y, 140, 140); ctx.restore();
        ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.fillStyle = '#fff'; ctx.font = `800 34px ${SANS}`; ctx.fillText(cut(x.title, 24), 284, y + 28);
        ctx.fillStyle = '#c9bfd6'; ctx.font = `600 23px ${SANS}`; ctx.fillText(`${x.artist} · ${nf(x.plays)} ${x.plays === 1 ? 'vez' : 'veces'}`, 284, y + 78);
      });
    } else if (key === 'artist') {
      fill(PAL.ac2); text('Tu artista #1', 140, 48, '#d21c8c', 700); circleGrad(360, 510, 250);
      const im = await get(d.artist.cover); drawCoverSq(ctx, im, 160, 310, 400, 400);
      const nm = d.artist.name; text(cut(nm, 34), 830, nm.length > 22 ? 46 : nm.length > 14 ? 62 : 80, PAL.base, 800);
      text(`${nf(d.artist.min)} min · ${d.artist.share}% de tu tiempo`, 1010, 36, PAL.base, 700);
      text(`Entre ${nf(d.artist.uniq)} ${d.artist.uniq === 1 ? 'artista' : 'artistas'} distintos`, 1080, 28, '#d21c8c', 700);
    } else if (key === 'hours') {
      fill(PAL.deep); text(String(d.hour.tag).toUpperCase(), 130, 34, PAL.ac, 800); text(`Tu hora pico: ${d.hour.str}`, 190, 52, '#fff', 700);
      for (let i = 0; i < 24; i++) { const v = clamp(d.hour.dist[i] || 0, 0, 1), hh = Math.max(6, 420 * v); ctx.fillStyle = i === d.hour.peak ? PAL.ac : PAL.ac2; ctx.fillRect(48 + i * 26, 800 - hh, 20, hh); }
      ctx.fillStyle = '#c9bfd6'; ctx.font = `700 20px ${SANS}`; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
      [[0, '12 AM'], [6, '6 AM'], [12, '12 PM'], [18, '6 PM']].forEach(([i, t]) => ctx.fillText(t, 48 + i * 26 - 12, 830));
      text(`Racha máxima: ${d.hour.streak} ${d.hour.streak === 1 ? 'día' : 'días'} seguidos`, 930, 40, '#fff', 700);
      text(`${d.hour.weekend}% de tu música fue en fin de semana`, 1000, 30, '#fff', 700); text(`${d.hour.np}% novedades · ${d.hour.cl}% clásicos`, 1060, 30, '#fff', 700);
    } else if (key === 'art5' || key === 'pl') {
      const L = key === 'art5' ? { bg: PAL.deep, title: 'Tus artistas top', rows: d.artists5, round: true, rk: [PAL.ac, PAL.ac2, '#ffffff', PAL.ac, PAL.ac2] }
        : { bg: PAL.mid, title: 'Tus playlists top', rows: d.playlists, round: false, rk: ['#ffffff', PAL.ac, PAL.ac2, '#ffffff', PAL.ac] };
      fill(L.bg); text(L.title, 110, 52, '#fff', 800);
      const ims = await Promise.all(L.rows.map((x) => get(x.cover)));
      L.rows.forEach((x, i) => {
        const y = 245 + i * 192; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = L.rk[i]; ctx.font = `800 76px ${SANS}`; ctx.fillText(String(i + 1), 72, y + 70);
        ctx.save(); if (L.round) { ctx.beginPath(); ctx.arc(192, y + 70, 70, 0, Math.PI * 2); } else rr(122, y, 140, 140, 10); ctx.clip(); drawCoverSq(ctx, ims[i], 122, y, 140, 140); ctx.restore();
        ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.fillStyle = '#fff'; ctx.font = `800 34px ${SANS}`; ctx.fillText(cut(x.t, 24), 284, y + 28);
        ctx.fillStyle = '#e6dcf3'; ctx.font = `600 23px ${SANS}`; ctx.fillText(x.s, 284, y + 78);
      });
    } else if (key === 'age') {
      fill(PAL.ac); text('Tu edad musical', 150, 48, '#d21c8c', 700); text(String(d.age.age), 230, 260, '#d21c8c', 800); text('años', 520, 64, PAL.base, 800);
      text(`Tu música suena a ${d.age.year}`, 640, 36, PAL.base, 700); text('Estimación: el año promedio de tus canciones + 16.', 720, 25, PAL.base, 600, 560); circleGrad(360, 1070, 250);
    } else if (key === 'state') {
      fill(PAL.deep); text('TU ESTADO SONORO', 110, 34, PAL.ac, 800);
      const ia = await get(d.faces[0]), ib = await get(d.faces[1] || d.faces[0]);
      ctx.fillStyle = PAL.mid; ctx.fillRect(300, 480, 120, 90);
      [[205, ia], [515, ib]].forEach(([cx, im]) => {
        ctx.fillStyle = PAL.base; ctx.fillRect(cx - 55, 290, 110, 130);
        ctx.beginPath(); ctx.arc(cx, 560, 172, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = PAL.ac; ctx.lineWidth = 8; ctx.stroke();
        ctx.save(); ctx.beginPath(); ctx.arc(cx, 560, 150, 0, Math.PI * 2); ctx.clip(); drawCoverSq(ctx, im, cx - 150, 410, 300, 300); ctx.restore();
        ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(cx, 560, 150, 0, Math.PI * 2); ctx.stroke();
      });
      text(d.state.name, 830, 66, PAL.ac, 800); text(d.state.desc, 950, 32, '#fff', 700);
    } else if (key === 'quad') {
      fill(PAL.mid); text('Tu Wrapped en 4', 80, 52, '#fff', 800);
      const ims = await Promise.all(d.quad.map((q) => get(q.cover))); const cols = [PAL.ac, PAL.ac2, '#ffffff', PAL.ac];
      d.quad.forEach((q, i) => {
        const x = i % 2 ? 370 : 40, y = i < 2 ? 190 : 650;
        ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = 8; ctx.fillStyle = '#000'; ctx.fillRect(x, y, 310, 310); ctx.restore(); drawCoverSq(ctx, ims[i], x, y, 310, 310);
        ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.fillStyle = cols[i]; ctx.font = `800 20px ${SANS}`; ctx.fillText(q.k, x, y + 326);
        ctx.fillStyle = '#fff'; ctx.font = `800 30px ${SANS}`; ctx.fillText(cut(q.n, 19), x, y + 356);
      });
    } else if (key === 'env') {
      fill(PAL.base); text('Tus cartas', 90, 52, '#fff', 800);
      const COLS = [[PAL.mid, '#ffffff'], [PAL.deep, '#ffffff'], [PAL.ac, PAL.base], [PAL.ac2, PAL.base], ['#fefefe', PAL.base]];
      const cims = await Promise.all(d.cards.map((c) => get(c.cover)));
      d.cards.forEach((c, i) => {
        const x = i === 4 ? 200 : (i % 2 ? 380 : 40), y = 200 + Math.floor(i / 2) * 340, w = 300, hh = 310;
        ctx.fillStyle = PAL.mid; rr(x, y, w, hh, 22); ctx.fill();
        ctx.save(); rr(x, y, w, hh, 22); ctx.clip(); if (cims[i]) drawCoverSq(ctx, cims[i], x, y, w, hh); ctx.fillStyle = 'rgba(0,0,0,.5)'; ctx.fillRect(x, y, w, hh); ctx.restore();
        ctx.fillStyle = '#fff'; ctx.globalAlpha = 0.85; ctx.font = `700 18px ${SANS}`; ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.fillText(c.k, x + w / 2, y + 28); ctx.globalAlpha = 1;
        ctx.font = `800 ${c.big.length > 14 ? 32 : 42}px ${SANS}`; let yy = y + 90; for (const ln of wrapLines(ctx, c.big, w - 40).slice(0, 3)) { ctx.fillText(ln, x + w / 2, yy); yy += (c.big.length > 14 ? 38 : 48); }
        ctx.globalAlpha = 0.85; ctx.font = `700 22px ${SANS}`; ctx.fillText(cut(c.small, 26), x + w / 2, y + hh - 52); ctx.globalAlpha = 1;
      });
    } else if (key === 'final') {
      const gd = ctx.createLinearGradient(0, 0, SW * 0.6, SH); gd.addColorStop(0, PAL.deep); gd.addColorStop(1, PAL.mid); ctx.fillStyle = gd; ctx.fillRect(0, 0, SW, SH);
      text(`Wrapped ${d.head}`, 90, 64, PAL.ac, 800); text(`${nf(d.minutes)} minutos`, 200, 72, '#fff', 800); text(`≈ ${d.hours} horas`, 295, 32, '#e6dcf3', 700);
      ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.fillStyle = PAL.ac; ctx.font = `800 24px ${SANS}`; ctx.fillText('CANCIONES TOP', 60, 410); ctx.fillText('ARTISTAS TOP', 380, 410);
      ctx.fillStyle = '#fff'; ctx.font = `700 28px ${SANS}`;
      d.final.songs.forEach((x, i) => ctx.fillText(`${i + 1}. ${cut(x.title, 16)}`, 60, 460 + i * 52)); d.final.artists.forEach((x, i) => ctx.fillText(`${i + 1}. ${cut(x, 16)}`, 380, 460 + i * 52));
      let yy = 700; for (const ln of [`Hora pico: ${d.hour.str}`, `Racha máxima: ${d.hour.streak} ${d.hour.streak === 1 ? 'día' : 'días'}`, d.age ? `Edad musical: ${d.age.age} años` : '', `Estado sonoro: ${d.state.name}`].filter(Boolean)) { yy = text(ln, yy, 30, '#fff', 700) + 14; }
    } else {
      fill(PAL.deep); ctx.save(); ctx.translate(0, -100); circleGrad(360, 740, 250);
      const im = await get(d.songCover); drawCoverSq(ctx, im, 160, 540, 400, 400);
      text(d.songArtist, 1030, 25, '#fff', 700); text(d.songLine, 1100, 38, '#fff', 700); ctx.restore();
    }
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.fillStyle = 'rgba(255,255,255,.75)'; ctx.font = `700 22px ${SANS}`;
    ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 4; ctx.fillText(`LocalFy Wrapped · ${raw.period}`, SW / 2, SH - 26);
    return c;
  }
  async function shareBlob(blob, name, msg) {
    const f = new File([blob], name, { type: blob.type || 'image/png' });
    try { if (navigator.canShare && navigator.canShare({ files: [f] })) { await navigator.share({ files: [f], title: 'Mi Wrapped de LocalFy' }); return; } }
    catch (e) { if (e && e.name === 'AbortError') return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000); toast(msg || 'Imagen lista para guardar');
  }
  async function shareScene() {
    if (W.sharing) return; W.sharing = true;
    try {
      const key = SCENE_KEYS[sceneOf(W.t)] || 'song';
      try { await Promise.all([document.fonts.load('800 40px "Plus Jakarta Sans"'), document.fonts.load('700 26px "Plus Jakarta Sans"')]); } catch { /* fuente por defecto */ }
      let blob = null;
      for (const noImgs of [false, true]) {
        try { const c = await renderSceneCanvas(key, noImgs); blob = await new Promise((res, rej) => { try { c.toBlob((b) => (b ? res(b) : rej(new Error('vacío'))), 'image/png'); } catch (e) { rej(e); } }); break; }
        catch { blob = null; }
      }
      if (!blob) { toast('No se pudo crear la imagen'); return; }
      await shareBlob(blob, `LocalFy_Wrapped_${raw0().key}_${key}.png`);
    } finally { W.sharing = false; }
  }
  const raw0 = () => W.raw || {};

  // ---------- Video corto para historias (presentación de las escenas, 720×1280) ----------
  async function exportVideo() {
    if (W.video) return;
    if (typeof MediaRecorder === 'undefined' || !HTMLCanvasElement.prototype.captureStream) { toast('Este dispositivo no puede crear videos. Usa Compartir para enviar las escenas como imagen.'); return; }
    W.video = true;
    const wasPlaying = W.playing; W.playing = false; syncUI();
    const root = document.getElementById('wrapped');
    const ov = root ? mk('div', 'wr-vid', root) : null; if (ov) ov.textContent = 'Creando video… 0%';
    const setP = (n) => { if (ov) ov.textContent = `Creando video… ${n}%`; };
    try {
      try { await Promise.all([document.fonts.load('800 40px "Plus Jakarta Sans"'), document.fonts.load('700 26px "Plus Jakarta Sans"')]); } catch { /* fuente por defecto */ }
      const keys = SCENE_KEYS.slice(), frames = [];
      for (let i = 0; i < keys.length; i++) {
        let c = await renderSceneCanvas(keys[i], false);
        try { c.getContext('2d').getImageData(0, 0, 1, 1); } catch { c = await renderSceneCanvas(keys[i], true); }   // portadas externas: se usan de respaldo
        frames.push(c); setP(Math.round(((i + 1) / keys.length) * 30));
      }
      const OW = 720, OH = 1280, out = document.createElement('canvas'); out.width = OW; out.height = OH;
      const x = out.getContext('2d');
      const types = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
      const mime = types.find((t) => { try { return MediaRecorder.isTypeSupported(t); } catch { return false; } }) || '';
      x.drawImage(frames[0], 0, 0, OW, OH);
      const rec = new MediaRecorder(out.captureStream(30), Object.assign({ videoBitsPerSecond: 4e6 }, mime ? { mimeType: mime } : {}));
      const chunks = []; rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
      const stopped = new Promise((res) => { rec.onstop = res; });
      rec.start(250);
      const HOLD = 2200, FADE = 400, total = frames.length * HOLD, t0 = performance.now();
      await new Promise((res) => {
        const step = () => {
          const t = Math.min(total, performance.now() - t0), i = Math.min(frames.length - 1, Math.floor(t / HOLD)), within = t - i * HOLD;
          if (i > 0 && within < FADE) { x.globalAlpha = 1; x.drawImage(frames[i - 1], 0, 0, OW, OH); x.globalAlpha = within / FADE; x.drawImage(frames[i], 0, 0, OW, OH); x.globalAlpha = 1; }
          else x.drawImage(frames[i], 0, 0, OW, OH);
          setP(30 + Math.round((t / total) * 70));
          if (t < total) requestAnimationFrame(step); else res();
        };
        step();
      });
      rec.stop(); await stopped;
      const type = (mime.split(';')[0]) || 'video/webm';
      const blob = new Blob(chunks, { type });
      if (!blob.size) throw new Error('vacío');
      await shareBlob(blob, `LocalFy_Wrapped_${raw0().key}.${type.indexOf('mp4') >= 0 ? 'mp4' : 'webm'}`, 'Video listo para guardar');
    } catch (e) { toast('No se pudo crear el video en este dispositivo'); }
    finally { if (ov) ov.remove(); W.video = false; if (W.open && wasPlaying) { W.playing = true; syncUI(); kick(); } }
  }

  // ---------- Comparar con amigos ----------
  const normS = (s) => norm(String(s || '')).replace(/[^a-z0-9]+/g, ' ').trim();
  function pubOf(raw) {
    const ta = (raw.artistRank && raw.artistRank.length ? raw.artistRank : [{ name: raw.topArtist.name, minutes: raw.topArtist.minutes }]).slice(0, 5).map((a) => [a.name, a.minutes]);
    const g = (Array.isArray(raw.genreRank) && raw.genreRank.length ? raw.genreRank : (raw.genres || []).filter((x) => x.name !== 'Otros')).slice(0, 5).map((x) => [x.name, x.pct]);
    return { u: Date.now(), m: raw.minutes, p: raw.playsTotal, h: raw.peakHour, s: raw.streakDays,
      ts: (raw.top5Songs && raw.top5Songs.length ? raw.top5Songs : [{ title: raw.topSong.title, artist: raw.topSong.artist, plays: raw.topSong.plays }]).slice(0, 5).map((x) => [x.title, x.artist, x.plays]), ta, g };
  }
  const PUBBED = new Set();
  async function publishPub(p, raw) {
    try {
      const k = p.key + ':' + raw.minutes; if (PUBBED.has(k) || !api.socialWrappedPubPut || !acct()) return;
      const r = await api.socialWrappedPubPut(p.key, pubOf(raw)); if (r && r.ok) PUBBED.add(k);
    } catch { /* sin internet: se intenta la próxima vez */ }
  }
  function cosine(A, B) {
    const ma = new Map(A.map(([n, v]) => [normS(n), v || 1])), mb = new Map(B.map(([n, v]) => [normS(n), v || 1]));
    if (!ma.size || !mb.size) return null;
    let dot = 0, na = 0, nb = 0;
    for (const [k, v] of ma) { na += v * v; if (mb.has(k)) dot += v * mb.get(k); }
    for (const v of mb.values()) nb += v * v;
    return dot / Math.sqrt(na * nb);
  }
  function compare(a, b) {
    const sk = (x) => normS(x[0] + ' ' + x[1]);
    const bs = new Set(b.ts.map(sk)); const songs = a.ts.filter((x) => bs.has(sk(x))).map((x) => x[0]);
    const bart = new Set(b.ta.map((x) => normS(x[0]))); const arts = a.ta.filter((x) => bart.has(normS(x[0]))).map((x) => x[0]);
    const bg = new Set(b.g.map((x) => normS(x[0]))); const gens = a.g.filter((x) => bg.has(normS(x[0]))).map((x) => x[0]);
    const parts = [];
    const ca = cosine(a.ta, b.ta); if (ca !== null) parts.push([ca, 0.5]);
    const cg = cosine(a.g, b.g); if (cg !== null) parts.push([cg, 0.35]);
    if (a.ts.length && b.ts.length) parts.push([songs.length / Math.min(a.ts.length, b.ts.length), 0.15]);
    let score = null;
    if (parts.length) { const w = parts.reduce((s, x) => s + x[1], 0); score = Math.round(100 * Math.pow(parts.reduce((s, x) => s + x[0] * x[1], 0) / w, 0.6)); }
    return { songs, arts, gens, score };
  }
  const cmpLabel = (s) => (s === null ? 'Sin datos suficientes' : s >= 80 ? 'Almas gemelas musicales' : s >= 50 ? 'Gustos muy parecidos' : s >= 20 ? 'Algo en común' : 'Gustos distintos… ¡a intercambiar listas!');

  function cmpClose() { const c = document.getElementById('wr-cmp'); if (c) c.remove(); }
  function cmpShell(title) {
    cmpClose();
    const root = document.getElementById('wrapped'); if (!root) return null;
    const box = mk('div', 'wr-cmp', root); box.id = 'wr-cmp';
    const top = mk('div', 'wr-cmp-top', box);
    const t = mk('div', 'wr-cmp-t', top); t.textContent = title;
    const x = mk('button', 'wr-ib', top); x.setAttribute('aria-label', 'Volver'); x.innerHTML = '<svg viewBox="0 0 16 16"><path d="M3.5 2.1 8 6.6l4.5-4.5 1.4 1.4L9.4 8l4.5 4.5-1.4 1.4L8 9.4l-4.5 4.5-1.4-1.4L6.6 8 2.1 3.5z"/></svg>';
    x.onclick = cmpClose;
    return mk('div', 'wr-cmp-body', box);
  }
  function cmpOpen() {
    if (!acct()) { toast('Necesitas una cuenta de Amigos.'); return; }
    if (W.preview) { toast('Podrás comparar cuando se desbloquee este Wrapped.'); return; }
    const snap = window.Social && window.Social.snap && window.Social.snap();
    const friends = (snap && snap.friends) || [];
    const body = cmpShell('Comparar con un amigo'); if (!body) return;
    publishPub(W.p, W.raw);
    if (!friends.length) { const m = mk('p', 'wr-cmp-m', body); m.textContent = 'Aún no tienes amigos. Agrega a alguien desde la sección Amigos y vuelve aquí.'; return; }
    const m = mk('p', 'wr-cmp-m', body); m.textContent = `Elige a quién comparar en ${W.raw.period}. Tu amigo debe haber abierto su Wrapped de este periodo.`;
    for (const f of friends) { const b = mk('button', 'wr-cmp-f', body); b.textContent = '@' + f.name; b.onclick = () => cmpRun(f.name); }
  }
  async function cmpRun(name) {
    const body = cmpShell(`Tú vs @${name}`); if (!body) return;
    const m = mk('p', 'wr-cmp-m', body); m.textContent = 'Buscando su Wrapped…';
    let theirs = null;
    try {
      await publishPub(W.p, W.raw);
      const r = await api.socialWrappedPubGet(name, W.p.key);
      if (!r || !r.ok) throw new Error((r && r.error) || 'No se pudo cargar.');
      theirs = r.data;
    } catch (e) { m.textContent = (e && e.message) || 'No se pudo cargar. Revisa tu conexión.'; return; }
    if (!theirs || !theirs.m) { m.textContent = `@${name} aún no ha abierto su Wrapped de ${W.raw.period}. Cuando lo haga podrás compararlo aquí.`; return; }
    body.textContent = '';
    const mine = pubOf(W.raw), cp = compare(mine, theirs);
    const ring = mk('div', 'wr-ring', body); ring.style.setProperty('--p', (cp.score || 0) + '%');
    const rin = mk('div', 'wr-ring-i', ring); rin.textContent = cp.score === null ? '–' : cp.score + '%';
    const lb = mk('div', 'wr-ring-l', body); lb.textContent = cmpLabel(cp.score);
    const top1 = (arr) => (arr && arr[0] ? arr[0][0] : '—');
    const hs = (h) => hourStr(h);
    const rows = [['Minutos', nf(mine.m), nf(theirs.m)], ['Reproducciones', nf(mine.p), nf(theirs.p)], ['Canción #1', top1(mine.ts), top1(theirs.ts)],
      ['Artista #1', top1(mine.ta), top1(theirs.ta)], ['Género #1', top1(mine.g), top1(theirs.g)], ['Hora pico', hs(mine.h), hs(theirs.h)], ['Racha máx.', mine.s + ' d', theirs.s + ' d']];
    const tb = mk('div', 'wr-cmp-tb', body);
    const hd = mk('div', 'wr-cmp-r hd', tb); ['', 'Tú', '@' + name].forEach((x) => { const c = mk('div', '', hd); c.textContent = x; });
    for (const [k, a, b] of rows) { const r = mk('div', 'wr-cmp-r', tb); [k, a, b].forEach((x) => { const c = mk('div', '', r); c.textContent = cut(x, 26); }); }
    const common = mk('div', 'wr-cmp-c', body);
    const addC = (lab, list) => { if (!list.length) return; const p = mk('p', '', common); const b = mk('b', '', p); b.textContent = lab + ': '; p.append(document.createTextNode(list.map((x) => cut(x, 30)).join(', '))); };
    addC('Artistas en común', cp.arts); addC('Canciones en común', cp.songs); addC('Géneros en común', cp.gens);
    if (!cp.arts.length && !cp.songs.length && !cp.gens.length) { const p = mk('p', '', common); p.textContent = 'No coinciden en el top 5 de artistas, canciones ni géneros… ¡buen momento para descubrir música nueva juntos!'; }
  }

  // ---------- Aviso de desbloqueo ----------
  const BN = { dismissed: new Set() };
  function bannerRemove() { const b = document.getElementById('wr-banner'); if (b) b.remove(); }
  function sysNotify(p) {
    try {
      if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
      const k = 'lf_wr_noti_' + p.key; if (localStorage.getItem(k)) return;
      localStorage.setItem(k, '1');
      new Notification('Tu Wrapped de LocalFy ya está listo', { body: periodName(p) });
    } catch { /* este aparato no permite avisos del sistema */ }
  }
  function bannerCheck() {
    try {
      if (!acct() || W.open) { bannerRemove(); return; }
      ensureState();
      const now = Date.now();
      const list = allPeriods(now).filter((p) => isUnlocked(p, now) && now - p.unlock <= AUTO_WINDOW * 2 && !S.wrappedSeen[p.key] && S.log.some((e) => e[0] >= p.start && e[0] <= p.end));
      const p = list[list.length - 1];
      if (!p || BN.dismissed.has(p.key)) { bannerRemove(); return; }
      sysNotify(p);
      if (document.getElementById('wr-banner')) return;
      const b = document.createElement('div'); b.id = 'wr-banner';
      b.innerHTML = '<i class="fa-solid fa-gift"></i><div><b></b><small>Ábrelo ahora o desde la sección Wrapped.</small></div><button type="button" data-a="go">Ver</button><button type="button" data-a="x" aria-label="Cerrar"><i class="fa-solid fa-xmark"></i></button>';
      b.querySelector('b').textContent = `Tu Wrapped ${p.kind === 'Y' ? p.year : 'Q' + p.q + ' · ' + p.year} ya está listo`;
      b.addEventListener('click', (e) => {
        const a = e.target.closest('button'); if (!a) return;
        if (a.dataset.a === 'go') { bannerRemove(); open(p); } else { BN.dismissed.add(p.key); bannerRemove(); }
      });
      document.body.appendChild(b);
    } catch { /* sin pantalla */ }
  }
  async function askNotify() {
    try {
      if (typeof Notification === 'undefined') { toast('Este dispositivo no permite avisos del sistema; verás el aviso dentro de la app.'); return; }
      const r = await Notification.requestPermission();
      toast(r === 'granted' ? 'Te avisaremos cuando se desbloquee' : 'No se activaron los avisos');
      if (typeof rerender === 'function') rerender(true);
    } catch { toast('Este dispositivo no permite avisos del sistema; verás el aviso dentro de la app.'); }
  }

  // ---------- Abrir / cerrar ----------
  function open(p, opts = {}) {
    if (!acct()) { toast('Necesitas una cuenta de Amigos para ver tu Wrapped.'); return false; }
    const now = Date.now();
    const raw = opts.stats || statsFor(p, now);
    if (!raw) { toast('Aún no hay escuchas registradas en este periodo'); return false; }
    close(true);
    ensureState();
    if (!opts.preview) { S.wrappedSeen[p.key] = now; persistNow(); refreshBadge(); }
    W.open = true; W.p = p; W.raw = raw; W.s = escDeep(raw); W.preview = !!opts.preview;
    W.t = 0; W.playing = true; W.rowOpen = -1; W.theme = 0;
    if (window.WrappedExp && !opts.classic) {   // experiencia interactiva (wrapped-exp.js); si falla, sigue el Wrapped clásico
      try {
        const ok = window.WrappedExp.open({ raw, p, S, getTrack, findTrack, trackUrl, cut, primaryArtist, loadImg, shareBlob, drawCoverSq, hourStr, toast,
          ev: evaluateVariations(raw), soundState: soundState(raw), prevMin: prevMinutes(p, opts.preview),
          close: () => close(), cmp: () => { W.p = p; W.raw = raw; W.preview = !!opts.preview; cmpOpen(); },
          classic: () => { open(p, Object.assign({}, opts, { classic: true })); } });
        if (ok) { if (!opts.preview) publishPub(p, raw); return true; }
      } catch (err) { console.error('WrappedExp', err); try { window.WrappedExp.cleanup(); } catch { /* ignorar */ } const r0 = document.getElementById('wrapped'); if (r0) r0.remove(); }
    }
    const root = document.createElement('div');
    root.id = 'wrapped';
    root.innerHTML = `
      <div class="wr-top">
        <div class="wr-tag"><b>LOCALFY WRAPPED</b><span id="wr-period"></span></div>
        <button class="wr-ib" data-act="close" aria-label="Cerrar" title="Cerrar (Esc)"><svg viewBox="0 0 16 16"><path d="M3.5 2.1 8 6.6l4.5-4.5 1.4 1.4L9.4 8l4.5 4.5-1.4 1.4L8 9.4l-4.5 4.5-1.4-1.4L6.6 8 2.1 3.5z"/></svg></button>
      </div>
      <div id="wr-frame"><div id="wr-stage"></div></div>
      <div class="wr-chips" id="wr-chips"></div>
      <div class="wr-ctrl">
        <button class="wr-ib" id="wr-pp" data-act="pause" aria-label="Pausar"><svg viewBox="0 0 16 16" id="wr-ppi">${ICON_PAUSE}</svg></button>
        <button class="wr-ib" data-act="replay" aria-label="Repetir" title="Repetir"><svg viewBox="0 0 16 16"><path d="M8 2a6 6 0 1 0 6 6h-2a4 4 0 1 1-1.2-2.8L9 7h6V1l-2.2 2.2A6 6 0 0 0 8 2z"/></svg></button>
        <input id="wr-seek" type="range" min="0" max="570" step="0.1" value="0" aria-label="Posición">
        <div id="wr-time">0:00 / 0:19</div>
      </div>
      <div class="wr-acts">
        <button class="wr-act" id="wr-mu" data-act="music"><svg viewBox="0 0 16 16"><path d="M6 2v8.2A2.8 2.8 0 1 0 7.5 13V5.5L13 4v5.2a2.8 2.8 0 1 0 1.5 2.5V1z"/></svg><span>Música</span></button>
        <button class="wr-act" data-act="compare"><svg viewBox="0 0 16 16"><path d="M5.5 7a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zm5 0a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM5.5 8C3.3 8 0 9.1 0 11.3V13h11v-1.7C11 9.1 7.7 8 5.5 8zm5 0c-.3 0-.6 0-.9.1 1 .7 1.7 1.7 1.7 3.2V13H16v-1.7C16 9.1 12.7 8 10.5 8z"/></svg><span>Comparar</span></button>
        <button class="wr-act" data-act="share"><svg viewBox="0 0 16 16"><path d="M11 1a2.5 2.5 0 1 0 .3 5 2.5 2.5 0 0 0-.3-5zM3.5 6a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zm7.5 4.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM5.6 8.6l4.1 2.3-.7 1.2-4.1-2.3zm4.1-4.2-4.1 2.3-.7-1.2L9 3.2z"/></svg><span>Compartir escena</span></button>
        <button class="wr-act" data-act="video"><svg viewBox="0 0 16 16"><path d="M1 3h9a1 1 0 0 1 1 1v2.6L15 4v8l-4-2.6V12a1 1 0 0 1-1 1H1a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/></svg><span>Video</span></button>
        <button class="wr-act" data-act="png"><svg viewBox="0 0 16 16"><path d="M7 1h2v7l2.3-2.3 1.4 1.4L8 11.8 3.3 7.1l1.4-1.4L7 8zM2 13h12v2H2z"/></svg><span>Tarjeta</span></button>
      </div>
      <div class="wr-hint">Toca los lados para cambiar de escena · mantén para pausar</div>`;
    document.body.appendChild(root);
    $('#wr-period').textContent = `${raw.period}${W.preview ? ' · VISTA PREVIA' : ''}`;
    W.d = buildData(raw, prevMinutes(p, opts.preview));
    W.render = buildStage($('#wr-stage'), W.d, raw);
    $('#wr-chips').innerHTML = SCENE_NAMES.map((n, i) => `<button class="wr-chip" data-go="${i}" title="${n}" aria-label="${n}"><i></i></button>`).join('');
    $('#wr-seek').max = TOTAL;
    bindFrame($('#wr-frame'));
    root.addEventListener('click', onClick);
    $('#wr-seek').addEventListener('input', (e) => seekTo(parseFloat(e.target.value)));
    W.keyFn = onKey; addEventListener('keydown', W.keyFn, true);
    W.resizeFn = () => fit(); addEventListener('resize', W.resizeFn); addEventListener('orientationchange', W.resizeFn);
    W.visFn = () => { if (document.hidden) { if (W.raf) { cancelAnimationFrame(W.raf); W.raf = 0; } } else kick(); };
    document.addEventListener('visibilitychange', W.visFn);
    fit(); requestAnimationFrame(fit);
    syncActs(); musicStart();
    root.addEventListener('pointerdown', () => { if (MU.blocked) { MU.blocked = false; musicSync(); } }, true);
    if (!opts.preview) publishPub(p, raw);
    syncUI(); draw(); kick();
    return true;
  }
  function close(silent) {
    if (W.raf) { cancelAnimationFrame(W.raf); W.raf = 0; }
    if (W.keyFn) { removeEventListener('keydown', W.keyFn, true); W.keyFn = null; }
    if (W.resizeFn) { removeEventListener('resize', W.resizeFn); removeEventListener('orientationchange', W.resizeFn); W.resizeFn = null; }
    if (W.visFn) { document.removeEventListener('visibilitychange', W.visFn); W.visFn = null; }
    if (MU.a) { const a = MU.a; musicFade(0, 400, () => { if (MU.a === a) musicKill(); }); }
    cmpClose();
    if (window.WrappedExp) { try { window.WrappedExp.cleanup(); } catch { /* ignorar */ } }
    const root = document.getElementById('wrapped'); if (root) root.remove();
    W.open = false; W.render = null;
    if (!silent && typeof rerender === 'function' && route && route.name === 'wrapped') rerender(true);
  }
  function onClick(e) {
    const t = e.target.closest('[data-act],[data-go]'); if (!t || t.dataset.row != null || t.dataset.act === 'song') return;
    if (t.dataset.go != null) return goScene(Number(t.dataset.go));
    const a = t.dataset.act;
    if (a === 'pause') togglePause(); else if (a === 'replay') replay();
    else if (a === 'close') close(); else if (a === 'png') exportPng(); else if (a === 'video') exportVideo();
    else if (a === 'music') musicToggle(); else if (a === 'compare') cmpOpen(); else if (a === 'share') shareScene();
  }
  function onKey(e) {
    if (!W.open) return;
    const onSeek = e.target && e.target.id === 'wr-seek';
    if (e.key === 'Escape') close();
    else if (e.code === 'Space') togglePause();
    else if (!onSeek && e.key === 'ArrowRight') nextScene();
    else if (!onSeek && e.key === 'ArrowLeft') prevScene();
    else return;
    e.preventDefault(); e.stopImmediatePropagation();
  }

  // ============================================================
  //  7. Pantalla «Wrapped» dentro de la app
  // ============================================================
  function daysUntil(ts, now) { return Math.max(0, Math.ceil((ts - now) / DAY)); }
  function periodIcon(p) { return p.kind === 'Y' ? 'fa-gift' : 'fa-wave-square'; }
  function lockedView() {
    return h('div', { class: 'page wr-page' },
      h('div', { class: 'wr-head' }, h('h1', null, 'Tu Wrapped'),
        h('p', null, 'Un recuento de tu música cada 3 meses y otro del año completo.')),
      h('div', { class: 'tip wr-info' },
        h('b', null, 'Necesitas una cuenta'), h('br'),
        'Wrapped solo se activa con una cuenta de Amigos: tu historial de escucha se guarda en la nube con tu cuenta, así no lo pierdes si cambias de teléfono o de PC y lo ves igual en todos tus aparatos.',
        h('div', { style: { marginTop: '14px' } },
          h('button', { class: 'btn green sm', onClick: () => navigate('social') }, h('span', null, 'Crear cuenta o entrar')))));
  }
  function cloudLine() {
    const me = acct();
    if (C.err && !C.ok) return `Tu historial se guardará en la nube con @${me} en cuanto haya conexión.`;
    if (!C.ok) return `Conectando tu historial con la nube (@${me})…`;
    const mins = Math.max(0, Math.round((Date.now() - (C.at || Date.now())) / 60000));
    return `Tu historial se guarda en la nube con tu cuenta @${me}` + (C.at ? ` · sincronizado ${mins < 1 ? 'hace un momento' : 'hace ' + mins + ' min'}` : '') + (C.err ? ' · reintentando…' : '') + '.';
  }
  function view() {
    ensureState();
    if (!acct()) return lockedView();
    cloudTick();
    const now = Date.now();
    const periods = allPeriods(now);
    const avail = periods.filter((p) => isUnlocked(p, now) && p.end >= (S.logStart || 0)).reverse();   // solo periodos desde que LocalFy registra tu historial
    const upcoming = periods.filter((p) => !isUnlocked(p, now));
    const next = upcoming[0];
    const page = h('div', { class: 'page wr-page' });
    page.append(h('div', { class: 'wr-head' },
      h('h1', null, 'Tu Wrapped'),
      h('p', null, 'Un recuento de tu música cada 3 meses y otro del año completo, calculado con tu historial de LocalFy guardado en la nube.')));

    if (next) {
      const prog = Math.min(100, Math.max(0, ((now - next.start) / (next.unlock - next.start)) * 100));
      const hasData = S.log.some((e) => e[0] >= next.start && e[0] <= next.end);
      const cd = h('div', { class: 'wr-cd' });
      const tick = () => {
        const ms = Math.max(0, next.unlock - Date.now());
        const dd = Math.floor(ms / DAY), hh = Math.floor((ms % DAY) / 36e5), mm = Math.floor((ms % 36e5) / 6e4), ss = Math.floor((ms % 6e4) / 1e3), z = (n) => String(n).padStart(2, '0');
        cd.textContent = `${dd} d · ${z(hh)} h · ${z(mm)} min · ${z(ss)} s`; return ms;
      };
      tick();
      const iv = setInterval(() => { if (!cd.isConnected) { clearInterval(iv); return; } if (tick() <= 0) { clearInterval(iv); try { if (typeof rerender === 'function') rerender(true); } catch { /* sin pantalla */ } } }, 1000);
      page.append(h('div', { class: 'wr-next' },
        h('div', { class: 'wr-next-l' },
          h('div', { class: 'wr-kicker' }, 'PRÓXIMO WRAPPED'),
          h('div', { class: 'wr-next-t' }, periodName(next)),
          h('div', { class: 'wr-next-s' }, `Se desbloquea el ${unlockText(next)} · faltan ${daysUntil(next.unlock, now)} ${daysUntil(next.unlock, now) === 1 ? 'día' : 'días'}`),
          cd,
          h('div', { class: 'wr-prog' }, h('i', { style: { width: prog + '%' } }))),
        h('button', {
          class: 'btn ghost sm', disabled: !hasData,
          title: hasData ? 'Mira cómo va tu recuento con lo escuchado hasta hoy' : 'Escucha algo de música para tener una vista previa',
          onClick: () => open(next, { preview: true, stats: compute(next) })
        }, h('span', null, 'Vista previa con mis datos de hoy'))));
    }

    if (next && typeof Notification !== 'undefined' && Notification.permission === 'default') {
      page.append(h('div', { class: 'wr-notif' }, h('button', { class: 'btn ghost sm', onClick: askNotify }, h('span', null, 'Avisarme cuando se desbloquee'))));
    }

    if (avail.length) {
      page.append(h('div', { class: 'section-head wr-sec' }, h('h2', null, 'Disponibles')));
      const grid = h('div', { class: 'wr-grid' });
      for (const p of avail) {
        const st = statsFor(p, now);
        const unseen = !S.wrappedSeen[p.key] && !!st;
        const hue = p.kind === 'Y' ? 150 : [210, 280, 25][p.q - 1];
        grid.append(h('div', { class: 'wr-card' + (st ? '' : ' empty'), style: { '--wh': hue } },
          unseen ? h('span', { class: 'wr-new' }, 'NUEVO') : null,
          h('div', { class: 'wr-card-ic', html: `<i class="fa-solid ${periodIcon(p)}"></i>` }),
          h('div', { class: 'wr-card-k' }, p.kind === 'Y' ? 'RESUMEN ANUAL' : 'RESUMEN TRIMESTRAL'),
          h('div', { class: 'wr-card-t' }, p.kind === 'Y' ? String(p.year) : `Q${p.q} · ${p.year}`),
          h('div', { class: 'wr-card-s' }, periodRange(p)),
          h('div', { class: 'wr-card-m' }, st ? `${nf(st.minutes)} min · ${nf(st.playsTotal)} reproducciones` : 'Sin escuchas registradas'),
          h('button', { class: 'btn green sm', disabled: !st, onClick: () => open(p) }, h('span', null, st ? 'Ver Wrapped' : 'Sin datos'))));
      }
      page.append(grid);
    }

    if (upcoming.length) {
      page.append(h('div', { class: 'section-head wr-sec' }, h('h2', null, 'Próximos')));
      const list = h('div', { class: 'wr-list' });
      for (const p of upcoming.slice(0, 4)) {
        list.append(h('div', { class: 'wr-row' },
          h('span', { class: 'wr-lock', html: '<i class="fa-solid fa-lock"></i>' }),
          h('div', { class: 'wr-row-m' }, h('div', { class: 'wr-row-t' }, periodName(p)), h('div', { class: 'wr-row-s' }, periodRange(p))),
          h('div', { class: 'wr-row-d' }, `${unlockText(p)}`)));
      }
      page.append(list);
    }

    const since = S.logStart ? new Date(S.logStart) : null;
    page.append(h('div', { class: 'tip wr-info' },
      h('b', null, 'Cuándo aparece'), h('br'),
      'Se abre solo ', h('b', null, '5 días después'), ' de cada cierre: el ', h('b', null, '5 de abril'), ' (enero–marzo), el ', h('b', null, '5 de julio'), ' (abril–junio), el ', h('b', null, '5 de octubre'), ' (julio–septiembre) y el ', h('b', null, '5 de enero'), ' con el recuento de todo el año anterior.', h('br'),
      'Si ese día no abres LocalFy, saldrá en cuanto lo abras y siempre queda aquí para verlo cuando quieras.',
      h('br'), h('br'), cloudLine(),
      since ? [h('br'), h('br'), `LocalFy registra tu historial de escucha desde el ${since.getDate()} de ${MONTHS[since.getMonth()]} de ${since.getFullYear()}.`] : null));
    return page;
  }

  window.Wrapped = { bannerCheck, accountChanged, migrate, onLoad, onLoop, onTime, persistNow, view, check, init, open, refreshBadge, close };
})();
