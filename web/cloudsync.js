// LocalFy · Sincronización de la cuenta entre dispositivos (PC y Android).
// Todo lo que cambias con tu cuenta (me gusta, playlists, recientes, reproducciones, canvas) se guarda en la nube
// en  usersync/<usuario>/...  y se aplica en TODOS los aparatos donde esa misma cuenta tenga la sesión iniciada.
// Otras cuentas nunca ven ni reciben estos datos.
//
// Cómo se resuelven los cambios hechos a la vez en dos aparatos:
//  · Cada elemento (una canción con «me gusta», una playlist, un canvas…) lleva su propia hora de cambio.
//  · Al sincronizar gana el cambio más reciente de ese elemento; borrar deja una «marca de borrado» para que el otro aparato también lo borre.
//  · Las reproducciones (contador) se fusionan quedándose con el número mayor.
(() => {
  'use strict';
  const POLL_MS = 12000;          // cada cuánto pregunta si otro aparato cambió algo (pantalla visible)
  const POLL_HIDDEN_MS = 60000;   // con la app en segundo plano
  const FULL_PULL_MS = 5 * 60e3;  // cada tanto baja todo aunque nada avise (red de seguridad)
  const PUSH_DELAY = 1500;        // espera tras un cambio antes de subirlo (agrupa varios)
  const CHUNK = 300;              // elementos por envío

  const encK = (k) => String(k).replace(/[.$#\[\]\/%]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'));
  const decK = (k) => String(k).replace(/%([0-9A-F]{2})/g, (_m, x) => String.fromCharCode(parseInt(x, 16)));
  const unw = (r) => { if (!r || !r.ok) throw new Error((r && r.error) || 'No se pudo completar la acción.'); return r.data; };
  const asList = (v) => (Array.isArray(v) ? v : (v && typeof v === 'object' ? Object.values(v) : []));
  const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
  // Portada personalizada: «#color|data:image/…;base64,…» (la reduce y arma app.js)
  const COVER_RE = /^#?[0-9a-fA-F]{0,6}\|data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+\/=]+$/;
  const validCover = (v) => typeof v === 'string' && v.length <= 100000 && COVER_RE.test(v);
  const acct = () => { try { const s = window.Social && window.Social.snap && window.Social.snap(); return (s && s.me) || ''; } catch { return ''; } };

  // ---------- Colecciones que se sincronizan ----------
  // read():  devuelve { clave: valor } con lo que hay en este aparato
  // norm(v): limpia un valor que llegó de la nube (Firebase cambia arreglos vacíos, etc.)
  // apply(): reconstruye el estado de la app a partir del mapa ya fusionado
  const COLS = {
    likes: {
      keys: ['likes'],
      read: () => { const o = {}; for (const id of S.likes || []) o[id] = 1; return o; },
      norm: () => 1,
      apply: (o, m) => {
        const ids = Object.keys(o).sort((a, b) => Math.abs(m.t[b] || 0) - Math.abs(m.t[a] || 0));   // el más reciente primero
        S.likes = ids; S.likeSet = new Set(ids);
      }
    },
    playlists: {
      keys: ['playlists'],
      read: () => { const o = {}; for (const p of S.playlists || []) if (p && p.id) o[p.id] = { n: String(p.name || ''), i: (p.ids || []).slice(), c: Number(p.created) || 0, ...(validCover(p.cv) ? { v: p.cv } : {}) }; return o; },
      norm: (v) => ({ n: str(v && v.n, 80) || 'Playlist', i: asList(v && v.i).filter((x) => typeof x === 'string' && x).slice(0, 5000), c: Number(v && v.c) || 0, v: validCover(v && v.v) ? v.v : '' }),
      apply: (o) => {
        const old = new Map((S.playlists || []).map((p) => [p.id, p]));
        const list = Object.keys(o).map((id) => {
          const p = old.get(id) || { id };
          p.name = o[id].n; p.ids = o[id].i.slice(); p.created = o[id].c || p.created || 0;
          if (o[id].v) p.cv = o[id].v; else delete p.cv;
          return p;
        });
        list.sort((a, b) => (a.created || 0) - (b.created || 0));
        S.playlists = list;
      }
    },
    recents: {
      keys: ['recents'],
      read: () => (S.recents && S.recents.length ? { r: S.recents.slice(0, 60) } : {}),
      norm: (v) => asList(v).filter((x) => typeof x === 'string' && x).slice(0, 60),
      apply: (o) => { S.recents = o.r || []; }
    },
    plays: {
      keys: ['plays'], byValue: true,        // gana el contador mayor, nunca se resta
      read: () => { const o = {}; for (const k of Object.keys(S.plays || {})) { const n = Number(S.plays[k]); if (n > 0) o[k] = n; } return o; },
      norm: (v) => Math.max(0, Math.floor(Number(v) || 0)),
      apply: (o) => { S.plays = o; }
    },
    canvasTrack: {
      keys: ['canvasTrack'],
      read: () => { const o = {}; for (const k of Object.keys(S.canvasTrack || {})) if (typeof S.canvasTrack[k] === 'string' && S.canvasTrack[k] && !S.canvasTrack[k].startsWith('lfloc:')) o[k] = S.canvasTrack[k]; return o; },
      norm: (v) => str(v, 1000),
      apply: (o) => { S.canvasTrack = o; }
    },
    coverTrack: {
      keys: ['coverTrack'],
      read: () => { const o = {}; for (const k of Object.keys(S.coverTrack || {})) if (validCover(S.coverTrack[k])) o[k] = S.coverTrack[k]; return o; },
      norm: (v) => (validCover(v) ? v : ''),
      apply: (o) => { S.coverTrack = o; }
    },
    coverAlbum: {
      keys: ['coverAlbum'],
      read: () => { const o = {}; for (const k of Object.keys(S.coverAlbum || {})) if (validCover(S.coverAlbum[k])) o[k] = S.coverAlbum[k]; return o; },
      norm: (v) => (validCover(v) ? v : ''),
      apply: (o) => { S.coverAlbum = o; }
    },
    colorAlbum: {
      keys: ['colorAlbum'],
      read: () => { const o = {}; for (const k of Object.keys(S.colorAlbum || {})) if (/^#[0-9a-f]{6}$/i.test(S.colorAlbum[k])) o[k] = S.colorAlbum[k]; return o; },
      norm: (v) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : ''),
      apply: (o) => { S.colorAlbum = o; }
    },
    coverArtist: {
      keys: ['coverArtist'],
      read: () => { const o = {}; for (const k of Object.keys(S.coverArtist || {})) if (validCover(S.coverArtist[k])) o[k] = S.coverArtist[k]; return o; },
      norm: (v) => (validCover(v) ? v : ''),
      apply: (o) => { S.coverArtist = o; }
    },
    canvasAlbum: {
      keys: ['canvasAlbum'],
      read: () => { const o = {}; for (const k of Object.keys(S.canvasAlbum || {})) if (typeof S.canvasAlbum[k] === 'string' && S.canvasAlbum[k] && !S.canvasAlbum[k].startsWith('lfloc:')) o[k] = S.canvasAlbum[k]; return o; },
      norm: (v) => str(v, 1000),
      apply: (o) => { S.canvasAlbum = o; }
    }
  };
  const NAMES = Object.keys(COLS);

  // ---------- Estado de sincronización (se guarda en el aparato: S.cs) ----------
  //  t: hora del último cambio de cada elemento (negativa = borrado)   s: «firma» de lo último visto   p: hora ya subida a la nube
  const meta = () => {
    if (!S.cs || typeof S.cs !== 'object' || typeof S.cs.c !== 'object') S.cs = { c: {} };
    return S.cs;
  };
  const mc = (name) => { const m = meta(); return (m.c[name] = m.c[name] || { t: {}, s: {}, p: {} }); };
  const C = { me: '', ok: false, busy: false, again: false, dirty: true, ts: -1, lastFull: 0, at: 0, err: '', pushT: 0, timer: 0 };

  function persist() {
    const patch = { cs: S.cs, csOwner: S.csOwner || '' };
    for (const n of NAMES) for (const k of COLS[n].keys) patch[k] = S[k];
    try { api.saveState(patch); } catch { /* sin puente */ }
  }

  // Detecta lo que cambió en este aparato desde la última vez y le pone hora
  function stamp(name) {
    const def = COLS[name], m = mc(name), cur = def.read(), keys = Object.keys(cur);
    const firstTime = !m.init;       // primera vez: lo que ya había se marca como «antiguo» para que lo de la nube mande
    keys.forEach((k, idx) => {
      const sig = JSON.stringify(cur[k]);
      if (m.s[k] === sig) return;
      m.s[k] = sig;
      // Un cambio siempre es posterior al último estado visto de ese elemento (aunque la hora de este aparato vaya atrasada)
      m.t[k] = def.byValue ? Number(cur[k]) || 0 : (firstTime ? 1 + (keys.length - idx) : Math.max(Date.now(), Math.abs(m.t[k] || 0) + 1));
    });
    for (const k of Object.keys(m.s)) {
      if (k in cur) continue;
      delete m.s[k];
      if (!def.byValue) m.t[k] = -Math.max(Date.now(), Math.abs(m.t[k] || 0) + 1);      // marca de borrado
    }
    m.init = 1;
  }

  // Mezcla lo que hay en la nube con lo de este aparato. Devuelve true si cambió algo aquí.
  function pull(name, remote) {
    const def = COLS[name], m = mc(name), cur = def.read();
    let changed = false;
    const r = remote && typeof remote === 'object' ? remote : {};
    for (const ek of Object.keys(r)) {
      const k = decK(ek), e = r[ek];
      if (!e || typeof e !== 'object') continue;
      const rt = Number(e.t) || 0;
      if (!rt) continue;
      const lt = m.t[k] || 0;
      const newer = def.byValue ? rt > lt : Math.abs(rt) > Math.abs(lt);
      if (!newer) continue;
      if (rt < 0) {
        if (k in cur) { delete cur[k]; changed = true; }
        delete m.s[k];
      } else {
        const v = def.norm(e.v);
        if (v === '') continue;          // dato inválido: se ignora
        if (JSON.stringify(cur[k]) !== JSON.stringify(v)) { cur[k] = v; changed = true; }
        m.s[k] = JSON.stringify(v);
      }
      m.t[k] = rt; m.p[k] = Math.abs(rt);
    }
    if (changed) def.apply(cur, m);
    return changed;
  }

  // Sube lo que este aparato cambió y la nube aún no tiene
  function collectPush() {
    const batch = {}; const sent = [];
    for (const name of NAMES) {
      const def = COLS[name], m = mc(name), cur = def.read();
      for (const k of Object.keys(m.t)) {
        const t = m.t[k];
        if (Math.abs(t) <= (m.p[k] || 0)) continue;
        if (t > 0 && !(k in cur)) continue;
        (batch[name] = batch[name] || {})[encK(k)] = t < 0 ? { t } : { v: cur[k], t };
        sent.push([name, k, Math.abs(t)]);
      }
    }
    return { batch, sent };
  }
  async function push() {
    const { batch, sent } = collectPush();
    if (!sent.length) return false;
    // se manda en tandas por tamaño (las portadas pesan más que lo demás)
    const flat = [];
    for (const name of Object.keys(batch)) for (const ek of Object.keys(batch[name])) flat.push([name, ek, batch[name][ek]]);
    let part = {}, size = 0, count = 0;
    const flush = async () => {
      if (!count) return;
      const ts = unw(await api.socialSyncPush(part));
      if (typeof ts === 'number') C.ts = ts;
      part = {}; size = 0; count = 0;
    };
    for (const [name, ek, val] of flat) {
      const n = JSON.stringify(val).length + ek.length + 20;
      if (count && (size + n > 1.5e6 || count >= CHUNK)) await flush();
      (part[name] = part[name] || {})[ek] = val; size += n; count++;
    }
    await flush();
    for (const [name, k, t] of sent) mc(name).p[k] = t;
    return true;
  }

  function wipeLocal() {
    S.likes = []; S.likeSet = new Set(); S.playlists = []; S.recents = []; S.plays = {}; S.canvasTrack = {}; S.canvasAlbum = {}; S.coverTrack = {}; S.coverAlbum = {}; S.coverArtist = {}; S.colorAlbum = {};
    S.cs = { c: {} };
  }
  function repaint(covers) {
    try { if (covers && typeof buildIndex === 'function') buildIndex(); } catch { /* sin biblioteca */ }
    try { if (typeof refreshLikes === 'function') refreshLikes(); } catch { /* sin pantalla */ }
    try { if (typeof renderSidebar === 'function') renderSidebar(); } catch { /* sin pantalla */ }
    try { if (typeof softRerender === 'function') softRerender(); else if (typeof rerender === 'function') rerender(true); } catch { /* sin pantalla */ }
    try { if (window.Profile && window.Profile.playlistsChanged) window.Profile.playlistsChanged(); } catch { /* sin perfil */ }
  }

  async function tick(force) {
    const me = acct();
    if (!me) { C.ok = false; C.me = ''; return; }
    if (C.busy) { C.again = true; return; }
    C.busy = true;
    let changedHere = false, coversChanged = false;
    try {
      if (C.me !== me) { C.me = me; C.ok = false; C.ts = -1; }
      // Si otra cuenta usó antes este aparato, sus datos no se mezclan con los de esta cuenta
      if (S.csOwner && S.csOwner !== me) { wipeLocal(); changedHere = true; coversChanged = true; }
      S.csOwner = me;
      if (C.dirty || !C.ok) { for (const n of NAMES) stamp(n); C.dirty = false; }
      const ts = unw(await api.socialSyncTs());
      const stale = !C.ok || force || ts !== C.ts || Date.now() - C.lastFull > FULL_PULL_MS;
      if (stale) {
        const all = unw(await api.socialSyncAll()) || {};
        for (const n of NAMES) if (pull(n, all[n])) { changedHere = true; if (n === 'coverTrack' || n === 'coverAlbum' || n === 'colorAlbum') coversChanged = true; }
        C.ts = typeof all.ts === 'number' ? all.ts : ts;
        C.lastFull = Date.now(); C.ok = true;
      }
      await push();
      C.at = Date.now(); C.err = '';
    } catch (e) { C.err = String((e && e.message) || e || 'sin conexión'); }
    persist();
    C.busy = false;
    if (changedHere) repaint(coversChanged);
    if (C.again) { C.again = false; setTimeout(() => tick(), 300); }
  }

  // Lo llama app.js cada vez que se guarda algo
  function changed(keys) {
    if (keys && keys.length && !keys.some((k) => NAMES.includes(k))) return;
    C.dirty = true;
    if (!acct() || C.pushT) return;
    C.pushT = setTimeout(() => { C.pushT = 0; tick(); }, PUSH_DELAY);
  }
  // Lo llama Amigos cuando alguien entra o sale de su cuenta
  function accountChanged() {
    const me = acct();
    if (me !== C.me) { C.me = me; C.ok = false; C.ts = -1; C.dirty = true; }
    if (me) tick(true);
  }
  function loop() {
    clearTimeout(C.timer);
    C.timer = setTimeout(() => { tick(); loop(); }, document.hidden ? POLL_HIDDEN_MS : POLL_MS);
  }
  function init() {
    loop();
    document.addEventListener('visibilitychange', () => { if (!document.hidden && acct()) tick(true); });
    addEventListener('online', () => { if (acct()) tick(true); });
    addEventListener('focus', () => { if (acct()) tick(); });
    setTimeout(() => { if (acct()) tick(true); }, 2500);
  }
  const status = () => ({ me: C.me, ok: C.ok, at: C.at, err: C.err, busy: C.busy });

  window.CloudSync = { init, changed, accountChanged, tick: (f) => tick(f), status };
})();
