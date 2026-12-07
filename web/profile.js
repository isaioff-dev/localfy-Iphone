'use strict';
/* ============================================================
   LocalFy – Perfil de usuario (Fase 1)
   - Tu perfil: foto, banner, nombre para mostrar, bio, color
   - Perfil de tus amigos, con sus playlists públicas (se oyen desde Tigris)
   - Tus playlists se publican solas (las que tengan el ojo abierto)
   Se carga después de social.js y antes de app.js; usa S, h, api, toast, navigate… solo al ejecutarse.
   ============================================================ */
(function () {
  const COLORS = ['#1ed760', '#3b82f6', '#8b5cf6', '#ec4899', '#ef4444', '#f59e0b', '#14b8a6', '#64748b'];
  const AV_MAX = 85000, BN_MAX = 430000;       // un poco por debajo del límite que valida el programa
  const EYE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5zM12 17c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8c-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3-1.34-3-3-3z"/></svg>';
  const EYE_OFF = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 7c2.76 0 5 2.24 5 5 0 .65-.13 1.26-.36 1.83l2.92 2.92c1.51-1.26 2.7-2.89 3.43-4.75-1.73-4.39-6-7.5-11-7.5-1.4 0-2.74.25-3.98.7l2.16 2.16C10.74 7.13 11.35 7 12 7zM2 4.27l2.28 2.28.46.46C3.08 8.3 1.78 10.02 1 12c1.73 4.39 6 7.5 11 7.5 1.55 0 3.03-.3 4.38-.84l.42.42L19.73 22 21 20.73 3.27 3 2 4.27zM7.53 9.8l1.55 1.55c-.05.21-.08.43-.08.65 0 1.66 1.34 3 3 3 .22 0 .44-.03.65-.08l1.55 1.55c-.67.33-1.41.53-2.2.53-2.76 0-5-2.24-5-5 0-.79.2-1.53.53-2.2zm4.31-.78l3.15 3.15.02-.16c0-1.66-1.34-3-3-3l-.17.01z"/></svg>';

  const un = (r) => window.Social.unwrap(r);
  const snap = () => window.Social.snap();
  const defAccent = (name) => `hsl(${hueOf(name)} 50% 36%)`;
  const glowOf = (name, accent) => accent || `hsl(${hueOf(name)} 80% 58%)`;   // sin color elegido: uno vivo según el usuario

  let cache = null;          // { name, at, data } último perfil bajado
  let openPl = null;         // id de la playlist abierta (perfil de un amigo)
  let seq = 0;               // evita que una respuesta lenta pise a otra más nueva
  let pubTimer = 0;
  let lastBtn = '';
  let lastMe = null;
  let tab = 'perfil';        // 'perfil' | 'stats'
  let tabFor = '';           // de quién es la pestaña abierta (al cambiar de perfil vuelve a «Perfil»)
  let wkSel = '';            // semana elegida en Estadísticas ('' = la más reciente)
  let wkCache = null;        // { name, at, weeks } estadísticas de un amigo
  let wkTimer = 0;

  // ---------- Botón del perfil en la barra de arriba ----------
  function paintButton() {
    const b = document.getElementById('btnProfile'); if (!b) return;
    const s = snap();
    const me = s && s.me ? s.me : '';
    const av = me && s.profile ? s.profile.avatar || '' : '';
    const sig = me + '|' + av.length;
    if (me !== lastMe) { lastMe = me; if (me) playlistsChanged(); }
    if (sig === lastBtn) return;
    lastBtn = sig;
    b.innerHTML = '';
    b.classList.toggle('has-av', !!av);
    b.title = me ? 'Mi perfil' : 'Entrar a Amigos / crear cuenta';
    if (av) b.append(h('img', { src: av, alt: '', draggable: 'false' })); else b.innerHTML = ICON.artist;
  }
  function init() {
    const b = document.getElementById('btnProfile'); if (!b) return;
    b.onclick = () => { const s = snap(); if (s && s.me) navigate('profile', s.me); else navigate('social'); };
    paintButton();
  }

  // ---------- Publicar mis playlists ----------
  function buildPublic() {
    const out = [];
    for (const p of S.playlists) {
      if (p.hidden) continue;
      const tracks = p.ids.map(getTrack).filter((t) => t && t.remote && /^b2:/.test(t.path))
        .map((t) => ({ src: t.path, title: t.title, artist: t.artist, album: t.album, duration: t.duration || 0 }));
      if (tracks.length) out.push({ id: p.id, name: p.name, tracks });
    }
    return out;
  }
  function playlistsChanged() { clearTimeout(pubTimer); pubTimer = setTimeout(publish, 1500); }
  async function publish() {
    const s = snap();
    if (!s || !s.me || !S.libReady) return;      // sin biblioteca completa no se publica (evita borrar lo ya publicado)
    try { await api.socialPublishPlaylists(buildPublic()); if (cache && cache.name === s.me) cache.at = 0; } catch { /* sin internet: se reintenta al próximo cambio */ }
  }

  // ---------- Pantalla ----------
  function view() {
    const s = snap();
    const root = h('div', { class: 'page pf-page' });
    if (!s || !s.configured || !s.me) {
      root.append(h('div', { class: 'sc-head' }, h('h1', null, 'Perfil'), h('p', null, 'Para tener perfil necesitas una cuenta de Amigos.')),
        h('div', { class: 'sc-card' }, h('p', null, 'Crea tu cuenta o entra con la que ya tienes y aquí podrás poner tu foto, tu banner y mostrar tus playlists.'),
          h('div', { class: 'sc-row' }, h('button', { class: 'btn green sm', onClick: () => navigate('social') }, h('span', null, 'Ir a Amigos')))));
      return root;
    }
    const name = route.arg || s.me;
    if (tabFor !== name) { tabFor = name; tab = 'perfil'; wkSel = ''; wkCache = null; }
    if (!cache || cache.name !== name) openPl = null;
    if (cache && cache.name === name) draw(root, cache.data);
    else root.append(h('div', { class: 'empty-note' }, 'Cargando perfil…'));
    if (!cache || cache.name !== name || Date.now() - cache.at > 20000) load(root, name);
    return root;
  }
  async function load(root, name) {
    const my = ++seq;
    try {
      const data = un(await api.socialProfile(name));
      cache = { name, at: Date.now(), data };
      if (my === seq && document.body.contains(root)) draw(root, data);
    } catch (e) {
      if (my === seq && document.body.contains(root) && !(cache && cache.name === name)) {
        root.innerHTML = '';
        root.append(h('div', { class: 'empty-note' }, e.message || 'No se pudo cargar el perfil.',
          h('div', { style: { marginTop: '14px' } }, h('button', { class: 'btn green sm', onClick: () => { root.innerHTML = ''; root.append(h('div', { class: 'empty-note' }, 'Cargando perfil…')); load(root, name); } }, 'Reintentar'))));
      }
    }
  }
  const redraw = () => { rerender(true); };

  function draw(root, p) {
    const keep = $('#main') ? $('#main').scrollTop : 0;
    root.innerHTML = '';
    root.style.setProperty('--pf', p.accent || defAccent(p.name));
    root.style.setProperty('--pfg', glowOf(p.name, p.accent));       // color del brillo (aro y resplandor de la foto)
    if (openPl && !p.me) { const pl = p.playlists.find((x) => x.id === openPl); if (pl) { drawPlaylist(root, p, pl); return; } openPl = null; }

    const banner = h('div', { class: 'pf-banner' + (p.banner ? ' has' : '') }, p.banner ? h('img', { src: p.banner, alt: '', draggable: 'false' }) : null);
    const av = h('div', { class: 'pf-av' }, p.avatar ? h('img', { src: p.avatar, alt: '', draggable: 'false' }) : h('span', null, (p.display || p.name)[0].toUpperCase()));
    if (!p.avatar) av.style.background = `hsl(${hueOf(p.name)} 45% 32%)`;
    const since = p.created ? ' · Se unió en ' + new Date(p.created).toLocaleDateString('es', { month: 'long', year: 'numeric' }) : '';
    const info = h('div', { class: 'pf-info' },
      h('div', { class: 'pf-kind' }, p.me ? 'Tu perfil' : 'Perfil'),
      h('h1', { class: 'pf-name', title: p.display || p.name }, p.display || p.name),
      h('div', { class: 'pf-user' }, h('span', { class: 'pf-dot' + (p.online ? ' on' : '') }), '@' + p.name + since),
      p.status ? h('div', { class: 'pf-status' }, '“' + p.status + '”') : null,
      p.bio ? h('p', { class: 'pf-bio' }, p.bio) : null,
      p.links && p.links.length ? h('div', { class: 'pf-links' }, p.links.map((l) => h('button', { class: 'pf-link', title: l.url, onClick: () => api.openUrl(l.url) }, l.label))) : null,
      p.playing && p.track ? h('div', { class: 'pf-now' }, '♪ Escuchando: ' + p.track.title + ' — ' + (p.track.artist || 'Artista desconocido')) : null);
    const acts = h('div', { class: 'pf-acts' });
    if (p.me) acts.append(h('button', { class: 'btn ghost sm', html: ICON.edit + '<span>Editar perfil</span>', onClick: () => openEditor(p) }));
    else {
      acts.append(h('button', { class: 'btn green sm', html: ICON.chat + '<span>Enviar mensaje</span>', onClick: () => window.Social.openChatWith(p.name) }));
      if (p.playing && p.track && p.track.src) acts.append(h('button', { class: 'btn ghost sm', html: ICON.play + '<span>Escuchar lo que suena</span>', onClick: () => window.Social.playShared(p.track) }));
    }
    root.append(h('div', { class: 'pf-hero' }, banner, h('div', { class: 'pf-row' }, av, h('div', { class: 'pf-txt' }, info, acts))));

    if (p.stale) root.append(h('div', { class: 'pf-help', style: { padding: '0 16px 6px' } }, 'Sin conexión: se muestra la última versión guardada en tu teléfono.'));
    const tabBtn = (id, text) => h('button', { class: 'pf-tab' + (tab === id ? ' on' : ''), onClick: () => { if (tab !== id) { tab = id; redraw(); } } }, text);
    root.append(h('div', { class: 'pf-tabs' }, tabBtn('perfil', 'Perfil'), tabBtn('stats', 'Estadísticas')));
    if (tab === 'stats') { root.append(statsPane(p)); const m2 = $('#main'); if (m2) m2.scrollTop = keep; return; }
    if (p.fav) root.append(favSection(p));
    root.append(h('div', { class: 'section pf-sec' }, h('div', { class: 'section-head' }, h('h2', null, p.me ? 'Tus playlists' : 'Playlists')),
      p.me ? h('div', { class: 'pf-help' }, 'Tus amigos ven las playlists con el ojo abierto. Solo aparecen las canciones que están en Tigris, porque son las únicas que ellos pueden oír.') : null,
      p.me ? ownPlaylists() : friendPlaylists(p)));
    const main = $('#main'); if (main) main.scrollTop = keep;
  }

  // ============================================================
  //  Estadísticas de la semana
  //  Tuyas: se calculan en el teléfono con tu historial (sirven sin internet) y se publican en tu cuenta.
  //  De un amigo: se bajan de la cuenta de ese amigo. Cada semana queda guardada para siempre.
  // ============================================================
  const initial = (n) => String(n || '?').trim().charAt(0).toUpperCase() || '?';
  function fromCloud(w) {
    return { key: w.key, min: w.m, plays: w.p,
      tracks: w.t.map((t) => ({ title: t[0], artist: t[1], album: t[2], plays: t[3], src: t[4] })),
      artists: w.a.map((a) => ({ name: a[0], min: a[1], plays: a[2] })) };
  }
  function statsPane(p) {
    const box = h('div', { class: 'section pf-sec pf-stats' });
    const WS = window.WeekStats;
    if (!WS) { box.append(h('div', { class: 'pf-none' }, 'Las estadísticas no están disponibles en esta versión.')); return box; }
    const me = !!p.me;
    const note = h('div', { class: 'pf-help' }, me
      ? 'Cada lunes empieza una semana nueva. Aquí ves tus 5 canciones y tus 5 artistas más escuchados, y las semanas anteriores se quedan guardadas. Tus amigos también pueden verlas.'
      : 'Las 5 canciones y los 5 artistas que más escuchó ' + (p.display || p.name) + ' cada semana.');
    const body = h('div', { class: 'pf-wk' });
    box.append(h('div', { class: 'section-head' }, h('h2', null, me ? 'Tus estadísticas' : 'Estadísticas de ' + (p.display || p.name))), note, body);

    let weeks = null;       // [{ key, ... }] de la más vieja a la más nueva (las de un amigo solo traen las que tienen datos)
    const keys = () => (me ? WS.localKeys() : weeks.map((w) => w.key));
    const getWeek = (k) => (me ? WS.compute(k) : (weeks.find((w) => w.key === k) || null));

    function paint() {
      body.innerHTML = '';
      if (!me && weeks === null) { body.append(h('div', { class: 'empty-note' }, 'Cargando estadísticas…')); return; }
      const ks = keys();
      if (!ks.length) { body.append(h('div', { class: 'pf-none' }, (p.display || p.name) + ' todavía no tiene estadísticas. Aparecerán cuando escuche música con su cuenta iniciada.')); return; }
      let k = wkSel && ks.includes(wkSel) ? wkSel : ks[ks.length - 1];
      const i = ks.indexOf(k);
      const go = (d) => { wkSel = ks[i + d]; paint(); };
      const nav = h('div', { class: 'pf-wknav' },
        h('button', { class: 'pf-wkbtn', title: 'Semana anterior', disabled: i <= 0 ? 'true' : null, onClick: () => go(-1) }, '‹'),
        h('div', { class: 'pf-wklbl' }, h('div', { class: 't' }, WS.label(k)), k === WS.currentKey() ? h('div', { class: 's' }, 'En curso · se va contando') : null),
        h('button', { class: 'pf-wkbtn', title: 'Semana siguiente', disabled: i >= ks.length - 1 ? 'true' : null, onClick: () => go(1) }, '›'));
      body.append(nav);
      const w = getWeek(k);
      if (!w || (!w.tracks.length && !w.artists.length)) {
        body.append(h('div', { class: 'pf-none' }, me ? (k === WS.currentKey() ? 'Aún no has escuchado nada esta semana. Reproduce música y aquí irá apareciendo.' : 'No escuchaste música esa semana.') : 'No hay estadísticas de esa semana.'));
        return;
      }
      body.append(h('div', { class: 'pf-wktot' }, plural(w.min, 'minuto', 'minutos') + ' · ' + plural(w.plays, 'reproducción', 'reproducciones')));

      // Canciones
      body.append(h('h3', { class: 'pf-wkh' }, 'Canciones más reproducidas'));
      const lt = h('div', { class: 'pf-wklist' });
      w.tracks.forEach((t, n) => {
        let tr = null;
        if (me && t.id) tr = getTrack(t.id);
        else if (t.src) tr = window.Social.resolveTrack({ src: t.src, title: t.title, artist: t.artist, album: t.album });
        const playable = !!tr && (me || !!t.src);
        lt.append(h('div', { class: 'pf-wkrow' + (playable ? ' can' : ''), onClick: () => {
          if (!tr) { toast(me ? 'Esa canción ya no está en tu biblioteca.' : 'Esa canción no está en Tigris, no se puede reproducir.'); return; }
          if (!me && !B2.base) { toast('Conecta Tigris en Ajustes para poder escucharla.'); return; }
          playTracks([tr], 0);
        } },
          h('div', { class: 'pf-wkn' }, String(n + 1)),
          coverEl(tr && tr.cover, '', t.album || t.title),
          h('div', { class: 'meta' }, h('div', { class: 't' }, t.title), h('div', { class: 's' }, t.artist || 'Artista desconocido')),
          h('div', { class: 'pf-wkc' }, plural(t.plays, 'vez', 'veces'))));
      });
      body.append(lt);

      // Artistas
      body.append(h('h3', { class: 'pf-wkh' }, 'Artistas más escuchados'));
      const la = h('div', { class: 'pf-wklist' });
      w.artists.forEach((a, n) => {
        const av = h('div', { class: 'pf-wkav' }, initial(a.name)); av.style.background = `hsl(${hueOf(a.name)} 45% 32%)`;
        la.append(h('div', { class: 'pf-wkrow' }, h('div', { class: 'pf-wkn' }, String(n + 1)), av,
          h('div', { class: 'meta' }, h('div', { class: 't' }, a.name), h('div', { class: 's' }, plural(a.min, 'minuto', 'minutos'))),
          h('div', { class: 'pf-wkc' }, plural(a.plays, 'reproducción', 'reproducciones'))));
      });
      body.append(la);
    }

    if (me) {
      paint();
      // La semana en curso se va actualizando mientras la tienes abierta
      clearInterval(wkTimer);
      wkTimer = setInterval(() => {
        if (!document.body.contains(box)) { clearInterval(wkTimer); return; }
        if (document.hidden) return;
        const ks = WS.localKeys(); if (!wkSel || wkSel === ks[ks.length - 1]) paint();
      }, 15000);
    } else {
      paint();
      const fresh = wkCache && wkCache.name === p.name && Date.now() - wkCache.at < 60000;
      if (wkCache && wkCache.name === p.name) { weeks = wkCache.weeks; paint(); }
      if (!fresh) {
        (async () => {
          try {
            if (!api.socialWeekStats) throw new Error('Esta versión no tiene estadísticas.');
            const list = un(await api.socialWeekStats(p.name)).map(fromCloud);
            wkCache = { name: p.name, at: Date.now(), weeks: list };
            weeks = list;
          } catch (e) {
            if (weeks === null) { body.innerHTML = ''; body.append(h('div', { class: 'empty-note' }, e.message || 'No se pudieron cargar las estadísticas.')); return; }
          }
          if (document.body.contains(box)) paint();
        })();
      }
    }
    return box;
  }

  function favSection(p) {
    const t = window.Social.resolveTrack(p.fav);
    const row = h('div', { class: 'pf-fav', onClick: () => playRemote([t]) }, coverEl(t && t.cover, '', p.fav.album || p.fav.title),
      h('div', { class: 'meta' }, h('div', { class: 't' }, p.fav.title), h('div', { class: 's' }, p.fav.artist || 'Artista desconocido')),
      h('div', { class: 'sc-play', html: ICON.play }));
    return h('div', { class: 'section pf-sec' }, h('div', { class: 'section-head' }, h('h2', null, 'Canción favorita')), row);
  }

  // Mis playlists, con el ojo para mostrarlas u ocultarlas
  function ownPlaylists() {
    if (!S.playlists.length) return h('div', { class: 'pf-none' }, 'Aún no tienes playlists. Crea una con el + de «Tu biblioteca».');
    const grid = h('div', { class: 'grid' });
    for (const p of S.playlists) {
      const tr = playlistTracks(p);
      const remote = tr.filter((t) => t.remote).length;
      const t = tile({ title: p.name, sub: 'Playlist • ' + plural(tr.length, 'canción', 'canciones') + (remote < tr.length ? ` (${remote} en Tigris)` : ''),
        cover: (tr.find((x) => x.cover) || {}).cover, seed: p.name, onOpen: () => openPlaylist(p.id), onPlay: () => tr.length && playTracks(tr, 0),
        onMenu: (e) => collectionMenu(e, tr, { playlist: p }) });
      if (p.hidden) t.classList.add('pf-hidden');
      t.append(h('button', {
        class: 'pf-eye' + (p.hidden ? ' off' : ''), html: p.hidden ? EYE_OFF : EYE,
        title: p.hidden ? 'Oculta en tu perfil · clic para mostrarla' : 'Visible en tu perfil · clic para ocultarla',
        onClick: (e) => { e.stopPropagation(); p.hidden = !p.hidden; save('playlists'); redraw(); toast(p.hidden ? 'Oculta en tu perfil' : 'Ahora la ven tus amigos'); }
      }));
      grid.append(t);
    }
    return grid;
  }

  function friendPlaylists(p) {
    if (!p.playlists.length) return h('div', { class: 'pf-none' }, (p.display || p.name) + ' aún no muestra playlists.');
    const grid = h('div', { class: 'grid' });
    for (const pl of p.playlists) {
      const tr = pl.tracks.map(window.Social.resolveTrack).filter(Boolean);
      grid.append(tile({ title: pl.name, sub: 'Playlist • ' + plural(pl.tracks.length, 'canción', 'canciones'), cover: (tr.find((x) => x.cover) || {}).cover, seed: pl.name,
        onOpen: () => { openPl = pl.id; redraw(); }, onPlay: () => playRemote(tr) }));
    }
    return grid;
  }
  function playRemote(tr) {
    if (!tr.length) return;
    if (!B2.base) { toast('Conecta Tigris en Ajustes para poder escucharla.'); return; }
    playTracks(tr, 0);
  }

  // Una playlist de un amigo, abierta
  function drawPlaylist(root, p, pl) {
    const tr = pl.tracks.map(window.Social.resolveTrack).filter(Boolean);
    const cov = coverEl((tr.find((t) => t.cover) || {}).cover, '', pl.name); cov.style.width = cov.style.height = '200px';
    const mine = tr.filter((t) => S.T.has(t.id));
    root.append(
      h('div', { class: 'pf-back' }, h('button', { class: 'sc-link', onClick: () => { openPl = null; redraw(); } }, '← Volver al perfil de ' + (p.display || p.name))),
      hero({ kind: 'Playlist de ' + (p.display || p.name), title: pl.name, cover: cov, color: (tr.find((t) => t.color) || {}).color,
        sub: [plural(tr.length, 'canción', 'canciones'), tr.length ? dot() : null, tr.length ? fmtTotal(tr.reduce((s, t) => s + (t.duration || 0), 0)) : null] }),
      playHeader(tr, h('button', { class: 'btn ghost sm', style: { marginLeft: '10px' }, html: ICON.plus + '<span>Guardar en mi biblioteca</span>', onClick: () => {
        if (!mine.length) { toast('Ninguna de estas canciones está en tu biblioteca de Tigris.'); return; }
        S.playlists.push({ id: uid(), name: pl.name, ids: mine.map((t) => t.id), created: Date.now() });
        save('playlists'); renderSidebar();
        toast(mine.length < tr.length ? `Guardada con ${mine.length} de ${tr.length} canciones (el resto no está en tu biblioteca)` : 'Guardada en tu biblioteca');
      } })),
      tr.length ? trackTable(tr, { cover: true, album: true }) : h('div', { class: 'empty-note' }, 'Esta playlist no tiene canciones disponibles.'));
  }

  // ============================================================
  //  Editor de perfil
  // ============================================================
  function pickImage() {
    return new Promise((res) => {
      // En Android el selector de archivos solo responde si el campo está dentro de la página
      const inp = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', style: { display: 'none' } });
      const fin = (f) => { inp.remove(); res(f); };
      inp.addEventListener('change', () => fin(inp.files && inp.files[0] ? inp.files[0] : null));
      inp.addEventListener('cancel', () => fin(null));
      document.body.appendChild(inp);
      inp.click();
    });
  }
  function jpegUnder(canvas, max) {
    for (let q = 0.9; q >= 0.4; q -= 0.07) { const d = canvas.toDataURL('image/jpeg', q); if (d.length <= max) return d; }
    return null;
  }

  // Recorte con arrastre y zoom. Devuelve la imagen ya reducida o null si cancelan.
  async function crop(file, { aspect, outW, outH, round, max, title }) {
    let img;
    try { img = await createImageBitmap(file); } catch { toast('No se pudo leer esa imagen.'); return null; }
    return new Promise((resolve) => {
      const VW = 460, VH = Math.round(VW / aspect);
      const cv = h('canvas', { width: String(VW), height: String(VH), class: 'pf-crop' });
      const ctx = cv.getContext('2d');
      const base = Math.max(VW / img.width, VH / img.height);
      let zoom = 1, cx = img.width / 2, cy = img.height / 2;
      const fix = () => {
        const sc = base * zoom;
        cx = Math.min(Math.max(cx, VW / 2 / sc), img.width - VW / 2 / sc);
        cy = Math.min(Math.max(cy, VH / 2 / sc), img.height - VH / 2 / sc);
      };
      const draw2 = () => {
        fix();
        const sc = base * zoom;
        ctx.fillStyle = '#000'; ctx.fillRect(0, 0, VW, VH);
        ctx.drawImage(img, VW / 2 - cx * sc, VH / 2 - cy * sc, img.width * sc, img.height * sc);
        if (round) {
          ctx.save(); ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.beginPath();
          ctx.rect(0, 0, VW, VH); ctx.arc(VW / 2, VH / 2, Math.min(VW, VH) / 2 - 2, 0, Math.PI * 2, true); ctx.fill('evenodd'); ctx.restore();
        }
      };
      let drag = null;
      cv.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY }; cv.setPointerCapture(e.pointerId); });
      cv.addEventListener('pointermove', (e) => { if (!drag) return; const sc = base * zoom; cx -= (e.clientX - drag.x) / sc; cy -= (e.clientY - drag.y) / sc; drag = { x: e.clientX, y: e.clientY }; draw2(); });
      cv.addEventListener('pointerup', () => { drag = null; });
      const zoomEl = h('input', { type: 'range', min: '100', max: '400', value: '100', class: 'slider pf-zoom' });
      zoomEl.addEventListener('input', () => { zoom = Number(zoomEl.value) / 100; draw2(); });
      draw2();
      let finished = false;
      const done = (r) => { if (finished) return; finished = true; try { img.close(); } catch { /* da igual */ } resolve(r); };
      openModal({
        title, body: h('div', { class: 'pf-cropbox' }, cv, h('div', { class: 'pf-croptip' }, 'Arrastra para mover la imagen y usa el control para acercar.'), zoomEl),
        actions: [
          { label: 'Cancelar', onClick: () => { done(null); } },
          { label: 'Usar esta imagen', primary: true, keep: true, onClick: (close) => {
            const out = h('canvas', { width: String(outW), height: String(outH) });
            const o = out.getContext('2d'); const sc = base * zoom;
            const sw = VW / sc, sh = VH / sc;
            o.fillStyle = '#121212'; o.fillRect(0, 0, outW, outH);
            o.imageSmoothingQuality = 'high';
            o.drawImage(img, cx - sw / 2, cy - sh / 2, sw, sh, 0, 0, outW, outH);
            const data = jpegUnder(out, max);
            if (!data) { toast('La imagen pesa demasiado. Prueba con otra.'); return false; }
            done(data); close();
          } }
        ],
        onClose: () => done(null)
      });
    });
  }

  // Buscador de canciones (solo las de Tigris) para la canción favorita
  function pickFav(p, d) {
    const input = h('input', { class: 'field', type: 'text', placeholder: 'Busca una canción de tu Tigris…', spellcheck: 'false' });
    const list = h('div', { class: 'sc-pick' });
    let back = true;
    const row = (t) => h('button', { class: 'sc-pickrow', onClick: () => { d.fav = { src: t.path, title: t.title, artist: t.artist, album: t.album, duration: t.duration || 0 }; back = false; openEditor(p, d); } },
      coverEl(t.cover, '', t.album), h('div', { class: 'meta' }, h('div', { class: 't' }, t.title), h('div', { class: 's' }, t.artist)));
    const fill = () => {
      list.innerHTML = ''; const q = norm(input.value);
      S.tracks.filter((t) => t.remote && (!q || t._s.includes(q))).slice(0, 40).forEach((t) => list.append(row(t)));
      if (!list.children.length) list.append(h('div', { class: 'sc-none' }, 'No hay resultados en Tigris.'));
    };
    input.addEventListener('input', fill); fill();
    openModal({ title: 'Tu canción favorita', body: h('div', null, input, list), actions: [{ label: 'Volver', onClick: () => { back = false; openEditor(p, d); } }], onClose: () => { if (back) { back = false; openEditor(p, d); } } });
    setTimeout(() => input.focus(), 30);
  }

  function openEditor(p, draft) {
    const d = draft || { display: p.display, bio: p.bio, status: p.status || '', fav: p.fav || null, links: (p.links || []).map((l) => ({ ...l })), accent: p.accent || '', avatar: undefined, banner: undefined };
    while (d.links.length < 3) d.links.push({ label: '', url: '' });
    const shown = (k) => (d[k] === undefined ? p[k] : d[k]);      // undefined = sin cambios · null = quitar · texto = nueva
    const sync = () => { d.display = nameIn.value; d.bio = bioIn.value; d.status = statusIn.value; d.links = linkIns.map(([l, u]) => ({ label: l.value, url: u.value })); };

    const bn = shown('banner'), av = shown('avatar');
    const bnBox = h('div', { class: 'pf-ed-banner', style: { '--pf': d.accent || defAccent(p.name) } }, bn ? h('img', { src: bn, alt: '', draggable: 'false' }) : null);
    const avBox = h('div', { class: 'pf-ed-av', style: { background: av ? '#222' : `hsl(${hueOf(p.name)} 45% 32%)`, '--pfg': glowOf(p.name, d.accent) } }, av ? h('img', { src: av, alt: '', draggable: 'false' }) : (p.display || p.name)[0].toUpperCase());
    const nameIn = h('input', { class: 'field', type: 'text', maxlength: '30', placeholder: p.name, value: d.display, spellcheck: 'false' });
    const bioIn = h('textarea', { class: 'field pf-bioin', maxlength: '200', placeholder: 'Cuéntales algo a tus amigos…', spellcheck: 'false' });
    bioIn.value = d.bio;
    const statusIn = h('input', { class: 'field', type: 'text', maxlength: '60', placeholder: 'Una frase corta (opcional)', value: d.status, spellcheck: 'false' });
    const linkIns = d.links.slice(0, 3).map((l) => [h('input', { class: 'field pf-lk-l', type: 'text', maxlength: '30', placeholder: 'Nombre', value: l.label, spellcheck: 'false' }),
      h('input', { class: 'field', type: 'text', maxlength: '200', placeholder: 'https://…', value: l.url, spellcheck: 'false' })]);
    const favBox = h('div', { class: 'pf-favpick' }, d.fav ? h('div', { class: 'meta' }, h('div', { class: 't' }, d.fav.title), h('div', { class: 's' }, d.fav.artist || '')) : h('div', { class: 'pf-hint' }, 'Aún no elegiste ninguna.'),
      h('button', { class: 'btn ghost sm', onClick: () => { sync(); pickFav(p, d); } }, h('span', null, d.fav ? 'Cambiar' : 'Elegir canción')),
      d.fav ? h('button', { class: 'btn ghost sm', onClick: () => { sync(); d.fav = null; openEditor(p, d); } }, h('span', null, 'Quitar')) : null);
    const count = h('div', { class: 'pf-count' }, bioIn.value.length + '/200');
    bioIn.addEventListener('input', () => { count.textContent = bioIn.value.length + '/200'; });
    const err = h('div', { class: 'sc-err' });

    const choose = async (kind) => {
      sync();
      const f = await pickImage(); if (!f) return;
      const r = kind === 'avatar'
        ? await crop(f, { aspect: 1, outW: 192, outH: 192, round: true, max: AV_MAX, title: 'Foto de perfil' })
        : await crop(f, { aspect: 10 / 3, outW: 1000, outH: 300, round: false, max: BN_MAX, title: 'Banner' });
      if (r) d[kind] = r;
      openEditor(p, d);
    };
    const remove = (kind) => { sync(); d[kind] = null; openEditor(p, d); };

    const swatches = h('div', { class: 'pf-swatches' });
    const setCol = (c) => { bnBox.style.setProperty('--pf', c || defAccent(p.name)); avBox.style.setProperty('--pfg', glowOf(p.name, c)); };
    const paintSw = () => { swatches.innerHTML = ''; for (const c of COLORS) swatches.append(h('button', { class: 'pf-sw' + (d.accent === c ? ' on' : ''), style: { background: c }, title: c, onClick: () => { d.accent = c; setCol(c); paintSw(); } })); 
      swatches.append(h('button', { class: 'pf-sw auto' + (!d.accent ? ' on' : ''), title: 'Automático', onClick: () => { d.accent = ''; setCol(''); paintSw(); } }, 'A'));
      const custom = h('input', { type: 'color', class: 'pf-color', value: d.accent || '#1ed760', title: 'Elegir otro color' });
      custom.addEventListener('input', () => { d.accent = custom.value; setCol(custom.value); swatches.querySelectorAll('.pf-sw.on').forEach((x) => x.classList.remove('on')); });
      swatches.append(custom); };
    paintSw();

    const body = h('div', { class: 'pf-editor' },
      h('div', { class: 'pf-lbl' }, 'Banner'), bnBox,
      h('div', { class: 'pf-btns' }, h('button', { class: 'btn ghost sm', onClick: () => choose('banner') }, h('span', null, bn ? 'Cambiar banner' : 'Subir banner')),
        bn ? h('button', { class: 'btn ghost sm', onClick: () => remove('banner') }, h('span', null, 'Quitar')) : null),
      h('div', { class: 'pf-lbl' }, 'Foto de perfil'),
      h('div', { class: 'pf-avrow' }, avBox, h('div', { class: 'pf-btns' }, h('button', { class: 'btn ghost sm', onClick: () => choose('avatar') }, h('span', null, av ? 'Cambiar foto' : 'Subir foto')),
        av ? h('button', { class: 'btn ghost sm', onClick: () => remove('avatar') }, h('span', null, 'Quitar')) : null)),
      h('div', { class: 'pf-lbl' }, 'Nombre para mostrar'), nameIn,
      h('div', { class: 'pf-hint' }, 'Tu usuario (@' + p.name + ') no cambia; este nombre es el que ven tus amigos.'),
      h('div', { class: 'pf-lbl' }, 'Estado'), statusIn,
      h('div', { class: 'pf-lbl' }, 'Sobre mí'), bioIn, count,
      h('div', { class: 'pf-lbl' }, 'Canción favorita'), favBox,
      h('div', { class: 'pf-lbl' }, 'Enlaces (hasta 3)'), linkIns.map(([l, u]) => h('div', { class: 'pf-lkrow' }, l, u)),
      h('div', { class: 'pf-hint' }, 'Solo enlaces que empiecen por https:// o http://. Se abren en tu navegador.'),
      h('div', { class: 'pf-lbl' }, 'Color de tu perfil y de su brillo'), swatches,
      h('div', { class: 'pf-hint' }, 'Cambia el banner y el aro luminoso de tu foto. «A» = automático.'), err);

    openModal({
      title: 'Editar perfil', body,
      actions: [
        { label: 'Cancelar' },
        { label: 'Guardar', primary: true, keep: true, onClick: async (close) => {
          sync(); err.textContent = '';
          try {
            if (d.avatar !== undefined) un(await api.socialProfileImage('avatar', d.avatar));
            if (d.banner !== undefined) un(await api.socialProfileImage('banner', d.banner));
            un(await api.socialProfileSave({ display: d.display, bio: d.bio, status: d.status, fav: d.fav, links: d.links.filter((l) => l.url.trim()), accent: d.accent }));
            close(); cache = null;
            await window.Social.refresh(); paintButton();
            redraw(); toast('Perfil guardado');
          } catch (e) { err.textContent = e.message; }
        } }
      ]
    });
  }

  window.Profile = { init, view, paintButton, playlistsChanged };
})();
