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
  const SLIDE_DURATION_MS = 6500;
  const TICK_MS = 50;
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
  const decMap = (m) => { const o = {}; if (m && typeof m === 'object') for (const k of Object.keys(m)) o[decK(k)] = m[k]; return o; };
  const fpMonth = (arr) => arr.length + ':' + arr.reduce((a, e) => a + (e[2] || 0) + (e[3] ? 1 : 0), 0);
  const fpMap = (m) => String(Object.keys(m || {}).length);

  async function cloudPull(me) {
    const cloud = unw(await api.socialWrappedGet()) || {};
    ensureState();
    // Si otra cuenta usó antes este aparato, sus datos no se mezclan con los de esta cuenta
    if (S.wrappedOwner && S.wrappedOwner !== me) { S.log = []; S.logMeta = {}; S.firstSeen = {}; S.wrapped = {}; S.wrappedSeen = {}; S.logStart = 0; }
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
    for (const e of S.log) if (Array.isArray(e)) (months[monthOf(e[0])] = months[monthOf(e[0])] || []).push(e);
    const jobs = [];
    for (const mk of Object.keys(months)) { const fp = fpMonth(months[mk]); if (C.fp['log/' + mk] !== fp) jobs.push(['log/' + mk, months[mk], fp]); }
    const maps = { meta: S.logMeta, first: S.firstSeen, seen: S.wrappedSeen };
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
    { const lt = typeof getTrack === 'function' ? getTrack(id) : null; if (lt && lt.local) { sess = null; return; } }   // lo local no entra al historial que se sube a la cuenta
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
        unlock: new Date(y, m1, lastDay.getDate()).getTime(),                    // 00:00 del último día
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
  const unlockText = (p) => `${p.lastDay} de ${MONTHS[p.lastMonth]} de ${p.year}`;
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
    const newTracks = new Map(), classicTracks = new Map();

    for (const [t, id, sec, c] of E) {
      secTotal += sec; if (c) playsTotal++;
      const inf = infoOf(id);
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
    // Géneros (top 3 + otros)
    const gens = [...byGenre.entries()].sort((a, b) => b[1] - a[1]);
    let gl = gens.slice(0, gens.length > 4 ? 3 : 4).map(([name, sec]) => ({ name, sec }));
    if (gens.length > 4) gl.push({ name: 'Otros', sec: gens.slice(3).reduce((s, x) => s + x[1], 0) });
    const gSum = gl.reduce((s, x) => s + x.sec, 0) || 1;
    let acc = 0;
    gl.forEach((x, i) => { x.pct = i === gl.length - 1 ? Math.max(0, 100 - acc) : Math.round((100 * x.sec) / gSum); acc += x.pct; x.color = x.name === 'Otros' ? '#a1a1aa' : GENRE_COLORS[i % GENRE_COLORS.length]; });
    gl = gl.filter((x) => x.pct > 0).map(({ name, pct, color }) => ({ name, pct, color }));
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
      topSong: { title: ti.title, artist: ti.artist, album: ti.album || 'Sin álbum', plays: Math.max(1, topT.plays || topT.n), color: ti.color },
      topArtist: { name: topA.name, minutes: Math.round(topA.sec / 60), sharePct: Math.round((100 * topA.sec) / (secTotal || 1)), uniqueArtists: arts.length, topTrack: infoOf(topATrackId).title },
      genres: gl.length ? gl : [{ name: 'Sin género', pct: 100, color: GENRE_COLORS[0] }],
      peakHour, hourDist: hours.map((v) => Math.round((v / hmax) * 1000) / 1000),
      newTracksPct: newPct, classicTracksPct: 100 - newPct,
      topDiscovery: bestOf(newTracks), topClassic: bestOf(classicTracks),
      streakDays: streak, weekendSharePct: Math.round((100 * weekendSec) / (secTotal || 1)),
      avgSessionMin: Math.max(1, Math.round(secTotal / 60 / Math.max(1, sessions))),
      keyMoment, computedAt: Date.now()
    };
  }

  function statsFor(p, now) {
    ensureState();
    if (now > p.end && S.wrapped[p.key]) return S.wrapped[p.key];
    const s = compute(p);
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
    timerId = setInterval(() => { check(); cloudTick(); }, 60 * 1000);
    setTimeout(() => { check(); cloudTick(); }, 1500);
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
  //  6. Diapositivas
  // ============================================================
  const SLIDES = [
    { name: '01 · Apertura' }, { name: '02 · Tiempo' }, { name: '03 · Canción #1' }, { name: '04 · Artista #1' }, { name: '05 · Géneros' },
    { name: '06 · Horario' }, { name: '07 · Novedades vs Clásicos' }, { name: '08 · Rachas' }, { name: '09 · Tarjeta Final' }
  ];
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
  const gradient = (hue, hue2) => `linear-gradient(to bottom right, hsl(${hue} 72% 46%), hsl(${hue2 == null ? hue : hue2} 68% 22%) 52%, #09090b)`;

  const W = { open: false, p: null, s: null, raw: null, slide: 0, progress: 0, paused: false, theme: 0, timer: 0, preview: false, keyFn: null };

  function renderSlide() {
    const s = W.s; const v = evaluateVariations(s);
    const stage = $('#wr-stage');
    $('#wr-counter').textContent = `0${W.slide + 1} / 09`;
    $('#wr-period').textContent = `${s.period} · ${v.scopeLabel}${W.preview ? ' · VISTA PREVIA' : ''}`;
    $('#wr-prev').disabled = W.slide === 0;
    $('#wr-nextlabel').textContent = W.slide === 8 ? 'Reiniciar' : 'Siguiente';
    const topHue = hueFrom(W.raw.topSong.title + W.raw.topSong.artist, W.raw.topSong.color);
    const artHue = hueFrom(W.raw.topArtist.name);
    const songGrad = gradient(topHue, (topHue + 40) % 360);
    const artGrad = gradient(artHue, (artHue + 30) % 360);
    const loopIcon = s.topSong.plays >= 100 ? 'fa-repeat' : s.topSong.plays < 30 ? 'fa-mug-hot' : (s.peakHour <= 4 ? 'fa-moon' : 'fa-compass');
    const periodTxt = s.isAnnual ? `todo ${s.year}` : `el trimestre Q${s.q} de ${s.year}`;

    let html = '', caption = '';
    switch (W.slide) {
      case 0:
        caption = `${v.scopeLabel} · ${v.activityTag}`;
        html = `
          <div class="w-full h-full bg-gradient-to-br from-[#1ED760]/25 via-[#121212] to-[#09090d] dot-grid px-6 sm:px-10 py-4 flex items-center justify-between gap-8">
            <div class="max-w-xl anim-up-1">
              <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#1ED760]/15 border border-[#1ED760]/40 text-[#1ED760] font-mono-code text-[11px] font-bold">
                <i class="fa-solid fa-wand-magic-sparkles"></i> ${v.scopeLabel.toUpperCase()} · ${v.activityTag.toUpperCase()}
              </span>
              <h1 class="font-display text-3xl sm:text-5xl font-extrabold text-white mt-3 leading-[1.06] tracking-tight">
                Tu historia en <span class="text-[#1ED760]">LocalFy</span>, sin salir de tu PC.
              </h1>
              <p class="text-sm sm:text-base text-zinc-300 mt-3 max-w-lg leading-relaxed">
                Lectura directa de tu historial local de ${periodTxt}. Todo privado, rápido y a tu medida.
              </p>
              <div class="mt-5 flex items-center gap-3">
                <button data-act="next" class="px-5 py-2.5 rounded-full bg-[#1ED760] hover:scale-[1.02] text-black font-extrabold text-xs sm:text-sm flex items-center gap-2 transition cursor-pointer">
                  <i class="fa-solid fa-play text-xs"></i> Ver diapositivas
                </button>
                <span class="text-[11px] font-mono-code text-zinc-400">Flechas ← / → o clic lateral</span>
              </div>
            </div>
            <div class="hidden md:grid grid-cols-2 gap-3 w-[320px] flex-shrink-0 anim-pop">
              <div class="col-span-2 bg-white/[0.05] border border-white/10 rounded-xl p-4 flex items-center justify-between">
                <div>
                  <p class="text-[10px] font-mono-code text-zinc-400 uppercase">Reproducciones</p>
                  <p class="font-display text-3xl font-extrabold text-white mt-0.5">${nf(s.playsTotal)}</p>
                </div>
                <i class="fa-solid fa-compact-disc text-3xl text-[#1ED760] anim-spin"></i>
              </div>
              <div class="bg-white/[0.05] border border-white/10 rounded-xl p-3.5">
                <p class="text-[10px] font-mono-code text-zinc-400 uppercase">Artistas</p>
                <p class="font-display text-2xl font-extrabold text-white mt-0.5">${nf(s.topArtist.uniqueArtists)}</p>
              </div>
              <div class="bg-white/[0.05] border border-white/10 rounded-xl p-3.5">
                <p class="text-[10px] font-mono-code text-zinc-400 uppercase">Racha máx</p>
                <p class="font-display text-2xl font-extrabold text-[#1ED760] mt-0.5">${s.streakDays}d</p>
              </div>
            </div>
          </div>`;
        break;

      case 1:
        caption = `${v.timeMode} (${nf(s.minutes)} min)`;
        html = `
          <div class="w-full h-full bg-gradient-to-br from-indigo-900/35 via-[#121212] to-[#09090d] dot-grid px-6 sm:px-10 py-4 flex items-center justify-between gap-8">
            <div class="max-w-xl anim-up-1">
              <span class="px-2.5 py-1 rounded-full bg-white/10 border border-white/15 font-mono-code text-[11px] font-bold text-[#1ED760]">${v.timeMode.toUpperCase()}</span>
              <h2 class="font-display text-2xl sm:text-3xl font-extrabold text-white mt-3 leading-snug">${v.timeTitle}</h2>
              <p class="font-display text-5xl sm:text-6xl font-extrabold text-white tracking-tight mt-3 leading-none">
                ${nf(s.minutes)}
                <span class="text-lg sm:text-xl font-bold text-[#1ED760] ml-1">MINUTOS</span>
              </p>
              <p class="text-sm text-zinc-300 mt-3 leading-relaxed">${v.timeSub}</p>
            </div>
            <div class="hidden sm:flex flex-col gap-3 w-[290px] flex-shrink-0 anim-pop">
              <div class="bg-black/45 border border-white/10 rounded-xl p-4">
                <p class="text-[10px] font-mono-code text-zinc-400 uppercase">Equivalencia</p>
                <p class="font-display text-3xl font-extrabold text-white mt-1">${v.hours} hrs</p>
                <p class="text-xs text-zinc-400 mt-1">Promedio ${(s.minutes / Math.max(1, s.playsTotal)).toFixed(1)} min por reproducción</p>
              </div>
              <div class="bg-black/45 border border-white/10 rounded-xl p-4">
                <p class="text-[10px] font-mono-code text-zinc-400 uppercase">Nivel de ritmo</p>
                <p class="text-sm font-extrabold text-[#1ED760] mt-1">${v.timeMode}</p>
              </div>
            </div>
          </div>`;
        break;

      case 2:
        caption = `${v.songMode} · ${s.topSong.plays} reproducciones`;
        html = `
          <div class="w-full h-full bg-gradient-to-r from-[#09090d] via-[#15151c] to-zinc-900 dot-grid px-6 sm:px-10 py-4 flex items-center justify-between gap-8">
            <div class="flex items-center gap-4 flex-shrink-0 anim-pop">
              <div class="hidden sm:flex w-36 h-36 rounded-full bg-zinc-950 border-4 border-zinc-800 items-center justify-center -mr-14 anim-spin shadow-xl">
                <div class="w-12 h-12 rounded-full border-2 border-zinc-900" style="background-image:${songGrad}"></div>
              </div>
              <div class="relative w-36 h-36 sm:w-44 sm:h-44 rounded-2xl border border-white/20 shadow-2xl flex flex-col items-center justify-center p-4" style="background-image:${songGrad}">
                <i class="fa-solid ${loopIcon} text-4xl sm:text-5xl text-white"></i>
                <span class="mt-3 px-2 py-0.5 rounded bg-black/50 font-mono-code text-[10px] font-bold text-white">CANCIÓN #1</span>
              </div>
            </div>
            <div class="flex-1 min-w-0 max-w-xl anim-up-1">
              <span class="px-2.5 py-1 rounded-full bg-[#1ED760]/15 border border-[#1ED760]/40 font-mono-code text-[11px] font-bold text-[#1ED760]">${v.songBadge}</span>
              <h2 class="font-display text-3xl sm:text-4xl font-extrabold text-white mt-2.5 leading-tight wr-clamp2">${s.topSong.title}</h2>
              <p class="text-base font-bold text-zinc-300 mt-0.5 truncate">${s.topSong.artist} <span class="text-zinc-500 font-normal text-sm">· ${s.topSong.album}</span></p>
              <p class="text-sm text-zinc-300 mt-3 leading-relaxed">${v.songDesc}</p>
              <div class="mt-4 inline-flex items-center gap-3 px-4 py-2 rounded-xl bg-white/[0.06] border border-white/10">
                <span class="font-display text-2xl font-extrabold text-[#1ED760]">${s.topSong.plays}</span>
                <span class="text-xs font-semibold text-zinc-300">reproducciones registradas</span>
              </div>
            </div>
          </div>`;
        break;

      case 3:
        caption = `${v.artistMode} · ${s.topArtist.name}`;
        html = `
          <div class="w-full h-full dot-grid px-6 sm:px-10 py-4 flex items-center justify-between gap-8" style="background-image:${artGrad}">
            <div class="flex items-center gap-5 sm:gap-7 anim-up-1 min-w-0">
              <div class="w-28 h-28 sm:w-36 sm:h-36 rounded-full bg-black/40 border-4 border-white/25 flex items-center justify-center flex-shrink-0 shadow-2xl">
                <span class="font-display text-5xl sm:text-6xl font-extrabold text-white">${esc(W.raw.topArtist.name.charAt(0).toUpperCase())}</span>
              </div>
              <div class="max-w-lg min-w-0">
                <span class="px-2.5 py-1 rounded-full bg-black/45 border border-white/15 font-mono-code text-[11px] font-bold text-[#1ED760]">${v.artistBadge}</span>
                <h2 class="font-display text-3xl sm:text-4xl font-extrabold text-white mt-2 leading-tight wr-clamp2">${s.topArtist.name}</h2>
                <p class="text-sm text-white/85 mt-2 leading-relaxed">${v.artistDesc}</p>
              </div>
            </div>
            <div class="hidden md:flex flex-col gap-2.5 w-[250px] flex-shrink-0 anim-pop">
              <div class="bg-black/45 backdrop-blur-sm border border-white/15 rounded-xl p-3.5">
                <p class="text-[10px] font-mono-code text-zinc-300 uppercase">Tiempo con el artista</p>
                <p class="font-display text-2xl font-extrabold text-white mt-0.5">${nf(s.topArtist.minutes)} min</p>
              </div>
              <div class="bg-black/45 backdrop-blur-sm border border-white/15 rounded-xl p-3.5">
                <p class="text-[10px] font-mono-code text-zinc-300 uppercase">Tema más puesto</p>
                <p class="text-xs font-extrabold text-[#1ED760] mt-1 truncate">${s.topArtist.topTrack}</p>
              </div>
            </div>
          </div>`;
        break;

      case 4:
        caption = `${v.genreMode} · Principal: ${s.genres[0].name} (${s.genres[0].pct}%)`;
        html = `
          <div class="w-full h-full bg-gradient-to-b from-purple-950/40 via-[#121212] to-[#09090d] dot-grid px-6 sm:px-10 py-4 flex flex-col justify-center">
            <div class="flex flex-wrap items-end justify-between gap-2 mb-4 anim-up-1">
              <div>
                <span class="px-2.5 py-0.5 rounded-full bg-white/10 font-mono-code text-[11px] font-bold text-[#1ED760]">${v.genreBadge}</span>
                <h2 class="font-display text-2xl sm:text-3xl font-extrabold text-white mt-1.5">Géneros y estilos dominantes</h2>
              </div>
              <p class="text-xs sm:text-sm text-zinc-300 max-w-md">${v.genreDesc}</p>
            </div>
            <div class="w-full h-6 bg-black/60 p-1 rounded-full border border-white/10 flex gap-1 mb-4 anim-pop">
              ${s.genres.map((g) => `<div style="width: ${g.pct}%; background-color: ${g.color};" class="h-full rounded-full transition-all duration-500" title="${g.name}: ${g.pct}%"></div>`).join('')}
            </div>
            <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 anim-up-2">
              ${s.genres.map((g) => `
                <div class="bg-white/[0.05] border border-white/10 rounded-xl p-3.5">
                  <div class="flex items-center gap-2">
                    <span class="w-2.5 h-2.5 rounded-full flex-shrink-0" style="background-color: ${g.color};"></span>
                    <p class="text-xs font-extrabold text-white truncate">${g.name}</p>
                  </div>
                  <p class="font-display text-2xl font-extrabold text-white mt-2">${g.pct}%</p>
                </div>`).join('')}
            </div>
          </div>`;
        break;

      case 5: {
        caption = `${v.timeOfDayMode} · Hora peak ${v.hourStr}`;
        const dist = s.hourDist || new Array(24).fill(0);
        const mx = Math.max(...dist, 0.0001);
        const hoursArr = Array.from({ length: 24 }, (_, idx) => {
          const heightPct = Math.max(12, Math.round((100 * dist[idx]) / mx));
          const active = idx === s.peakHour;
          return `
            <div class="flex-1 flex flex-col items-center gap-1 h-full justify-end">
              <div class="w-full rounded-t ${active ? 'bg-[#1ED760]' : 'bg-white/20'}" style="height: ${heightPct}%;"></div>
              <span class="text-[9px] font-mono-code ${active ? 'text-[#1ED760] font-bold' : 'text-zinc-500'}">${idx % 4 === 0 ? String(idx).padStart(2, '0') : ''}</span>
            </div>`;
        }).join('');
        html = `
          <div class="w-full h-full bg-gradient-to-br from-slate-900 via-[#121212] to-[#09090d] dot-grid px-6 sm:px-10 py-4 flex items-center justify-between gap-8">
            <div class="max-w-md anim-up-1">
              <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/10 font-mono-code text-[11px] font-bold text-[#1ED760]">
                <i class="fa-solid ${v.timeIcon}"></i> ${v.timeOfDayBadge}
              </span>
              <h2 class="font-display text-3xl sm:text-4xl font-extrabold text-white mt-2.5">Peak a las ${v.hourStr}</h2>
              <p class="text-sm text-zinc-300 mt-2 leading-relaxed">${v.timeOfDayDesc}</p>
            </div>
            <div class="hidden sm:flex flex-1 flex-col bg-black/45 border border-white/10 rounded-2xl p-4 h-[230px] max-w-lg anim-pop">
              <div class="flex items-center justify-between text-[11px] font-mono-code text-zinc-400 mb-2">
                <span>CURVA DE ESCUCHA (00H – 23H)</span>
                <span class="text-[#1ED760] font-bold">PEAK ${v.hourStr}</span>
              </div>
              <div class="flex-1 flex items-end gap-1 pt-2">${hoursArr}</div>
            </div>
          </div>`;
        break;
      }

      case 6:
        caption = `${v.discoveryMode} · ${s.newTracksPct}% novedades / ${s.classicTracksPct}% clásicos`;
        html = `
          <div class="w-full h-full bg-gradient-to-br from-emerald-950/35 via-[#121212] to-[#09090d] dot-grid px-6 sm:px-10 py-4 flex flex-col justify-center">
            <div class="mb-4 anim-up-1">
              <span class="px-2.5 py-0.5 rounded-full bg-white/10 font-mono-code text-[11px] font-bold text-[#1ED760]">${v.discoveryBadge}</span>
              <h2 class="font-display text-2xl sm:text-3xl font-extrabold text-white mt-1.5">Descubrimientos vs. Clásicos</h2>
              <p class="text-xs sm:text-sm text-zinc-300 mt-1">${v.discoveryDesc}</p>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 anim-up-2">
              <div class="bg-white/[0.05] border border-white/10 rounded-2xl p-4">
                <div class="flex items-center justify-between">
                  <span class="text-xs font-mono-code uppercase text-[#1ED760] font-bold">Novedades</span>
                  <span class="font-display text-2xl font-extrabold text-white">${s.newTracksPct}%</span>
                </div>
                <div class="w-full h-2 bg-black/50 rounded-full mt-2 overflow-hidden"><div class="h-full bg-[#1ED760] rounded-full" style="width: ${s.newTracksPct}%;"></div></div>
                <p class="text-xs text-zinc-400 mt-3">Hallazgo destacado:</p>
                <p class="text-sm font-bold text-white truncate">${s.topDiscovery}</p>
              </div>
              <div class="bg-white/[0.05] border border-white/10 rounded-2xl p-4">
                <div class="flex items-center justify-between">
                  <span class="text-xs font-mono-code uppercase text-amber-300 font-bold">Clásicos</span>
                  <span class="font-display text-2xl font-extrabold text-white">${s.classicTracksPct}%</span>
                </div>
                <div class="w-full h-2 bg-black/50 rounded-full mt-2 overflow-hidden"><div class="h-full bg-amber-400 rounded-full" style="width: ${s.classicTracksPct}%;"></div></div>
                <p class="text-xs text-zinc-400 mt-3">Clásico infaltable:</p>
                <p class="text-sm font-bold text-white truncate">${s.topClassic}</p>
              </div>
            </div>
          </div>`;
        break;

      case 7:
        caption = `${v.streakMode} · ${W.raw.keyMoment}`;
        html = `
          <div class="w-full h-full bg-gradient-to-br from-amber-950/30 via-[#121212] to-[#09090d] dot-grid px-6 sm:px-10 py-4 flex flex-col justify-center">
            <div class="mb-4 anim-up-1">
              <span class="px-2.5 py-0.5 rounded-full bg-white/10 font-mono-code text-[11px] font-bold text-[#1ED760]">${v.streakBadge}</span>
              <h2 class="font-display text-2xl sm:text-3xl font-extrabold text-white mt-1.5">Rachas y momentos clave</h2>
              <p class="text-xs sm:text-sm text-zinc-300 mt-1">${v.streakDesc}</p>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-3.5 anim-up-2">
              <div class="bg-white/[0.05] border border-white/10 rounded-xl p-4">
                <p class="text-[10px] font-mono-code text-zinc-400 uppercase">Racha más larga</p>
                <p class="font-display text-3xl font-extrabold text-[#1ED760] mt-1">${s.streakDays} días</p>
              </div>
              <div class="bg-white/[0.05] border border-white/10 rounded-xl p-4">
                <p class="text-[10px] font-mono-code text-zinc-400 uppercase">Fines de semana</p>
                <p class="font-display text-3xl font-extrabold text-white mt-1">${s.weekendSharePct}%</p>
              </div>
              <div class="bg-white/[0.05] border border-white/10 rounded-xl p-4">
                <p class="text-[10px] font-mono-code text-zinc-400 uppercase">Sesión promedio</p>
                <p class="font-display text-3xl font-extrabold text-white mt-1">${s.avgSessionMin} min</p>
              </div>
            </div>
            <div class="mt-3.5 px-4 py-2.5 rounded-xl bg-[#1ED760]/10 border border-[#1ED760]/30 flex items-center gap-2.5 text-xs sm:text-sm anim-pop">
              <i class="fa-solid fa-bolt text-[#1ED760]"></i>
              <span class="font-bold text-white">${s.keyMoment}</span>
            </div>
          </div>`;
        break;

      case 8: {
        const th = CARD_THEMES[W.theme];
        caption = `Tarjeta final · Tema ${th.name}`;
        html = `
          <div class="w-full h-full bg-[#121212] dot-grid px-6 sm:px-10 py-3.5 flex items-center justify-center gap-8">
            <div style="background: linear-gradient(155deg, ${th.c1} 0%, ${th.c2} 48%, ${th.c3} 100%);" class="w-[270px] sm:w-[295px] h-full max-h-[430px] rounded-2xl p-4 sm:p-5 flex flex-col justify-between border border-white/25 shadow-2xl flex-shrink-0 anim-pop">
              <div class="flex items-center justify-between text-white">
                <span class="font-display font-extrabold text-xs flex items-center gap-1.5"><i class="fa-solid fa-wave-square"></i> LocalFy</span>
                <span class="px-2 py-0.5 rounded-full bg-black/40 font-mono-code text-[10px] font-bold">${s.period}</span>
              </div>
              <div class="min-w-0">
                <p class="text-[10px] font-mono-code uppercase text-white/75">Canción #1</p>
                <p class="font-display text-lg font-extrabold text-white leading-tight truncate">${s.topSong.title}</p>
                <p class="text-xs text-white/85 truncate">${s.topSong.artist} · ${s.topSong.plays} plays</p>
                <p class="text-[10px] font-mono-code uppercase text-white/75 mt-3">Artista #1</p>
                <p class="font-display text-base font-extrabold text-white truncate">${s.topArtist.name}</p>
              </div>
              <div class="bg-black/40 rounded-xl p-3 border border-white/15 flex items-center justify-between text-white">
                <div>
                  <p class="text-[9px] font-mono-code uppercase text-white/70">Tiempo</p>
                  <p class="font-display text-lg font-extrabold">${nf(s.minutes)}m</p>
                </div>
                <div class="text-right">
                  <p class="text-[9px] font-mono-code uppercase text-white/70">Estilo</p>
                  <p class="text-xs font-extrabold">${v.timeOfDayMode}</p>
                </div>
              </div>
            </div>
            <div class="hidden sm:flex flex-col max-w-xs gap-4 anim-up-1">
              <div>
                <span class="font-mono-code text-[11px] font-bold text-[#1ED760] uppercase">RESUMEN FINAL</span>
                <h2 class="font-display text-2xl sm:text-3xl font-extrabold text-white mt-1">Listo para guardar</h2>
                <p class="text-xs sm:text-sm text-zinc-300 mt-1.5 leading-relaxed">Cambia el color de tu tarjeta y descárgala en PNG directamente en tu PC.</p>
              </div>
              <div class="flex flex-wrap gap-1.5">
                ${CARD_THEMES.map((item, idx) => `
                  <button data-theme="${idx}" class="px-2.5 py-1.5 rounded-lg border text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${idx === W.theme ? 'bg-white/15 border-[#1ED760] text-white' : 'bg-white/[0.04] border-white/10 text-zinc-400 hover:text-white'}">
                    <span class="w-3 h-3 rounded-full" style="background: ${item.c1};"></span><span>${item.name}</span>
                  </button>`).join('')}
              </div>
              <button data-act="png" class="w-full py-2.5 px-4 rounded-full bg-[#1ED760] hover:brightness-110 text-black font-extrabold text-xs sm:text-sm flex items-center justify-center gap-2 transition cursor-pointer">
                <i class="fa-solid fa-download"></i><span>Descargar PNG</span>
              </button>
            </div>
          </div>`;
        break;
      }
    }
    stage.innerHTML = html;
    $('#wr-caption').textContent = caption.replace(/&amp;|&lt;|&gt;|&quot;|&#39;/g, (m) => ({ '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" }[m]));
    renderBars();
  }

  function renderBars() {
    const c = $('#wr-bars');
    c.innerHTML = SLIDES.map((sl, idx) => {
      const pct = idx < W.slide ? 100 : idx === W.slide ? W.progress : 0;
      return `<div data-go="${idx}" title="${sl.name}" class="h-1.5 flex-1 bg-white/20 hover:bg-white/35 rounded-full overflow-hidden cursor-pointer transition"><div id="wr-bar-${idx}" class="h-full bg-[#1ED760] rounded-full" style="width:${pct}%"></div></div>`;
    }).join('');
  }

  function nextSlide() { W.progress = 0; W.slide = W.slide < SLIDES.length - 1 ? W.slide + 1 : 0; W.paused = false; syncPause(); renderSlide(); }
  function prevSlide() { if (W.slide > 0) { W.slide--; W.progress = 0; W.paused = false; syncPause(); renderSlide(); } }
  function goSlide(i) { W.slide = i; W.progress = 0; W.paused = false; syncPause(); renderSlide(); }
  function togglePause() { W.paused = !W.paused; syncPause(); }
  function syncPause() {
    const root = $('#wrapped'); if (!root) return;
    root.classList.toggle('is-paused', W.paused);
    const icon = $('#wr-pause-icon'), label = $('#wr-pause-label');
    if (icon) icon.className = `fa-solid ${W.paused ? 'fa-play' : 'fa-pause'} text-[10px]`;
    if (label) label.textContent = W.paused ? 'Seguir' : 'Pausa';
  }
  function loop() {
    clearInterval(W.timer);
    W.timer = setInterval(() => {
      if (W.paused) return;
      W.progress += (TICK_MS / SLIDE_DURATION_MS) * 100;
      const bar = document.getElementById(`wr-bar-${W.slide}`);
      if (bar) bar.style.width = `${Math.min(100, W.progress)}%`;
      if (W.progress >= 100) {
        if (W.slide < SLIDES.length - 1) { W.progress = 0; W.slide++; renderSlide(); }
        else { W.progress = 100; W.paused = true; syncPause(); }
      }
    }, TICK_MS);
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

  // ---------- Abrir / cerrar ----------
  function open(p, opts = {}) {
    if (!acct()) { toast('Necesitas una cuenta de Amigos para ver tu Wrapped.'); return false; }
    const now = Date.now();
    const raw = opts.stats || statsFor(p, now);
    if (!raw) { toast('Aún no hay escuchas registradas en este periodo'); return false; }
    close(true);
    ensureState();
    if (!opts.preview) { S.wrappedSeen[p.key] = now; persistNow(); refreshBadge(); }
    W.open = true; W.p = p; W.raw = raw; W.s = escDeep(raw); W.slide = 0; W.progress = 0; W.paused = false; W.preview = !!opts.preview;
    const root = document.createElement('div');
    root.id = 'wrapped';
    root.innerHTML = `
      <div id="wr-glow" class="absolute inset-0 pointer-events-none opacity-35" style="background: radial-gradient(circle at 20% 20%, rgba(30, 215, 96, 0.22), transparent 45%), radial-gradient(circle at 80% 80%, rgba(139, 92, 246, 0.18), transparent 45%);"></div>
      <section aria-label="LocalFy Wrapped" class="relative z-10 w-full max-w-[1160px] h-full max-h-[680px] bg-[#121212] border border-white/10 rounded-2xl shadow-[0_24px_80px_rgba(0,0,0,0.85)] flex flex-col overflow-hidden">
        <header class="px-4 sm:px-5 pt-3.5 pb-2.5 bg-black/45 border-b border-white/10 flex flex-col gap-2.5 flex-shrink-0">
          <div class="flex items-center gap-2">
            <div id="wr-bars" class="flex-1 flex gap-1.5"></div>
            <span id="wr-counter" class="text-[11px] font-mono-code font-bold text-zinc-400">01 / 09</span>
          </div>
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <div class="flex items-center gap-2 min-w-0">
              <span class="hidden sm:inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-[#1ED760]/15 text-[#1ED760] font-mono-code text-[10px] font-bold">
                <i class="fa-solid fa-wave-square"></i> LOCALFY WRAPPED
              </span>
              <span id="wr-period" class="text-[11px] font-mono-code text-zinc-400 truncate"></span>
            </div>
            <div class="flex items-center gap-1.5">
              <button data-act="pause" id="wr-pause" class="h-7 px-2.5 rounded-full bg-white/10 hover:bg-white/15 text-zinc-200 text-[11px] font-bold flex items-center gap-1 transition cursor-pointer" title="Pausar / Reanudar (Espacio)">
                <i id="wr-pause-icon" class="fa-solid fa-pause text-[10px]"></i>
                <span id="wr-pause-label" class="hidden md:inline">Pausa</span>
              </button>
              <button data-act="close" class="h-7 px-2.5 rounded-full bg-white/10 hover:bg-white/20 text-zinc-200 text-[11px] font-bold flex items-center gap-1 transition cursor-pointer" title="Cerrar (Esc)">
                <i class="fa-solid fa-xmark text-[11px]"></i>
                <span class="hidden sm:inline">Cerrar</span>
              </button>
            </div>
          </div>
        </header>
        <div class="relative flex-1 min-h-0 overflow-hidden">
          <div id="wr-stage" class="absolute inset-0 overflow-hidden"></div>
          <div data-act="prev" class="wr-zone wr-zone-l" title="Anterior"></div>
          <div data-act="next" class="wr-zone wr-zone-r" title="Siguiente"></div>
        </div>
        <footer class="px-4 sm:px-5 py-2.5 bg-black/45 border-t border-white/10 flex items-center justify-between gap-3 flex-shrink-0">
          <button data-act="prev" id="wr-prev" class="h-8 px-3.5 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-bold flex items-center gap-1.5 transition cursor-pointer">
            <i class="fa-solid fa-arrow-left text-[11px]"></i><span>Anterior</span>
          </button>
          <div class="hidden sm:flex items-center gap-2 text-xs text-zinc-400 truncate max-w-xl">
            <span class="px-2 py-0.5 rounded bg-white/10 text-[#1ED760] font-mono-code text-[10px] font-bold flex-shrink-0">VARIACIÓN</span>
            <span id="wr-caption" class="truncate text-zinc-300"></span>
          </div>
          <button data-act="next" class="h-8 px-4 rounded-full bg-[#1ED760] hover:brightness-110 text-black text-xs font-extrabold flex items-center gap-1.5 transition cursor-pointer">
            <span id="wr-nextlabel">Siguiente</span><i class="fa-solid fa-arrow-right text-[11px]"></i>
          </button>
        </footer>
      </section>`;
    root.addEventListener('click', onClick);
    document.body.appendChild(root);
    W.keyFn = onKey; addEventListener('keydown', W.keyFn, true);
    renderSlide(); syncPause(); loop();
    return true;
  }
  function close(silent) {
    clearInterval(W.timer);
    if (W.keyFn) { removeEventListener('keydown', W.keyFn, true); W.keyFn = null; }
    const root = document.getElementById('wrapped'); if (root) root.remove();
    W.open = false;
    if (!silent && typeof rerender === 'function' && route && route.name === 'wrapped') rerender(true);
  }
  function onClick(e) {
    const t = e.target.closest('[data-act],[data-go],[data-theme]'); if (!t) return;
    if (t.dataset.go != null) return goSlide(Number(t.dataset.go));
    if (t.dataset.theme != null) { W.theme = Number(t.dataset.theme); return renderSlide(); }
    const a = t.dataset.act;
    if (a === 'next') nextSlide(); else if (a === 'prev') prevSlide(); else if (a === 'pause') togglePause();
    else if (a === 'close') close(); else if (a === 'png') exportPng();
  }
  function onKey(e) {
    if (!W.open) return;
    if (e.key === 'ArrowRight') { nextSlide(); }
    else if (e.key === 'ArrowLeft') { prevSlide(); }
    else if (e.code === 'Space') { togglePause(); }
    else if (e.key === 'Escape') { close(); }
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
      page.append(h('div', { class: 'wr-next' },
        h('div', { class: 'wr-next-l' },
          h('div', { class: 'wr-kicker' }, 'PRÓXIMO WRAPPED'),
          h('div', { class: 'wr-next-t' }, periodName(next)),
          h('div', { class: 'wr-next-s' }, `Se desbloquea el ${unlockText(next)} · faltan ${daysUntil(next.unlock, now)} ${daysUntil(next.unlock, now) === 1 ? 'día' : 'días'}`),
          h('div', { class: 'wr-prog' }, h('i', { style: { width: prog + '%' } }))),
        h('button', {
          class: 'btn ghost sm', disabled: !hasData,
          title: hasData ? 'Mira cómo va tu recuento con lo escuchado hasta hoy' : 'Escucha algo de música para tener una vista previa',
          onClick: () => open(next, { preview: true, stats: compute(next) })
        }, h('span', null, 'Vista previa con mis datos de hoy'))));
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
      'Se abre solo el ', h('b', null, '31 de marzo'), ' (enero–marzo), el ', h('b', null, '30 de junio'), ' (abril–junio), el ', h('b', null, '30 de septiembre'), ' (julio–septiembre) y el ', h('b', null, '31 de diciembre'), ' con el recuento de todo el año.', h('br'),
      'Si ese día no abres LocalFy, saldrá en cuanto lo abras y siempre queda aquí para verlo cuando quieras.',
      h('br'), h('br'), cloudLine(),
      since ? [h('br'), h('br'), `LocalFy registra tu historial de escucha desde el ${since.getDate()} de ${MONTHS[since.getMonth()]} de ${since.getFullYear()}.`] : null));
    return page;
  }

  window.Wrapped = { accountChanged, migrate, onLoad, onLoop, onTime, persistNow, view, check, init, open, refreshBadge, close };
})();
