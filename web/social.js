'use strict';
/* ============================================================
   LocalFy – Amigos
   - Crear cuenta / entrar
   - Lista de amigos con la canción que está escuchando cada uno
   - Chat y envío de canciones (se escuchan desde Tigris)
   Este archivo se carga ANTES que app.js y usa sus variables
   (S, h, api, toast, getTrack, playTracks…) solo cuando se ejecuta.
   ============================================================ */
(function () {
  let snap = null;            // estado que manda el programa: { configured, me, friends, requests, ... }
  let sel = null;             // amigo con el chat abierto
  let msgs = [];              // mensajes del chat abierto
  let root = null;            // contenedor de la pantalla
  let mode = '';              // 'setup' | 'login' | 'main'
  let nodes = {};             // partes de la pantalla que se repintan
  let lastMe = null;
  let pubTimer = 0;
  let lastPub = '';

  const unwrap = (r) => { if (!r || !r.ok) throw new Error((r && r.error) || 'No se pudo completar la acción.'); return r.data; };
  const mounted = () => !!(root && document.body.contains(root) && route.name === 'social');
  const hhmm = (at) => new Date(at).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });

  async function refresh() {
    try { snap = unwrap(await api.socialStatus()); } catch { /* se queda el último estado */ }
    refreshBadge();
    syncNotif();
    if (window.Profile) window.Profile.paintButton();
    if (snap && snap.me !== lastMe) { lastMe = snap.me; lastPub = ''; sel = null; msgs = []; publish(); if (window.Wrapped && window.Wrapped.accountChanged) window.Wrapped.accountChanged(); if (window.CloudSync) window.CloudSync.accountChanged(); if (window.WeekStats) window.WeekStats.accountChanged(); }
  }

  // ---------- Notificaciones del teléfono (Android) ----------
  // Enciende el aviso de mensajes con la app cerrada mientras haya sesión de amigos (y el interruptor de Ajustes esté activo)
  function syncNotif() {
    if (!api.messageWatch) return;
    const on = !!(snap && snap.me && snap.configured) && S.msgNotif !== false;
    try { api.messageWatch({ on, user: (snap && snap.me) || '' }); } catch { /* sin plugin */ }
  }
  const notifText = (ev) => ev.type === 'track' ? '\uD83C\uDFB5 Te mandó la canción «' + (ev.title || '') + '»' : ev.type === 'lyric' ? '\uD83D\uDCAC Te mandó una letra' : (ev.text || '').slice(0, 300);

  // ---------- Canciones que llegan o se mandan ----------
  function resolveTrack(tr) {
    if (!tr || !tr.src) return null;
    const own = S.tracks.find((x) => x.path === tr.src);
    if (own) return own;
    const id = 'bf_' + tr.src;
    if (!S.temp.has(id)) {
      addTemp([{ id, path: tr.src, remote: true, title: tr.title, artist: tr.artist || 'Artista desconocido', album: tr.album || 'Álbum desconocido', albumArtist: '',
        year: 0, track: 0, disc: 1, genre: '', duration: tr.duration || 0, codec: '', cover: '', color: '', lrc: '', hasLyrics: false, canvas: '', canvasAlbum: '' }]);
    }
    return S.temp.get(id);
  }
  function playShared(tr) {
    const t = resolveTrack(tr);
    if (!t) { toast('Esa canción no está disponible: está en el PC de tu amigo.'); return; }
    if (!B2.base) { toast('Conecta Tigris en Ajustes para poder escucharla.'); return; }
    playTracks([t], 0);
  }
  async function sendLyric(friend, lyric) {
    try {
      unwrap(await api.socialSend(friend, { type: 'lyric', lyric }));
      toast('Letra enviada a ' + friend);
      if (mounted() && sel === friend) { await loadChat(); paintMsgs(false); }
    } catch (e) { toast(e.message); }
  }
  async function sendTrack(friend, t) {
    if (!t.remote) { toast('Solo se pueden mandar canciones que estén en Tigris.'); return; }
    try {
      unwrap(await api.socialSend(friend, { type: 'track', track: { src: t.path, title: t.title, artist: t.artist, album: t.album, duration: t.duration || 0 } }));
      toast('Enviada a ' + friend);
      if (mounted() && sel === friend) { await loadChat(); paintMsgs(false); }
    } catch (e) { toast(e.message); }
  }
  function menuItem(t) {
    if (!snap || !snap.me) return null;
    if (!t.remote) return { label: 'Enviar a un amigo (solo canciones de Tigris)', icon: 'send', disabled: true };
    if (!snap.friends.length) return { label: 'Enviar a un amigo (aún no tienes amigos)', icon: 'send', disabled: true };
    return { label: 'Enviar a un amigo', icon: 'send', sub: snap.friends.map((f) => ({ label: f.name, onClick: () => sendTrack(f.name, t) })) };
  }
  function pickSong(friend) {
    const input = h('input', { class: 'field', type: 'text', placeholder: 'Busca una canción de tu Tigris…', spellcheck: 'false' });
    const list = h('div', { class: 'sc-pick' });
    let close = () => {};
    const row = (t, extra) => h('button', { class: 'sc-pickrow', onClick: () => { close(); sendTrack(friend, t); } },
      coverEl(t.cover, '', t.album), h('div', { class: 'meta' }, h('div', { class: 't' }, t.title), h('div', { class: 's' }, (extra ? extra + ' · ' : '') + t.artist)));
    const fill = () => {
      list.innerHTML = '';
      const q = norm(input.value);
      const cur = getTrack(currentId());
      if (!q && cur && cur.remote) list.append(row(cur, 'Escuchando ahora'));
      const found = S.tracks.filter((t) => t.remote && (!q || t._s.includes(q))).slice(0, 40);
      found.forEach((t) => { if (!(cur && cur.id === t.id && !q)) list.append(row(t)); });
      if (!list.children.length) list.append(h('div', { class: 'sc-none' }, S.tracks.some((t) => t.remote) ? 'No hay resultados.' : 'Aún no hay canciones de Tigris. Conéctalo en Ajustes.'));
    };
    input.addEventListener('input', fill);
    close = openModal({ title: 'Mandar una canción a ' + friend, body: h('div', null, input, list), actions: [{ label: 'Cerrar' }] });
    fill(); setTimeout(() => input.focus(), 30);
  }

  // ---------- Qué estoy escuchando ----------
  function onPlayState() { clearTimeout(pubTimer); pubTimer = setTimeout(publish, 300); }
  function publish() {
    if (!snap || !snap.me) return;
    const t = getTrack(currentId());
    const hide = !!(t && t.local);   // una canción del teléfono nunca se publica
    const track = t && !hide ? { src: t.remote ? t.path : '', title: t.title, artist: t.artist, album: t.album, duration: t.duration || 0 } : null;
    const playing = !!t && !hide && isPlaying();
    const sig = JSON.stringify([track, playing]);
    if (sig === lastPub) return;
    lastPub = sig;
    api.socialNowPlaying({ track, playing });
  }

  // ---------- Chat ----------
  async function loadChat() {
    if (!sel) { msgs = []; return; }
    try { msgs = unwrap(await api.socialHistory(sel)); } catch { msgs = []; }
  }
  async function openChat(name) {
    sel = name;
    await loadChat();
    api.socialMarkRead(name);
    if (api.clearMsgNotif) api.clearMsgNotif(name);
    paintLeft(); paintChat(true);
    refreshBadge();
  }
  async function sendText(input) {
    const text = input.value.trim().slice(0, 2000);      // el límite se aplica aquí (un maxlength en el campo hace que el teclado del celular repita o mezcle letras)
    if (!text || !sel) return;
    input.value = ''; input.dispatchEvent(new Event('input'));
    try { msgs = unwrap(await api.socialSend(sel, { type: 'text', text })); paintMsgs(true); paintLeft(); }
    catch (e) { input.value = text; input.dispatchEvent(new Event('input')); toast(e.message); }
  }

  async function onEvent(ev) {
    await refresh();
    refreshBadge();
    if (ev && ev.kind === 'message' && !ev.out) {
      // Notificación del teléfono (Android la muestra solo si LocalFy no está a la vista)
      if (api.notifyMessage && S.msgNotif !== false) api.notifyMessage({ id: ev.id, friend: ev.friend, display: nameOf(ev.friend), text: notifText(ev) });
      if (mounted() && sel === ev.friend) { await loadChat(); api.socialMarkRead(sel); paintMsgs(false); }
      else toast(ev.friend + ': ' + (ev.type === 'track' ? 'te mandó la canción «' + (ev.title || '') + '»' : (ev.text || '').slice(0, 80)));
    }
    if (mounted()) repaint();
  }
  function refreshBadge() {
    const b = document.querySelector('.nav-item[data-route="social"]');
    if (!b) return;
    const n = snap && snap.me ? snap.friends.reduce((a, f) => a + (f.unread || 0), 0) + snap.requests.length : 0;
    b.classList.toggle('has-new', n > 0);
  }
  function init() {
    api.onSocial(onEvent);
    refresh().then(() => {
      refreshBadge(); publish(); if (mounted()) repaint();
      if (api.onOpenChat) api.onOpenChat((f) => openChatWith(f));   // tocar una notificación abre ese chat
    });
  }

  // ============================================================
  //  Pantalla
  // ============================================================
  // Datos de perfil (foto, nombre para mostrar) de mí o de un amigo, según el último estado recibido
  const infoOf = (name) => {
    if (!snap) return {};
    if (snap.profile && snap.profile.name === name) return snap.profile;
    return snap.friends.find((f) => f.name === name) || {};
  };
  const nameOf = (name) => infoOf(name).display || name;
  const avatar = (name, online, size) => {
    const i = infoOf(name);
    const el = h('div', { class: 'sc-av' + (online ? ' on' : '') + (i.avatar ? ' img' : ''), style: { background: i.avatar ? '#222' : `hsl(${hueOf(name)} 45% 32%)` } },
      i.avatar ? h('img', { src: i.avatar, alt: '', draggable: 'false' }) : (nameOf(name)[0] || '?').toUpperCase());
    if (size) { el.style.width = el.style.height = size + 'px'; el.style.fontSize = Math.round(size * 0.4) + 'px'; }
    return el;
  };
  function openChatWith(name) { navigate('social'); openChat(name); }

  function view() {
    root = h('div', { class: 'page sc-page' });
    mode = ''; nodes = {};
    refresh().then(() => { if (mounted()) repaint(); });
    repaint();
    return root;
  }
  function repaint() {
    if (!root) return;
    const want = !snap ? 'wait' : !snap.configured ? 'setup' : !snap.me ? 'login' : 'main';
    if (want !== mode) { mode = want; root.innerHTML = ''; nodes = {}; build(want); }
    if (mode === 'main') { paintLeft(); paintChat(false); }
    else if (mode === 'setup') { /* estático */ }
  }
  function build(m) {
    if (m === 'wait') { root.append(h('div', { class: 'empty-note' }, 'Cargando…')); return; }
    if (m === 'setup') return buildSetup();
    if (m === 'login') return buildLogin();
    buildMain();
  }

  function head(title, sub) {
    return h('div', { class: 'sc-head' }, h('h1', null, title), sub ? h('p', null, sub) : null);
  }

  function buildSetup() {
    const url = h('input', { class: 'field', type: 'text', placeholder: 'https://tu-proyecto-default-rtdb.firebaseio.com', spellcheck: 'false' });
    const err = h('div', { class: 'sc-err' });
    root.append(head('Amigos', 'Chatea con tus amigos, mira qué escuchan y mándales canciones.'),
      h('div', { class: 'sc-card' },
        h('h3', null, 'Falta conectar el servidor de amigos (una sola vez)'),
        h('p', null, 'Los mensajes pasan por una base de datos gratuita de Firebase que tú creas. Si quien te pasó LocalFy ya lo configuró, este paso no aparece. Los pasos están en el archivo NOTAS_AMIGOS.txt.'),
        url, err,
        h('div', { class: 'sc-row' }, h('button', { class: 'btn green sm', onClick: async () => {
          try { snap = unwrap(await api.socialSetUrl(url.value)); } catch (e) { err.textContent = e.message; return; }
          if (!snap.configured) { err.textContent = 'Ese enlace no parece válido. Debe empezar por https://'; return; }
          repaint();
        } }, h('span', null, 'Guardar enlace')))));
  }

  // ---------- Piezas de la cuenta ----------
  const EYE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5zM12 17c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8c-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3-1.34-3-3-3z"/></svg>';
  const EYE_OFF = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 7c2.76 0 5 2.24 5 5 0 .65-.13 1.26-.36 1.83l2.92 2.92c1.51-1.26 2.7-2.89 3.43-4.75-1.73-4.39-6-7.5-11-7.5-1.4 0-2.74.25-3.98.7l2.16 2.16C10.74 7.13 11.35 7 12 7zM2 4.27l2.28 2.28.46.46C3.08 8.3 1.78 10.02 1 12c1.73 4.39 6 7.5 11 7.5 1.55 0 3.03-.3 4.38-.84l.42.42L19.73 22 21 20.73 3.27 3 2 4.27zM7.53 9.8l1.55 1.55c-.05.21-.08.43-.08.65 0 1.66 1.34 3 3 3 .22 0 .44-.03.65-.08l1.55 1.55c-.67.33-1.41.53-2.2.53-2.76 0-5-2.24-5-5 0-.79.2-1.53.53-2.2zm4.31-.78l3.15 3.15.02-.16c0-1.66-1.34-3-3-3l-.17.01z"/></svg>';
  // Campo de contraseña con ojo para verla u ocultarla
  function passField(placeholder, onEnter) {
    const input = h('input', { class: 'field', type: 'password', placeholder, autocomplete: 'off', spellcheck: 'false' });
    const eye = h('button', { class: 'sc-eye', type: 'button', title: 'Mostrar contraseña', html: EYE, onClick: () => {
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      eye.innerHTML = show ? EYE_OFF : EYE; eye.title = show ? 'Ocultar contraseña' : 'Mostrar contraseña';
    } });
    if (onEnter) input.addEventListener('keydown', (e) => { if (e.key === 'Enter') onEnter(); });
    return { input, el: h('div', { class: 'sc-pass' }, input, eye) };
  }
  function copyText(text) {
    const done = () => toast('Copiado');
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, () => fallback());
    else fallback();
    function fallback() {
      const t = h('textarea', { style: { position: 'fixed', opacity: '0' } }); t.value = text; document.body.append(t); t.select();
      try { document.execCommand('copy'); done(); } catch { toast('No se pudo copiar'); } t.remove();
    }
  }
  // Muestra el código de recuperación una sola vez; no deja continuar hasta confirmar que se guardó
  function showCode(code, { title = 'Guarda tu código de recuperación', onDone } = {}) {
    const chk = h('input', { type: 'checkbox', id: 'scSaved' });
    openModal({
      title,
      body: h('div', null,
        h('p', null, 'Si olvidas tu contraseña, este código es la ÚNICA forma de recuperar tu cuenta. Anótalo o guárdalo en un lugar seguro: no se vuelve a mostrar.'),
        h('div', { class: 'sc-code' }, code),
        h('div', { class: 'sc-row' }, h('button', { class: 'btn ghost sm', onClick: () => copyText(code) }, h('span', null, 'Copiar código'))),
        h('label', { class: 'sc-chk' }, chk, h('span', null, 'Ya lo guardé en un lugar seguro'))),
      actions: [{ label: 'Continuar', primary: true, keep: true, onClick: (close) => { if (!chk.checked) { toast('Marca que ya guardaste el código'); return false; } close(); if (onDone) onDone(); } }]
    });
  }
  const strength = (p) => {
    let n = 0; if (p.length >= 8) n++; if (/[a-z]/.test(p) && /[A-Z]/.test(p)) n++; if (/\d/.test(p)) n++; if (/[^A-Za-z0-9]/.test(p)) n++;
    return p.length < 4 ? ['Muy corta', 0] : n <= 1 ? ['Débil', 1] : n === 2 ? ['Normal', 2] : ['Buena', 3];
  };

  function buildLogin() {
    let tab = 'login';
    const card = h('div', { class: 'sc-card sc-auth' });
    root.append(head('Amigos', 'Chatea con tus amigos, mira qué escuchan y mándales canciones.'), card);
    const after = async (r, code) => {
      lastMe = null; snap = r; await refresh(); repaint();
      if (code) showCode(code); else toast('Listo, ya estás dentro');
    };
    const paint = () => {
      card.innerHTML = '';
      const tabs = h('div', { class: 'sc-tabs' }, [['login', 'Entrar'], ['register', 'Crear cuenta'], ['recover', 'Recuperar']].map(([k, l]) =>
        h('button', { class: 'sc-tab' + (tab === k ? ' on' : ''), onClick: () => { tab = k; paint(); } }, l)));
      const err = h('div', { class: 'sc-err' });
      const name = h('input', { class: 'field', type: 'text', placeholder: 'Nombre de usuario', maxlength: '20', spellcheck: 'false', autocomplete: 'off' });
      try { if (tab !== 'register') name.value = localStorage.getItem('localfy.lastUser') || ''; } catch { /* sin almacenamiento */ }
      const run = async (fn) => { err.textContent = ''; try { await fn(); } catch (e) { err.textContent = e.message; } };
      card.append(tabs, name);
      if (tab === 'login') {
        const pass = passField('Contraseña', () => go());
        const go = () => run(async () => {
          const r = unwrap(await api.socialLogin(name.value, pass.input.value));
          try { localStorage.setItem('localfy.lastUser', name.value.trim().toLowerCase()); } catch { /* da igual */ }
          await after(r);
        });
        card.append(pass.el, err, h('div', { class: 'sc-row' }, h('button', { class: 'btn green sm', onClick: go }, h('span', null, 'Entrar'))),
          h('button', { class: 'sc-link', onClick: () => { tab = 'recover'; paint(); } }, '¿Olvidaste tu contraseña?'));
        setTimeout(() => (name.value ? pass.input : name).focus(), 30);
      } else if (tab === 'register') {
        const pass = passField('Contraseña (mínimo 4 caracteres)');
        const again = passField('Repite la contraseña', () => go());
        const meter = h('div', { class: 'sc-meter' });
        pass.input.addEventListener('input', () => { const [t, n] = strength(pass.input.value); meter.className = 'sc-meter l' + n; meter.textContent = pass.input.value ? 'Seguridad: ' + t : ''; });
        const go = () => run(async () => {
          if (pass.input.value !== again.input.value) throw new Error('Las contraseñas no coinciden.');
          const { recoveryCode, ...r } = unwrap(await api.socialRegister(name.value, pass.input.value));
          try { localStorage.setItem('localfy.lastUser', name.value.trim().toLowerCase()); } catch { /* da igual */ }
          await after(r, recoveryCode);
        });
        card.append(pass.el, meter, again.el, err, h('div', { class: 'sc-row' }, h('button', { class: 'btn green sm', onClick: go }, h('span', null, 'Crear cuenta'))),
          h('div', { class: 'sc-hint' }, 'De 3 a 20 letras, números, guion o guion bajo, sin espacios. Al terminar te daremos un código por si olvidas la contraseña. No uses una contraseña que uses en otros sitios.'));
      } else {
        const code = h('input', { class: 'field', type: 'text', placeholder: 'Código de recuperación (XXXX-XXXX-XXXX-XXXX)', spellcheck: 'false', autocomplete: 'off' });
        const pass = passField('Contraseña nueva'); const again = passField('Repite la contraseña nueva', () => go());
        const go = () => run(async () => {
          if (pass.input.value !== again.input.value) throw new Error('Las contraseñas no coinciden.');
          const { recoveryCode, ...r } = unwrap(await api.socialRecover(name.value, code.value, pass.input.value));
          await after(r, recoveryCode);
        });
        card.append(code, pass.el, again.el, err, h('div', { class: 'sc-row' }, h('button', { class: 'btn green sm', onClick: go }, h('span', null, 'Recuperar mi cuenta'))),
          h('div', { class: 'sc-hint' }, 'Usa el código que te dieron al crear la cuenta. Si nunca guardaste uno, no hay forma de recuperarla: crea otra cuenta con un nombre distinto.'));
      }
      card.append(h('button', { class: 'sc-link', onClick: () => askName({ title: 'Servidor de amigos', label: 'Enlace de la base de datos', okLabel: 'Guardar', max: 300, onOk: async (v) => { try { snap = unwrap(await api.socialSetUrl(v)); repaint(); } catch (e) { toast(e.message); } } }) }, 'Cambiar servidor'));
    };
    paint();
  }

  // ---------- Ajustes de la cuenta ----------
  function openAccount() {
    const msg = (el) => (t, good) => { el.textContent = t; el.className = good ? 'sc-ok' : 'sc-err'; };
    // contraseña
    const cOld = passField('Contraseña actual'), cNew = passField('Contraseña nueva'), cNew2 = passField('Repite la nueva');
    const m1 = h('div', { class: 'sc-err' }), say1 = msg(m1);
    const doPass = async () => {
      if (cNew.input.value !== cNew2.input.value) return say1('Las contraseñas nuevas no coinciden.');
      try { unwrap(await api.socialChangePass(cOld.input.value, cNew.input.value)); cOld.input.value = cNew.input.value = cNew2.input.value = ''; say1('Contraseña cambiada.', true); }
      catch (e) { say1(e.message); }
    };
    // código
    const rPass = passField('Tu contraseña');
    const m2 = h('div', { class: 'sc-err' }), say2 = msg(m2);
    const doCode = async () => {
      try { const code = unwrap(await api.socialNewRecovery(rPass.input.value)); rPass.input.value = ''; say2('', true); showCode(code, { title: 'Tu nuevo código de recuperación', onDone: openAccount }); }
      catch (e) { say2(e.message); }
    };
    // borrar
    const dPass = passField('Tu contraseña para confirmar');
    const m3 = h('div', { class: 'sc-err' }), say3 = msg(m3);
    const doDelete = async () => {
      try { snap = unwrap(await api.socialDeleteAccount(dPass.input.value)); $('#modalRoot').innerHTML = ''; lastMe = null; await refresh(); mode = ''; repaint(); toast('Cuenta eliminada'); }
      catch (e) { say3(e.message); }
    };
    openModal({
      title: 'Mi cuenta (@' + snap.me + ')',
      body: h('div', { class: 'sc-acct' },
        h('div', { class: 'sc-sec' }, 'Cambiar contraseña'), cOld.el, cNew.el, cNew2.el, m1,
        h('div', { class: 'sc-row' }, h('button', { class: 'btn green sm', onClick: doPass }, h('span', null, 'Cambiar contraseña'))),
        h('div', { class: 'sc-sec' }, 'Código de recuperación'),
        h('div', { class: 'sc-hint' }, 'Genera un código nuevo (el anterior deja de servir). Hazlo si perdiste el tuyo o si tu cuenta es anterior a esta función.'),
        rPass.el, m2, h('div', { class: 'sc-row' }, h('button', { class: 'btn ghost sm', onClick: doCode }, h('span', null, 'Generar código nuevo'))),
        h('div', { class: 'sc-sec danger' }, 'Eliminar cuenta'),
        h('div', { class: 'sc-hint' }, 'Borra tu cuenta, tu perfil, tus playlists publicadas y tus amistades del servidor. No se puede deshacer.'),
        dPass.el, m3, h('div', { class: 'sc-row' }, h('button', { class: 'btn ghost sm sc-danger', onClick: doDelete }, h('span', null, 'Eliminar mi cuenta')))),
      actions: [{ label: 'Cerrar' }]
    });
  }

  function buildMain() {
    nodes.left = h('div', { class: 'sc-left' });
    nodes.chat = h('div', { class: 'sc-chat' });
    document.querySelectorAll('body > .sc-chat.ov').forEach((e) => e.remove());   // un chat viejo a pantalla completa
    nodes.wrap = h('div', { class: 'sc-wrap' }, nodes.left, nodes.chat);
    root.append(nodes.wrap);
  }

  function paintLeft() {
    if (!nodes.left || !snap) return;
    const L = nodes.left; const keep = L.querySelector('.sc-list') ? L.querySelector('.sc-list').scrollTop : 0;
    const typed = L.querySelector('.sc-add input') ? L.querySelector('.sc-add input').value : '';
    const refocus = !!(document.activeElement && L.contains(document.activeElement) && document.activeElement.closest('.sc-add'));
    L.innerHTML = '';
    L.append(h('div', { class: 'sc-me' }, h('div', { class: 'sc-meclick', title: 'Ver mi perfil', onClick: () => navigate('profile', snap.me) }, avatar(snap.me, true), h('div', { class: 'meta' }, h('div', { class: 't' }, nameOf(snap.me)), h('div', { class: 's' }, snap.offline ? 'Sin conexión' : 'En línea'))),
      h('button', { class: 'icon-btn', title: 'Mi cuenta', html: ICON.gear, onClick: openAccount }),
      h('button', { class: 'icon-btn', title: 'Cerrar sesión', html: ICON.close, onClick: async () => { await api.socialLogout(); await refresh(); mode = ''; repaint(); } })));
    const sw = h('div', { class: 'switch' + (snap.sharing ? ' on' : ''), onClick: async () => { try { snap = unwrap(await api.socialSharing(!snap.sharing)); paintLeft(); } catch (e) { toast(e.message); } } });
    L.append(h('div', { class: 'swrow sc-share' }, h('div', null, h('div', null, 'Mostrar lo que escucho'), h('div', { class: 'sd' }, 'Tus amigos ven tu canción')), sw));
    if (snap.error) L.append(h('div', { class: 'sc-warn' }, snap.error));
    const add = h('input', { class: 'field', type: 'text', placeholder: 'Agregar amigo por su usuario', spellcheck: 'false', maxlength: '20', value: typed });
    const doAdd = async () => {
      const v = add.value.trim(); if (!v) return;
      try {
        const r = unwrap(await api.socialAddFriend(v));
        add.value = ''; toast(r.status === 'accepted' ? '¡Ya son amigos!' : 'Solicitud enviada a ' + v.toLowerCase());
        await refresh(); paintLeft();
      } catch (e) { toast(e.message); }
    };
    add.addEventListener('keydown', (e) => { if (e.key === 'Enter') doAdd(); });
    L.append(h('div', { class: 'sc-add' }, add, h('button', { class: 'icon-btn', title: 'Agregar', html: ICON.plus, onClick: doAdd })));
    if (snap.requests.length) {
      L.append(h('div', { class: 'sc-sub' }, 'Solicitudes'));
      for (const n of snap.requests) L.append(h('div', { class: 'sc-req' }, avatar(n, false), h('div', { class: 'meta' }, h('div', { class: 't' }, n), h('div', { class: 's' }, 'quiere ser tu amigo')),
        h('button', { class: 'icon-btn ok', title: 'Aceptar', html: ICON.check, onClick: async () => { try { snap = unwrap(await api.socialRespond(n, true)); paintLeft(); } catch (e) { toast(e.message); } } }),
        h('button', { class: 'icon-btn', title: 'Rechazar', html: ICON.close, onClick: async () => { try { snap = unwrap(await api.socialRespond(n, false)); paintLeft(); } catch (e) { toast(e.message); } } })));
    }
    if (snap.outgoing && snap.outgoing.length) {
      L.append(h('div', { class: 'sc-sub' }, 'Enviadas'));
      for (const n of snap.outgoing) L.append(h('div', { class: 'sc-req' }, avatar(n, false), h('div', { class: 'meta' }, h('div', { class: 't' }, n), h('div', { class: 's' }, 'esperando respuesta')),
        h('button', { class: 'icon-btn', title: 'Cancelar solicitud', html: ICON.close, onClick: async () => { try { snap = unwrap(await api.socialCancelRequest(n)); paintLeft(); } catch (e) { toast(e.message); } } })));
    }
    L.append(h('div', { class: 'sc-sub' }, 'Amigos'));
    const list = h('div', { class: 'sc-list' });
    if (!snap.friends.length) list.append(h('div', { class: 'sc-none' }, 'Aún no tienes amigos. Escribe arriba el usuario de alguien para mandarle una solicitud.'));
    for (const f of snap.friends) {
      const line = f.playing && f.track ? '♪ ' + f.track.title + ' — ' + f.track.artist : f.online ? 'En línea' : 'Desconectado';
      list.append(h('div', { class: 'sc-fr' + (sel === f.name ? ' active' : ''), onClick: () => openChat(f.name), onContextmenu: (e) => { e.preventDefault(); friendMenu(e.clientX, e.clientY, f.name); } },
        avatar(f.name, f.online), h('div', { class: 'meta' }, h('div', { class: 't' }, nameOf(f.name)), h('div', { class: 's' + (f.playing ? ' now' : '') }, line)),
        f.unread ? h('div', { class: 'sc-badge' }, f.unread > 99 ? '99+' : String(f.unread)) : null));
    }
    L.append(list);
    list.scrollTop = keep;
    if (refocus) { add.focus(); add.setSelectionRange(add.value.length, add.value.length); }
  }
  function friendMenu(x, y, name) {
    showMenu(x, y, [
      { label: 'Ver perfil', icon: 'artist', onClick: () => navigate('profile', name) },
      { label: 'Abrir chat', icon: 'chat', onClick: () => openChat(name) },
      { label: 'Mandar una canción…', icon: 'send', onClick: () => pickSong(name) },
      { sep: true },
      { label: 'Quitar de mis amigos', icon: 'trash', onClick: async () => {
        try { snap = unwrap(await api.socialRemoveFriend(name)); if (sel === name) { sel = null; msgs = []; } paintLeft(); paintChat(false); toast('Quitaste a ' + name); } catch (e) { toast(e.message); }
      } }
    ]);
  }

  // ============================================================
  //  Chat (pantalla completa, con tema propio)
  // ============================================================
  const CHAT_PK = 'lf-chat-prefs';
  const CHAT_THEMES = [
    { id: 'noche', name: 'Noche', bg: 'linear-gradient(180deg,#101012,#0a0a0b)' },
    { id: 'medianoche', name: 'Medianoche', bg: 'linear-gradient(165deg,#0c1230,#1d1247)' },
    { id: 'bosque', name: 'Bosque', bg: 'linear-gradient(165deg,#05150d,#103321)' },
    { id: 'atardecer', name: 'Atardecer', bg: 'linear-gradient(165deg,#2b0f1e,#4d2210)' },
    { id: 'rosa', name: 'Rosa', bg: 'linear-gradient(165deg,#2b0a1f,#521239)' },
    { id: 'oceano', name: 'Océano', bg: 'linear-gradient(165deg,#04202b,#0b4458)' },
    { id: 'carbon', name: 'Negro', bg: '#000' }
  ];
  const CHAT_COLORS = ['#1ed760', '#3b82f6', '#8b5cf6', '#ec4899', '#f97316', '#ef4444', '#14b8a6', '#eab308'];
  const CHAT_SHAPES = { round: ['Redondas', 20], soft: ['Suaves', 12], square: ['Cuadradas', 4] };
  const CHAT_SIZES = { s: ['Pequeña', 13], m: ['Normal', 15], l: ['Grande', 17.5] };
  const SVG_PAL = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 3a9 9 0 0 0 0 18c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.3-.5-.8-.5-1.2 0-1.1.9-2 2-2h2.4c2.2 0 4-1.8 4-4 0-4.4-4-7.5-9.4-7.5zM6.5 12a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm3-4a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm5 0a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm3 4a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3z"/></svg>';

  function chatPrefs() {
    let p = {};
    try { p = JSON.parse(localStorage.getItem(CHAT_PK) || '{}') || {}; } catch (_) { p = {}; }
    return {
      theme: CHAT_THEMES.some((t) => t.id === p.theme) ? p.theme : 'noche',
      mine: /^#[0-9a-f]{6}$/i.test(p.mine || '') ? p.mine : '#1ed760',
      shape: CHAT_SHAPES[p.shape] ? p.shape : 'round',
      size: CHAT_SIZES[p.size] ? p.size : 'm',
      glass: p.glass !== false
    };
  }
  const saveChatPrefs = (p) => { try { localStorage.setItem(CHAT_PK, JSON.stringify(p)); } catch (_) { /* sin almacenamiento */ } };
  const inkOn = (hex) => {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return '#fff';
    const n = parseInt(m[1], 16);
    return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255 > 0.62 ? '#08170d' : '#fff';
  };
  function applyChatPrefs(el, p) {
    if (!el) return;
    p = p || chatPrefs();
    const th = CHAT_THEMES.find((t) => t.id === p.theme) || CHAT_THEMES[0];
    const s = el.style;
    s.setProperty('--cb-bg', th.bg);
    s.setProperty('--cb-mine', p.mine);
    s.setProperty('--cb-mine-fg', inkOn(p.mine));
    s.setProperty('--cb-theirs', p.glass ? 'rgba(255,255,255,.10)' : '#2a2a2e');
    s.setProperty('--cb-r', CHAT_SHAPES[p.shape][1] + 'px');
    s.setProperty('--cb-fs', CHAT_SIZES[p.size][1] + 'px');
  }

  function openChatStyle() {
    let p = chatPrefs();
    const body = h('div', { class: 'cm-sets' });
    const prev = h('div', { class: 'cm-prev' },
      h('div', { class: 'cm theirs' }, h('div', { class: 'cm-b' }, h('div', { class: 'cm-t' }, '¿Escuchaste lo nuevo?'), h('div', { class: 'cm-time' }, '9:41'))),
      h('div', { class: 'cm mine' }, h('div', { class: 'cm-b' }, h('div', { class: 'cm-t' }, 'Sí, está buenísimo 🔥'), h('div', { class: 'cm-time' }, '9:42'))));
    const set = (k, v) => { p = { ...p, [k]: v }; saveChatPrefs(p); applyChatPrefs(nodes.chat, p); applyChatPrefs(prev, p); render(); };
    const chip = (label, on, fn) => h('button', { class: 'cm-chip' + (on ? ' on' : ''), onClick: fn }, label);
    function render() {
      body.innerHTML = '';
      body.append(prev);
      body.append(h('div', { class: 'cm-lbl' }, 'Fondo'),
        h('div', { class: 'cm-row' }, CHAT_THEMES.map((t) => h('button', { class: 'cm-th' + (p.theme === t.id ? ' on' : ''), title: t.name, style: { background: t.bg }, onClick: () => set('theme', t.id) }, h('span', null, t.name)))));
      const custom = h('input', { type: 'color', class: 'cm-color', value: p.mine, title: 'Elegir otro color' });
      custom.addEventListener('input', () => { p = { ...p, mine: custom.value }; saveChatPrefs(p); applyChatPrefs(nodes.chat, p); applyChatPrefs(prev, p); });
      custom.addEventListener('change', render);
      body.append(h('div', { class: 'cm-lbl' }, 'Color de tus burbujas'),
        h('div', { class: 'cm-row' }, CHAT_COLORS.map((c) => h('button', { class: 'cm-sw' + (p.mine.toLowerCase() === c ? ' on' : ''), style: { background: c }, title: c, onClick: () => set('mine', c) })), custom));
      body.append(h('div', { class: 'cm-lbl' }, 'Forma'),
        h('div', { class: 'cm-row' }, Object.keys(CHAT_SHAPES).map((k) => chip(CHAT_SHAPES[k][0], p.shape === k, () => set('shape', k)))));
      body.append(h('div', { class: 'cm-lbl' }, 'Tamaño de letra'),
        h('div', { class: 'cm-row' }, Object.keys(CHAT_SIZES).map((k) => chip(CHAT_SIZES[k][0], p.size === k, () => set('size', k)))));
      body.append(h('div', { class: 'cm-lbl' }, 'Burbujas de tus amigos'),
        h('div', { class: 'cm-row' }, chip('Cristal', p.glass, () => set('glass', true)), chip('Sólidas', !p.glass, () => set('glass', false))));
    }
    applyChatPrefs(prev, p);
    render();
    openModal({ title: 'Personalizar chat', body, actions: [{ label: 'Listo', primary: true }] });
  }

  const dayKey = (at) => { const d = new Date(at); return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate(); };
  function dayLabel(at) {
    const d = new Date(at), now = new Date();
    const k = dayKey(d);
    if (k === dayKey(now)) return 'Hoy';
    if (k === dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))) return 'Ayer';
    return d.toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' });
  }
  const atBottom = (M, slack) => M.scrollHeight - M.scrollTop - M.clientHeight < (slack || 120);
  function toEnd(M) { M.scrollTop = M.scrollHeight; requestAnimationFrame(() => { M.scrollTop = M.scrollHeight; }); }

  function closeChatView() { sel = null; msgs = []; nodes.msgs = null; paintLeft(); paintChat(false); }

  function paintChat(forceBottom) {
    const C = nodes.chat; if (!C || !snap) return;
    const f = snap.friends.find((x) => x.name === sel);
    if (nodes.wrap) nodes.wrap.classList.toggle('inchat', !!f);
    if (!f) {
      sel = null; nodes.msgs = null; nodes.chatFor = null;
      C.className = 'sc-chat'; C.removeAttribute('style'); C.innerHTML = '';
      if (nodes.wrap && C.parentNode !== nodes.wrap) nodes.wrap.append(C);
      C.append(h('div', { class: 'sc-empty' }, h('div', { html: ICON.chat }), h('div', null, 'Elige un amigo para chatear'), h('div', { class: 'sd' }, 'Aquí también verás qué canción está escuchando.')));
      return;
    }
    // El chat vive pegado al <body>, a pantalla completa: no depende del alto ni del scroll de la página de atrás
    if (C.parentNode !== document.body) document.body.appendChild(C);
    C.className = 'sc-chat ov';
    if (!nodes.msgs || nodes.chatFor !== sel) {
      C.innerHTML = ''; nodes.chatFor = sel;
      applyChatPrefs(C);
      nodes.head = h('div', { class: 'sc-chead' });
      nodes.np = h('div', { class: 'cm-np-wrap' });
      nodes.msgs = h('div', { class: 'cm-msgs' });
      nodes.keys = null; nodes.unseen = 0;
      const down = h('button', { class: 'cm-down', title: 'Ir al último mensaje', html: ICON.back });
      nodes.down = down;
      down.addEventListener('click', () => { nodes.unseen = 0; down.removeAttribute('data-n'); toEnd(nodes.msgs); });
      nodes.msgs.addEventListener('scroll', () => {
        const far = !atBottom(nodes.msgs, 260);
        down.classList.toggle('show', far);
        if (!far && nodes.unseen) { nodes.unseen = 0; down.removeAttribute('data-n'); }
      }, { passive: true });
      const input = h('textarea', { class: 'cm-input', rows: '1', placeholder: 'Escribe un mensaje…', enterkeyhint: 'send', autocomplete: 'off', autocapitalize: 'sentences' });
      const sendBtn = h('button', { class: 'cm-send', title: 'Enviar', html: ICON.send, onClick: () => sendText(input) });
      const compose = h('div', { class: 'cm-comp' },
        h('button', { class: 'cm-ib', title: 'Mandar una canción', html: ICON.songs, onClick: () => pickSong(sel) }), input, sendBtn);
      const grow = () => {
        const M = nodes.msgs, near = M && atBottom(M, 80);
        input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 112) + 'px';
        compose.classList.toggle('has-text', !!input.value.trim());
        if (near) M.scrollTop = M.scrollHeight;
      };
      input.addEventListener('input', grow);
      // Enter envía; Mayús+Enter hace salto de línea; mientras el teclado compone una palabra NO se envía
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); sendText(input); } });
      sendBtn.addEventListener('mousedown', (e) => e.preventDefault());   // al enviar, el teclado no se cierra
      const inner = h('div', { class: 'cm-in' }, nodes.head, nodes.np, h('div', { class: 'cm-body' }, nodes.msgs, down), compose);
      C.append(inner);
      forceBottom = true;
    }
    nodes.head.innerHTML = '';
    const sub = f.playing && f.track ? '♪ ' + f.track.title + ' — ' + (f.track.artist || '') : f.online ? 'En línea' : 'Desconectado';
    nodes.head.append(
      h('button', { class: 'cm-ib', title: 'Volver', html: ICON.back, onClick: closeChatView }),
      h('div', { class: 'sc-meclick', title: 'Ver perfil', onClick: () => navigate('profile', f.name) }, avatar(f.name, f.online),
        h('div', { class: 'meta' }, h('div', { class: 't' }, nameOf(f.name)), h('div', { class: 's' + (f.playing ? ' now' : '') }, sub))),
      h('button', { class: 'cm-ib', title: 'Personalizar chat', html: SVG_PAL, onClick: openChatStyle }),
      h('button', { class: 'cm-ib', title: 'Más', html: ICON.dots, onClick: (e) => friendMenu(e.clientX, e.clientY, f.name) }));
    nodes.np.innerHTML = '';
    if (f.playing && f.track) {
      nodes.np.append(h('div', { class: 'cm-np' },
        h('span', { class: 'cm-np-i', html: ICON.songs }),
        h('span', { class: 'cm-np-t' }, f.track.title + (f.track.artist ? ' — ' + f.track.artist : '')),
        f.track.src ? h('button', { class: 'cm-np-b', onClick: () => playShared(f.track) }, 'Escuchar') : null));
    }
    paintMsgs(forceBottom);
  }

  function msgNode(m, prev, isNew) {
    const mine = m.from === snap.me;
    let body;
    if (m.type === 'track' && m.track) {
      const t = resolveTrack(m.track);
      body = h('div', { class: 'cm-trk', onClick: () => playShared(m.track) },
        coverEl(t && t.cover, '', m.track.album || m.track.title),
        h('div', { class: 'm' }, h('div', { class: 'tt' }, m.track.title || 'Canción'), h('div', { class: 'ar' }, m.track.artist || 'Artista desconocido')),
        h('div', { class: 'pl', html: ICON.play }));
      if (m.text) body = h('div', null, body, h('div', { class: 'cm-t' }, m.text));
    } else if (m.type === 'lyric' && m.lyric) {
      const ly = m.lyric;
      body = h('div', { class: 'cm-lyr', style: { '--lc': ly.color || '#1db954' }, onClick: ly.src ? () => playShared({ src: ly.src, title: ly.title, artist: ly.artist, album: ly.album, duration: 0 }) : null },
        h('div', { class: 'cm-lyr-t' }, ly.lines.map((x) => h('p', null, x))),
        h('div', { class: 'cm-lyr-f' }, h('b', null, ly.title), ly.artist ? ' · ' + ly.artist : '', ly.src ? h('span', { class: 'cm-lyr-pl', html: ICON.play }) : null));
    } else body = h('div', { class: 'cm-t' }, m.text || '');
    const cont = prev && prev.from === m.from && dayKey(prev.at) === dayKey(m.at) && Math.abs(new Date(m.at) - new Date(prev.at)) < 180000;
    return h('div', { class: 'cm ' + (mine ? 'mine' : 'theirs') + (cont ? ' cont' : '') + (isNew ? ' new' : '') },
      h('div', { class: 'cm-b' + (m.type === 'track' ? ' has-trk' : m.type === 'lyric' && m.lyric ? ' has-lyr' : '') }, body, h('div', { class: 'cm-time' }, hhmm(m.at))));
  }
  function addMsg(parent, i, isNew) {
    const m = msgs[i], prev = i > 0 ? msgs[i - 1] : null;
    if (!prev || dayKey(prev.at) !== dayKey(m.at)) parent.append(h('div', { class: 'cm-day' }, dayLabel(m.at)));
    parent.append(msgNode(m, prev, isNew));
  }

  // Solo se agregan los mensajes nuevos; si estás leyendo mensajes viejos, no te mueve de donde estás
  function paintMsgs(forceBottom) {
    const M = nodes.msgs; if (!M) return;
    const near = atBottom(M, 120);
    const keys = msgs.map((m) => (m.at || '') + '|' + m.from + '|' + (m.type || '') + '|' + (m.text || ''));
    const prev = nodes.keys || [];
    const append = nodes.keysFor === sel && prev.length > 0 && prev.length <= keys.length && prev.every((k, i) => k === keys[i]);
    if (!append) {
      M.innerHTML = '';
      if (!msgs.length) M.append(h('div', { class: 'cm-none' }, 'Aún no hay mensajes. ¡Saluda! 👋'));
      const fr = document.createDocumentFragment();
      for (let i = 0; i < msgs.length; i++) addMsg(fr, i, false);
      M.append(fr);
    } else if (keys.length > prev.length) {
      const fr = document.createDocumentFragment();
      for (let i = prev.length; i < msgs.length; i++) addMsg(fr, i, true);
      M.append(fr);
      if (!forceBottom && !near && nodes.down) {
        for (let i = prev.length; i < msgs.length; i++) if (msgs[i].from !== snap.me) nodes.unseen = (nodes.unseen || 0) + 1;
        if (nodes.unseen) nodes.down.setAttribute('data-n', nodes.unseen > 99 ? '99+' : String(nodes.unseen));
      }
    }
    nodes.keys = keys; nodes.keysFor = sel;
    if (forceBottom || near) toEnd(M);
  }

  // Si sales de «Amigos» con el chat abierto, el chat a pantalla completa se quita (vuelve al abrir Amigos)
  setInterval(() => {
    const C = nodes.chat;
    if (C && C.parentNode === document.body && !mounted()) C.remove();
  }, 400);

  window.Social = { syncNotif, sendLyric, init, view, menuItem, onPlayState, refreshBadge, snap: () => snap, refresh, avatar, nameOf, openChatWith, closeChat: closeChatView, unwrap, resolveTrack, playShared };
})();
