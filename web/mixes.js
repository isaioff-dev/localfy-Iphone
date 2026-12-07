'use strict';
/* ============================================================
   LocalFy · Hecho para ti (Fase 9)
   Arma solo, con lo que más escuchas:
     · Mix del día            canciones que te gustan + parecidas
     · Álbumes que más escuchas / Artistas que más escuchas
     · Mix de <artista>       (tus artistas favoritos + artistas parecidos)
     · Mix de <género>
     · Para descubrir         canciones que aún no escuchas, parecidas a tu gusto
     · Radios                 sin fin: de un artista, de una canción, de un álbum o «del momento»
   Todo se calcula en el teléfono con tu historial; los mixes NO se guardan ni se suben (se regeneran cada día).
   Se carga ANTES que app.js y usa sus variables (S, P, h, tile, shelf, playTracks…) solo cuando se ejecuta.
   ============================================================ */
(function () {
  const DAY = 864e5;
  const dayKey = () => { const d = new Date(); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); };
  const hash = (s) => { let x = 2166136261 >>> 0; s = String(s); for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619) >>> 0; } return x >>> 0; };
  const rngOf = (seed) => {
    let a = (typeof seed === 'number' ? seed : hash(seed)) >>> 0;
    return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  };
  const shuf = (arr, rng) => { const r = arr.slice(); for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; } return r; };

  // ---------- Cuánto escuchas cada canción ----------
  let WC = null;   // { w: Map(id → peso), max, at }
  function weights() {
    if (WC && Date.now() - WC.at < 60e3) return WC;
    const w = new Map();
    for (const id of Object.keys(S.plays || {})) { const n = Number(S.plays[id]) || 0; if (n > 0 && getTrack(id)) w.set(id, n); }
    const since = Date.now() - 45 * DAY;                                   // lo de los últimos 45 días pesa más
    for (const e of Array.isArray(S.log) ? S.log : []) if (Array.isArray(e) && e[0] >= since && e[3] && getTrack(e[1])) w.set(e[1], (w.get(e[1]) || 0) + 1.5);
    (S.recents || []).slice(0, 30).forEach((id, i) => { if (getTrack(id)) w.set(id, (w.get(id) || 0) + (30 - i) / 30); });
    let max = 1; for (const v of w.values()) if (v > max) max = v;
    WC = { w, max, at: Date.now() };
    return WC;
  }
  const wOf = (t) => weights().w.get(t.id) || 0;
  const sumW = (tracks) => tracks.reduce((a, t) => a + wOf(t), 0);

  // ---------- Parecidos ----------
  // Una «semilla» describe un gusto: artistas, álbumes, géneros y año típico
  function seedFrom(tracks) {
    const A = new Set(), B = new Set(), genres = {}, ys = [];
    for (const t of tracks) {
      A.add(t.artistKey); B.add(t.albumKey);
      for (const g of genresOf(t)) { const k = norm(g); genres[k] = (genres[k] || 0) + 1; }
      if (t.year) ys.push(t.year);
    }
    ys.sort((a, b) => a - b);
    return { artists: [...A], albums: [...B], genres, year: ys.length ? ys[Math.floor(ys.length / 2)] : 0 };
  }
  const prep = (sd) => ({ A: new Set(sd.artists), B: new Set(sd.albums), genres: sd.genres || {}, year: sd.year || 0 });
  function simScore(t, p, like, jitter, rng) {
    let s = 0;
    if (p.A.has(t.artistKey)) s += 5;
    if (p.B.has(t.albumKey)) s += 1.5;
    let gm = 0; for (const g of genresOf(t)) if (p.genres[norm(g)]) gm++;
    s += Math.min(6, gm * 3);
    if (p.year && t.year) s += Math.max(0, 2 - Math.abs(t.year - p.year) / 6);
    if (like) s += like * 2 * Math.sqrt(wOf(t) / weights().max);
    return s + rng() * jitter;
  }
  // Las n canciones que más se parecen a la semilla (con tope por artista para que no sea siempre lo mismo)
  function rank(seed, { n = 40, cap = 4, like = 1, jitter = 2.5, rng, exclude, pool }) {
    const p = prep(seed), scored = [];
    for (const t of pool || S.tracks) { if (exclude && exclude.has(t.id)) continue; scored.push([simScore(t, p, like, jitter, rng), t]); }
    scored.sort((a, b) => b[0] - a[0]);
    const per = new Map(), out = [];
    for (const [, t] of scored) {
      const c = per.get(t.artistKey) || 0; if (c >= cap) continue;
      per.set(t.artistKey, c + 1); out.push(t.id);
      if (out.length >= n) break;
    }
    return out;
  }

  // ---------- Construcción de los mixes (se guarda por día) ----------
  let CACHE = null;
  const namesOf = (ids, k = 3) => {
    const seen = [], set = new Set();
    for (const id of ids.slice(0, 40)) { const t = getTrack(id); if (!t) continue; const n = primaryArtist(t.artist); if (!set.has(norm(n))) { set.add(norm(n)); seen.push(n); if (seen.length >= k) break; } }
    return seen.join(', ');
  };
  const coverOf = (ids, pref) => { const t = pref || ids.map(getTrack).find((x) => x && x.cover); return (t && t.cover) || ''; };

  function build() {
    const key = dayKey() + '|' + S.tracks.length + '|' + Object.keys(S.plays || {}).length;
    if (CACHE && CACHE.key === key) return CACHE;
    WC = null;
    const out = { key, list: [], by: new Map(), radios: [] };
    CACHE = out;
    const { w } = weights();
    if (!w.size || !S.tracks.length) return out;
    const day = dayKey();
    const add = (id, name, ids, cover) => {
      ids = ids.filter((x, i) => getTrack(x) && ids.indexOf(x) === i);
      if (ids.length < 5) return;
      const m = { id, name, auto: true, ids, cover: cover || coverOf(ids), sub: 'Mix • ' + namesOf(ids) };
      out.list.push(m); out.by.set(id, m);
    };
    const arts = artistList().map((ar) => ({ ar, s: sumW(ar.tracks) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s);
    const albs = albumList().map((al) => ({ al, s: sumW(al.tracks) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s);
    const top = [...w.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([id]) => getTrack(id)).filter(Boolean);

    // Mix del día: lo que más escuchas + canciones parecidas
    if (top.length) add('auto:daily', 'Mix del día', rank(seedFrom(top), { n: 50, cap: 5, like: 1.5, jitter: 3, rng: rngOf('daily' + day) }), coverOf([], top[0]));

    // Álbumes que más escuchas
    if (albs.length) {
      const ids = []; for (const { al } of albs.slice(0, 6)) ids.push(...al.tracks.slice(0, 25).map((t) => t.id));
      add('auto:albums', 'Álbumes que más escuchas', ids.slice(0, 120), albs[0].al.cover);
      out.by.get('auto:albums') && (out.by.get('auto:albums').sub = 'Álbumes • ' + albs.slice(0, 3).map((x) => x.al.name).join(', '));
    }

    // Artistas que más escuchas: sus canciones más tocadas, intercaladas
    if (arts.length) {
      const cols = arts.slice(0, 6).map(({ ar }) => ar.tracks.slice().sort((a, b) => wOf(b) - wOf(a) || COL.compare(a.title, b.title)).slice(0, 10).map((t) => t.id));
      const ids = []; for (let i = 0; i < 10; i++) for (const c of cols) if (c[i]) ids.push(c[i]);
      add('auto:artists', 'Artistas que más escuchas', ids.slice(0, 60), arts[0].ar.cover);
      out.by.get('auto:artists') && (out.by.get('auto:artists').sub = 'Artistas • ' + arts.slice(0, 3).map((x) => x.ar.name).join(', '));
    }

    // Mix de cada artista favorito: sus canciones + 1 parecida de otros artistas cada 2
    arts.slice(0, 5).forEach(({ ar }) => {
      const rng = rngOf('mix' + ar.key + day);
      const own = shuf(ar.tracks.slice().sort((a, b) => wOf(b) - wOf(a)).slice(0, 26), rng).slice(0, 18).map((t) => t.id);
      const sim = rank(seedFrom(ar.tracks), { n: 24, cap: 3, like: 0.5, jitter: 2.5, rng, exclude: new Set(ar.tracks.map((t) => t.id)) });
      const ids = []; for (let k = 0; k < Math.max(own.length / 2, sim.length); k++) { if (own[2 * k]) ids.push(own[2 * k]); if (own[2 * k + 1]) ids.push(own[2 * k + 1]); if (sim[k]) ids.push(sim[k]); }
      add('auto:mix:' + ar.key, 'Mix de ' + ar.name, ids, ar.cover);
    });

    // Mixes de tus géneros más escuchados
    const gName = new Map(libGenres().map((g) => [g.key, g.name]));
    const gScore = new Map(), gTracks = new Map();
    for (const t of S.tracks) for (const g of genresOf(t)) { const k = norm(g); (gTracks.get(k) || gTracks.set(k, []).get(k)).push(t); gScore.set(k, (gScore.get(k) || 0) + wOf(t)); }
    [...gScore.entries()].filter(([k, s]) => s > 0 && (gTracks.get(k) || []).length >= 8).sort((a, b) => b[1] - a[1]).slice(0, 3).forEach(([k]) => {
      const rng = rngOf('g' + k + day), ts = gTracks.get(k);
      const played = shuf(ts.filter((t) => wOf(t) > 0).sort((a, b) => wOf(b) - wOf(a)).slice(0, 45), rng).slice(0, 30);
      const fresh = shuf(ts.filter((t) => !wOf(t)), rng).slice(0, 20);
      add('auto:genre:' + k, 'Mix ' + (gName.get(k) || k), shuf([...played, ...fresh], rng).map((t) => t.id));
    });

    // Para descubrir: lo que aún no escuchas, parecido a tu gusto
    const unplayed = S.tracks.filter((t) => !wOf(t));
    if (unplayed.length >= 10 && top.length) add('auto:discover', 'Para descubrir', rank(seedFrom(top), { n: 40, cap: 3, like: 0, jitter: 2, rng: rngOf('disc' + day), pool: unplayed }));

    // Radios (se arman al tocarlas): tus artistas de siempre y «lo del momento»
    arts.slice(0, 6).forEach(({ ar }) => out.radios.push({ name: 'Radio de ' + ar.name, cover: ar.cover, round: true, start: () => radioOfArtist(ar) }));
    if ((S.recents || []).some((id) => getTrack(id))) out.radios.unshift({ name: 'Radio del momento', cover: coverOf([], getTrack((S.recents || []).find((id) => getTrack(id)))), start: radioNow });
    return out;
  }

  const find = (id) => (String(id).startsWith('auto:') ? build().by.get(id) || null : null);

  // ---------- Radios sin fin ----------
  function startRadio(seed, name, first = []) {
    const rng = rngOf(Date.now() & 0x7fffffff);
    const batch = rank(seed, { n: 30, cap: 5, like: 1, jitter: 3, rng, exclude: new Set(first) });
    const ids = [...first, ...batch];
    if (ids.length < 2) { toast('No hay suficientes canciones para armar la radio'); return; }
    playTracks(ids, 0, { radio: { seed, name } });
    toast('Radio de ' + name);
  }
  function radioOfTrack(t) { startRadio(seedFrom([t]), '«' + t.title + '»', [t.id]); }
  function radioOfArtist(ar) {
    const first = ar.tracks.slice().sort((a, b) => wOf(b) - wOf(a))[0];
    startRadio(seedFrom(ar.tracks), ar.name, first ? [first.id] : []);
  }
  function radioOfAlbum(al) { startRadio(seedFrom(al.tracks), al.name, al.tracks[0] ? [al.tracks[0].id] : []); }
  function radioNow() {
    const rec = (S.recents || []).map(getTrack).filter(Boolean).slice(0, 10);
    if (!rec.length) { toast('Escucha algo primero y armo tu radio'); return; }
    startRadio(seedFrom(rec), 'lo del momento', [rec[0].id]);
  }
  // Cuando quedan pocas canciones, la radio agrega más (sin repetir las de la cola)
  function onTrack() {
    if (!P.radio || P.qi < 0 || P.queue.length - P.qi > 3) return;
    const batch = rank(P.radio.seed, { n: 25, cap: 5, like: 1, jitter: 3, rng: rngOf((Date.now() + P.queue.length) & 0x7fffffff), exclude: new Set(P.queue) });
    if (!batch.length) return;
    P.queue.push(...batch);
    if (Array.isArray(P.orig)) P.orig.push(...batch);
    if (S.panel === 'queue') renderPanel();
    saveQueueSoon();
  }

  // ---------- Pantalla de inicio ----------
  function mixTile(m) {
    const trs = () => m.ids.map(getTrack).filter(Boolean);
    return tile({ title: m.name, sub: m.sub, cover: m.cover, seed: m.name, onOpen: () => openPlaylist(m.id),
      onPlay: () => playTracks(m.ids, 0), onMenu: (e) => collectionMenu(e, trs(), { auto: m }) });
  }
  const radioTile = (r) => tile({ title: r.name, sub: 'Radio • sin fin', cover: r.cover, seed: r.name, round: !!r.round, onOpen: r.start, onPlay: r.start });
  function homeShelves() {
    let b; try { b = build(); } catch (e) { console.error(e); return []; }
    return [shelf('Hecho para ti', b.list.map(mixTile)), shelf('Radios', b.radios.map(radioTile))].filter(Boolean);
  }

  // Convierte un mix en una playlist tuya (esa sí se guarda y se sincroniza con tu cuenta)
  function saveAsPlaylist(m) {
    if (!m || !m.ids.length) return;
    const p = { id: uid(), name: m.name, ids: m.ids.slice(), created: Date.now() };
    S.playlists.push(p); save('playlists'); renderSidebar();
    toast(`Guardada como playlist «${p.name}»`);
  }
  const invalidate = () => { CACHE = null; WC = null; };

  window.Mixes = { find, homeShelves, build, radioOfTrack, radioOfArtist, radioOfAlbum, radioNow, onTrack, saveAsPlaylist, invalidate };
})();
