'use strict';
/* ============================================================
   LocalFy – interfaz del reproductor
   ============================================================ */
const api = window.localfy;
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

// Crea elementos del DOM de forma segura (no interpreta HTML de los metadatos)
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style' && typeof v === 'object') {
        for (const [sk, sv] of Object.entries(v)) (sk.startsWith('--') ? el.style.setProperty(sk, sv) : (el.style[sk] = sv));
      } else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'html') el.innerHTML = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

const svg = (d, vb = '0 0 24 24') => `<svg viewBox="${vb}" aria-hidden="true">${d}</svg>`;
const ICON = {
  play: svg('<path d="M8 5v14l11-7z"/>'),
  down: svg('<path d="M5 20h14v-2H5v2zM19 9h-4V3H9v6H5l7 7 7-7z"/>'),
  pause: svg('<path d="M6 5h4v14H6zM14 5h4v14h-4z"/>'),
  next: svg('<path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z"/>'),
  prev: svg('<path d="M6 6h2v12H6zM9.5 12l8.5 6V6z"/>'),
  shuffle: svg('<path d="M10.59 9.17L5.41 4 4 5.41l5.17 5.17 1.42-1.41zM14.5 4l2.04 2.04L4 18.59 5.41 20 17.96 7.46 20 9.5V4h-5.5zm.33 9.41l-1.41 1.41 3.13 3.13L14.5 20H20v-5.5l-2.04 2.04-3.13-3.13z"/>'),
  repeat: svg('<path d="M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4z"/>'),
  repeat1: svg('<path d="M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4zm-4-2V9h-1l-2 1v1h1.5v4H13z"/>'),
  heart: svg('<path d="M16.5 3c-1.74 0-3.41.81-4.5 2.09C10.91 3.81 9.24 3 7.5 3 4.42 3 2 5.42 2 8.5c0 3.78 3.4 6.86 8.55 11.54L12 21.35l1.45-1.32C18.6 15.36 22 12.28 22 8.5 22 5.42 19.58 3 16.5 3zm-4.4 15.55l-.1.1-.1-.1C7.14 14.24 4 11.39 4 8.5 4 6.5 5.5 5 7.5 5c1.54 0 3.04.99 3.57 2.36h1.87C13.46 5.99 14.96 5 16.5 5c2 0 3.5 1.5 3.5 3.5 0 2.89-3.14 5.74-7.9 10.05z"/>'),
  heartOn: svg('<path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/>'),
  vol: svg('<path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 7.97v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"/>'),
  volLow: svg('<path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 7.97v8.05c1.48-.73 2.5-2.25 2.5-4.02z"/>'),
  mute: svg('<path d="M3 9v6h4l5 5V4L7 9H3zm13.59 3L14 9.41 15.41 8 18 10.59 20.59 8 22 9.41 19.41 12 22 14.59 20.59 16 18 13.41 15.41 16 14 14.59 16.59 12z"/>'),
  queue: svg('<path d="M15 6H3v2h12V6zm0 4H3v2h12v-2zM3 16h8v-2H3v2zM17 6v8.18c-.31-.11-.65-.18-1-.18-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3V8h3V6h-5z"/>'),
  mic: svg('<path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3zm5.3-3c0 3-2.54 5.1-5.3 5.1S6.7 14 6.7 11H5c0 3.41 2.72 6.23 6 6.72V21h2v-3.28c3.28-.48 6-3.3 6-6.72h-1.7z"/>'),
  pip: svg('<path d="M19 11h-8v6h8v-6zm4 8V4.98C23 3.88 22.1 3 21 3H3c-1.1 0-2 .88-2 1.98V19c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2zm-2 .02H3V4.97h18v14.05z"/>'),
  full: svg('<path d="M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z"/>'),
  home: svg('<path d="M12 3l9 8h-3v9h-5v-6h-2v6H6v-9H3z"/>'),
  search: svg('<path d="M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"/>'),
  library: svg('<path d="M4 4h2v16H4zm4 0h2v16H8zm4.5.5l1.9-.5 4.1 15.5-1.9.5z"/>'),
  songs: svg('<path d="M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6z"/>'),
  albums: svg('<path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 14.5a4.5 4.5 0 1 1 0-9 4.5 4.5 0 0 1 0 9zm0-6a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z"/>'),
  artist: svg('<path d="M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zm0 2.25c-3 0-9 1.5-9 4.5V21h18v-2.25c0-3-6-4.5-9-4.5z"/>'),
  plus: svg('<path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"/>'),
  folder: svg('<path d="M10 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z"/>'),
  dots: svg('<path d="M6 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm12 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm-6 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4z"/>'),
  close: svg('<path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/>'),
  back: svg('<path d="M15.41 7.41L14 6l-6 6 6 6 1.41-1.41L10.83 12z"/>'),
  fwd: svg('<path d="M8.59 16.59L13.17 12 8.59 7.41 10 6l6 6-6 6-1.41-1.41z"/>'),
  filter: svg('<path d="M10 18h4v-2h-4v2zM3 6v2h18V6H3zm3 7h12v-2H6v2z"/>'),
  gear: svg('<path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.488.488 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.484.484 0 0 0-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6A3.6 3.6 0 1 1 12 8.4a3.6 3.6 0 0 1 0 7.2z"/>'),
  video: svg('<path d="M17 10.5V7c0-.55-.45-1-1-1H4c-.55 0-1 .45-1 1v10c0 .55.45 1 1 1h12c.55 0 1-.45 1-1v-3.5l4 4v-11l-4 4z"/>'),
  check: svg('<path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/>'),
  trash: svg('<path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/>'),
  edit: svg('<path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/>'),
  refresh: svg('<path d="M17.65 6.35A7.95 7.95 0 0 0 12 4a8 8 0 1 0 7.73 10h-2.08A6 6 0 1 1 12 6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z"/>'),
  wrapped: svg('<path d="M4 13h3v7H4zm5-9h3v16H9zm5 5h3v11h-3zm5-3h2v14h-2z"/>'),
  chat: svg('<path d="M20 2H4a2 2 0 0 0-2 2v18l4-4h14a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2zM6 9h12v2H6zm8 5H6v-2h8zm4-6H6V6h12z"/>'),
  send: svg('<path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z"/>'),
  qadd: svg('<path d="M14 10H3v2h11v-2zm0-4H3v2h11V6zm4 8v-4h-2v4h-4v2h4v4h2v-4h4v-2h-4zM3 16h7v-2H3v2z"/>')
};
const setIcon = (el, name) => { el.innerHTML = ICON[name]; };

// ---------- Utilidades ----------
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const dirOf = (p) => p.replace(/[\\/][^\\/]*$/, '');
const extOf = (p) => (p.match(/\.[^.\\/]+$/) || [''])[0].toLowerCase();
const B2 = { base: '', token: '', stream: '', share: '', bucket: '', mode: 0, confirmed: false };   // se llenan al conectar con Tigris
// Streaming por Cloudflare (gratis, sin gastar el límite diario de Tigris). Formas de pedir el archivo al worker, en orden de prueba:
// si una no responde se prueba la siguiente y al final se usa Tigris directo. La que funcione se recuerda (S.streamMode).
const STREAM_MODES = ['file+tok', 'file', 'path+tok', 'path', 'direct'];
function b2Url(rel, forceDirect) {
  const tok = B2.token ? `?Authorization=${encodeURIComponent(B2.token)}` : '';
  const mode = B2.stream && !forceDirect ? (STREAM_MODES[B2.mode] || 'direct') : 'direct';
  const root = B2.stream.replace(/\/+$/, '');
  if (mode === 'file+tok') return `${root}/file/${encodeURIComponent(B2.bucket)}/${rel}${tok}`;
  if (mode === 'file') return `${root}/file/${encodeURIComponent(B2.bucket)}/${rel}`;
  if (mode === 'path+tok') return `${root}/${rel}${tok}`;
  if (mode === 'path') return `${root}/${rel}`;
  return `${B2.base}${rel}${tok}`;
}
// ---------- Descargas para escuchar sin internet ----------
// DL.map: «b2:ruta» → enlace local. Si una canción está descargada, suena desde el dispositivo (no gasta solicitudes del servidor).
const DL = { map: {}, size: 0, busy: false };
async function dlInit() {
  try {
    const r = await api.dlList();
    DL.map = {}; DL.size = (r && r.total) || 0;
    for (const [ref, v] of Object.entries((r && r.items) || {})) DL.map[ref] = v.url || fileUrl(v.path);
  } catch { /* sin descargas */ }
}
const dlMB = (n) => (n >= 1073741824 ? (n / 1073741824).toFixed(2) + ' GB' : Math.max(1, Math.round(n / 1048576)) + ' MB');
async function downloadTracks(list) {
  const todo = (list || []).filter((t) => t && t.remote && !DL.map[t.path]);
  if (!todo.length) { toast('Ya está todo descargado'); return; }
  if (DL.busy) { toast('Ya hay una descarga en curso'); return; }
  DL.busy = true;
  let ok = 0, fail = 0;
  for (let i = 0; i < todo.length; i++) {
    toast(`Descargando ${i + 1} de ${todo.length}…`);
    try {
      const r = await api.dlGet(todo[i].path);
      DL.map[todo[i].path] = r.url || fileUrl(r.path);
      DL.size += r.size || 0; ok++;
    } catch { fail++; }
  }
  DL.busy = false;
  toast(fail ? `Descargadas ${ok}. No se pudieron ${fail} (revisa tu internet)` : (ok === 1 ? 'Canción descargada' : `${ok} canciones descargadas`));
}
async function removeDownloads(list) {
  const refs = (list || []).filter((t) => t && DL.map[t.path]).map((t) => t.path);
  if (!refs.length) return;
  try { await api.dlRemove(refs); } catch { /* ya no estaban */ }
  for (const r of refs) delete DL.map[r];
  await dlInit();
  toast(refs.length === 1 ? 'Descarga eliminada' : `${refs.length} descargas eliminadas`);
}
function dlMenuItem(list) {
  const rem = (list || []).filter((t) => t && t.remote);
  if (!rem.length) return null;
  if (rem.every((t) => DL.map[t.path])) return { label: rem.length > 1 ? 'Quitar descargas' : 'Quitar descarga', icon: 'trash', onClick: () => removeDownloads(rem) };
  return { label: 'Descargar para escuchar sin internet', icon: 'down', onClick: () => downloadTracks(rem) };
}

function fileUrl(p, forceDirect) {
  if (!p) return '';
  if (p.startsWith('b2:') && DL.map[p]) return DL.map[p];
  if (p.startsWith('b2:')) return B2.base ? b2Url(p.slice(3).split('/').map(encodeURIComponent).join('/'), forceDirect) : '';
  if (p.startsWith('lfloc:')) return (window.lfLocalUrl && window.lfLocalUrl(p.slice(6))) || '';   // canción o canvas guardados en el teléfono
  if (/^https?:/i.test(p) || /^(data|blob):/i.test(p)) return p;
  if (p.startsWith('lfcov:')) return (window.lfCoverUrl && window.lfCoverUrl(p.slice(6))) || '';
  let s = p.replace(/\\/g, '/');
  if (!s.startsWith('/')) s = '/' + s;
  return 'file://' + s.split('/').map((seg, i) => (i === 1 && /^[A-Za-z]:$/.test(seg) ? seg : encodeURIComponent(seg))).join('/');
}
function fmtTime(sec) {
  sec = Math.max(0, Math.floor(sec || 0));
  const hh = Math.floor(sec / 3600), mm = Math.floor((sec % 3600) / 60), ss = sec % 60;
  return hh ? `${hh}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : `${mm}:${String(ss).padStart(2, '0')}`;
}
function fmtTotal(sec) {
  sec = Math.round(sec || 0);
  const hh = Math.floor(sec / 3600), mm = Math.floor((sec % 3600) / 60);
  if (hh) return `${hh} h ${mm} min`;
  return `${mm} min ${sec % 60} s`;
}
const COL = new Intl.Collator('es', { numeric: true, sensitivity: 'base' });
const COLS = new Intl.Collator('es');
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
// Aviva un color (#rrggbb) para usarlo en degradados: sube saturación y fija la luminosidad
function vivid(hex, l = 0.3, minS = 0.4) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return '';
  const n = parseInt(m[1], 16);
  const r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let hh = 0, ss = 0;
  const li = (mx + mn) / 2;
  if (d) {
    ss = d / (1 - Math.abs(2 * li - 1));
    hh = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    hh = (hh * 60 + 360) % 360;
    ss = Math.max(ss, minS);
  } else ss = 0;
  return `hsl(${Math.round(hh)} ${Math.round(Math.min(ss, 0.9) * 100)}% ${Math.round(l * 100)}%)`;
}
function hueOf(str) { let x = 0; for (let i = 0; i < str.length; i++) x = (x * 31 + str.charCodeAt(i)) >>> 0; return x % 360; }
const shuffleArr = (a) => { const r = a.slice(); for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; } return r; };
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

// ---------- Estado ----------
const S = {
  folders: [], tracks: [], T: new Map(), temp: new Map(), albums: new Map(), artists: new Map(),
  likes: [], playlists: [], recents: [], plays: {}, canvasTrack: {}, canvasAlbum: {}, lcvTrack: {}, lcvAlbum: {}, coverTrack: {}, coverAlbum: {}, coverArtist: {}, colorAlbum: {},
  log: [], logMeta: {}, firstSeen: {}, wrapped: {}, wrappedSeen: {}, logStart: 0, wrappedOwner: '',
  canvasEnabled: true, lrclib: true, deezer: true, volume: 0.8, muted: false, shuffle: false, repeat: 'off', panel: null,
  scan: null, loaded: false
};
const PERSIST = ['likes', 'playlists', 'recents', 'plays', 'log', 'logMeta', 'firstSeen', 'wrapped', 'wrappedSeen', 'logStart', 'wrappedOwner', 'canvasTrack', 'canvasAlbum', 'lcvTrack', 'lcvAlbum', 'canvasEnabled', 'lrclib', 'deezer', 'cs', 'csOwner', 'coverTrack', 'coverAlbum', 'coverArtist', 'colorAlbum', 'streamMode', 'streamFor', 'volume', 'muted', 'shuffle', 'repeat', 'panel', 'albumsView', 'keepAwake', 'fx', 'msgNotif', 'season', 'seasonPick', 'lyrTr'];
const saveKeys = debounce((keys) => { const patch = {}; for (const k of keys) patch[k] = S[k]; api.saveState(patch); }, 300);
const pending = new Set();
function save(...keys) { keys.forEach((k) => pending.add(k)); saveKeys([...pending]); setTimeout(() => pending.clear(), 400); if (keys.includes('playlists') && window.Profile) window.Profile.playlistsChanged(); if (window.CloudSync) window.CloudSync.changed(keys); }
const getTrack = (id) => S.T.get(id) || S.temp.get(id);

// ---------- Avisos, modales, menús ----------
let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

function openModal({ title, body, actions = [], onClose }) {
  const root = $('#modalRoot');
  const close = () => { root.innerHTML = ''; if (onClose) onClose(); };
  const acts = actions.map((a) => h('button', { class: 'btn sm ' + (a.primary ? 'green' : 'ghost'), onClick: () => { if (a.onClick && a.onClick(close) === false) return; if (!a.keep) close(); } }, a.label));
  const back = h('div', { class: 'back', onMousedown: (e) => { if (e.target === back) close(); } },
    h('div', { class: 'modal' }, h('h2', null, title), h('div', { class: 'mbody' }, body), acts.length ? h('div', { class: 'mact' }, acts) : null));
  root.innerHTML = ''; root.append(back);
  return close;
}

function askName({ title, label, value = '', okLabel = 'Guardar', max = 80, onOk }) {
  const input = h('input', { class: 'field', type: 'text', value, placeholder: label, maxlength: String(max), spellcheck: 'false' });
  const submit = (close) => { const v = input.value.trim(); if (!v) { input.focus(); return false; } onOk(v); close(); };
  const close = openModal({ title, body: input, actions: [{ label: 'Cancelar' }, { label: okLabel, primary: true, keep: true, onClick: submit }] });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(close); if (e.key === 'Escape') close(); });
  setTimeout(() => { input.focus(); input.select(); }, 30);
}

function closeMenu() { $('#menuRoot').innerHTML = ''; }
function showMenu(x, y, items) {
  const root = $('#menuRoot');
  root.innerHTML = '';
  const build = (list, isSub) => {
    const m = h('div', { class: 'ctx' + (isSub ? ' sub' : '') });
    for (const it of list) {
      if (it.sep) { m.append(h('div', { class: 'sep' })); continue; }
      const row = h('button', { class: 'mi' + (it.sub ? ' has-sub' : ''), disabled: it.disabled },
        it.icon ? h('span', { html: ICON[it.icon] }) : null, h('span', null, it.label),
        it.sub ? h('span', { class: 'arrow', html: ICON.fwd.replace('<svg', '<svg width="16" height="16"') }) : null);
      if (it.sub) row.append(build(it.sub, true));
      else row.addEventListener('click', (e) => { e.stopPropagation(); closeMenu(); it.onClick && it.onClick(); });
      m.append(row);
    }
    return m;
  };
  const menu = build(items, false);
  root.append(menu);
  const r = menu.getBoundingClientRect();
  menu.style.left = Math.max(6, Math.min(x, innerWidth - r.width - 6)) + 'px';
  menu.style.top = Math.max(6, Math.min(y, innerHeight - r.height - 6)) + 'px';
  if (x + r.width + 240 > innerWidth) $$('.sub', menu).forEach((s) => s.classList.add('left'));
}
addEventListener('mousedown', (e) => { if (!e.target.closest('.ctx')) closeMenu(); }, true);
addEventListener('blur', closeMenu);
addEventListener('resize', closeMenu);
addEventListener('wheel', (e) => { if (!e.target.closest('.ctx')) closeMenu(); }, { passive: true });

// ============================================================
//  Biblioteca: índices de álbumes y artistas
// ============================================================
const SEP_RE = /\s*(?:;|\s\/\s|\sfeat\.?\s|\sft\.?\s|\sfeaturing\s)\s*/i;
const primaryArtist = (a) => (a || '').split(SEP_RE)[0].trim() || 'Artista desconocido';

function setLibrary(tracks, folders) {
  if (folders) S.folders = folders;
  S.tracks = tracks;
  S.T = new Map();
  for (const t of tracks) { t._s = norm(t.title + ' ' + t.artist + ' ' + t.album); S.T.set(t.id, t); }
  buildIndex();
}

// Color propio de un álbum (#rrggbb): el de la luz del álbum y el del reproductor. '' = el de la portada
const HEX6 = /^#[0-9a-f]{6}$/i;
function albumColorOf(key) { const c = S.colorAlbum && S.colorAlbum[key]; return typeof c === 'string' && HEX6.test(c) ? c.toLowerCase() : ''; }

function buildIndex() {
  const albums = new Map(); const artists = new Map();
  for (const t of S.tracks) {
    // Los álbumes con el mismo nombre se fusionan (aunque tengan otra portada, otra carpeta u otro artista de álbum).
    // Solo los «desconocidos» siguen separados por carpeta, para no juntar canciones sueltas que no tienen nada en común.
    const ak = isUnknownAlbum(t.album) ? '¦' + norm(t.albumArtist) + '¦' + norm(t.dir || dirOf(t.path)) : '¦' + norm(t.album);
    if (t._co === undefined) { t._co = t.cover || ''; t._cc = t.color || ''; }     // portada original (archivo, carpeta o Deezer)
    const cvT = parseCv(S.coverTrack[t.id]), cvA = parseCv(S.coverAlbum[ak]), cv = cvT || cvA;
    if (cv) { t.cover = cv.data; t.color = cv.color || t._cc; } else { t.cover = t._co; t.color = t._cc; }
    t._cv = cvT ? 'track' : cvA ? 'album' : '';
    const baseColor = t.color;                                   // color «natural» (sin el color propio del álbum)
    const caCol = albumColorOf(ak);
    if (caCol) t.color = caCol;                                  // color elegido por ti para todo el álbum
    let al = albums.get(ak);
    if (!al) { al = { key: ak, name: t.album, albumArtist: t.albumArtist || '', artist: '', year: 0, tracks: [], cover: '', color: '', added: 0, artistSet: new Set() }; albums.set(ak, al); }
    al.tracks.push(t);
    if ((t.albumArtist || '') !== al.albumArtist) al.mixedAA = true;
    if (!al.cover && t.cover && t._cv !== 'track') { al.cover = t.cover; al.color = t.color; }
    if (t.year && !al.year) al.year = t.year;
    al.added = Math.max(al.added, t.added || 0);
    al.artistSet.add(norm(primaryArtist(t.artist)));
    t.albumKey = ak;
    const pa = primaryArtist(t.artist); const rk = norm(pa);
    let ar = artists.get(rk);
    if (!ar) { ar = { key: rk, name: pa, tracks: [], albums: new Map(), cover: '', color: '' }; artists.set(rk, ar); }
    ar.tracks.push(t); ar.albums.set(ak, al);
    if (t.apic && !ar.pic) { ar.pic = t.apic; ar.picColor = t.apicc || ''; }       // foto real del artista (Deezer)
    if (!ar.cover && t.cover && t._cv !== 'track') { ar.cover = t.cover; ar.color = baseColor; }
    t.artistKey = rk;
  }
  // Foto del artista: tuya (si la cambiaste) > la de Deezer > la portada de sus álbumes
  for (const ar of artists.values()) {
    const cvR = parseCv(S.coverArtist && S.coverArtist[ar.key]);
    ar.custom = !!cvR;
    if (!cvR && ar.pic) { ar.cover = ar.pic; ar.color = ar.picColor || ar.color; }     // la foto de Deezer manda sobre la portada de sus álbumes
    if (cvR) { ar.cover = cvR.data; ar.color = cvR.color || ar.color; }
  }
  for (const al of albums.values()) {
    al.tracks.sort((a, b) => (a.disc - b.disc) || (a.track - b.track) || COL.compare(a.title, b.title));
    if (!al.cover) { const x = al.tracks.find((t) => t.cover); if (x) { al.cover = x.cover; al.color = x.color; } }
    { const c = albumColorOf(al.key); if (c) al.color = c; }
    al.duration = al.tracks.reduce((s, t) => s + (t.duration || 0), 0);
    if (al.mixedAA) al.albumArtist = '';      // álbumes fusionados con distinto «artista del álbum»: se decide por los artistas de las canciones
    al.artist = al.albumArtist || (al.artistSet.size === 1 ? primaryArtist(al.tracks[0].artist) : 'Varios artistas');
    al.artistKey = norm(primaryArtist(al.albumArtist || al.tracks[0].artist));
    al.discs = new Set(al.tracks.map((t) => t.disc)).size;
  }
  S.albums = albums; S.artists = artists;
}

const albumList = () => [...S.albums.values()];
const artistList = () => [...S.artists.values()];

// ============================================================
//  Portadas personalizadas (por canción o por álbum completo)
//  Se guardan como «#color|data:image/jpeg;base64,…» en S.coverTrack[id] y S.coverAlbum[albumKey] y se sincronizan con tu cuenta.
//  Mandan sobre la portada del archivo / carpeta / Deezer; la de una canción manda sobre la de su álbum.
// ============================================================
const COVER_MAX = 90000;     // caracteres máximos por imagen (≈ 65 KB)
function parseCv(v) {
  if (typeof v !== 'string') return null;
  const i = v.indexOf('|');
  if (i < 0) return null;
  const d = v.slice(i + 1);
  return d.startsWith('data:image/') ? { color: v.slice(0, i), data: d } : null;
}
function pickImage() {
  return new Promise((resolve) => {
    const i = document.createElement('input');
    i.type = 'file'; i.accept = 'image/*'; i.style.display = 'none';
    i.onchange = () => { const f = i.files && i.files[0]; i.remove(); resolve(f || null); };
    i.oncancel = () => { i.remove(); resolve(null); };
    document.body.appendChild(i); i.click();
  });
}
// Recorta al centro en cuadrado, reduce y calcula el color dominante
async function coverFromFile(file) {
  const src = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(new Error('lectura')); r.readAsDataURL(file); });
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('imagen')); i.src = src; });
  const w = img.naturalWidth, hh = img.naturalHeight;
  if (!w || !hh) throw new Error('imagen');
  const side = Math.min(w, hh), sx = (w - side) / 2, sy = (hh - side) / 2;
  let size = Math.min(400, side), data = '';
  for (const q of [0.86, 0.78, 0.7, 0.6, 0.5]) {
    const cv = document.createElement('canvas'); cv.width = cv.height = size;
    const g = cv.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, size, size);
    g.drawImage(img, sx, sy, side, side, 0, 0, size, size);
    data = cv.toDataURL('image/jpeg', q);
    if (data.length <= COVER_MAX - 10) break;
    size = Math.max(160, Math.round(size * 0.88));
  }
  if (!data.startsWith('data:image/') || data.length > COVER_MAX) throw new Error('grande');
  let color = '';
  try {
    const c2 = document.createElement('canvas'); c2.width = c2.height = 24;
    const g2 = c2.getContext('2d'); g2.drawImage(img, sx, sy, side, side, 0, 0, 24, 24);
    const px = g2.getImageData(0, 0, 24, 24).data;
    let R = 0, G = 0, B = 0, Wt = 0;
    for (let i = 0; i + 3 < px.length; i += 4) {
      const r = px[i], g = px[i + 1], b = px[i + 2];
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b), sat = mx ? (mx - mn) / mx : 0, lum = (r + g + b) / 3;
      const wt = 0.15 + sat * sat * 2.2 * (lum > 35 && lum < 215 ? 1 : 0.3);
      R += r * wt; G += g * wt; B += b * wt; Wt += wt;
    }
    if (Wt) {
      const r = R / Wt, g = G / Wt, b = B / Wt, mx = Math.max(r, g, b);
      if (mx >= 40) { const k = mx > 190 ? 190 / mx : 1; const hx = (v) => Math.round(v * k * 0.85).toString(16).padStart(2, '0'); color = '#' + hx(r) + hx(g) + hx(b); }
    }
  } catch { /* sin color */ }
  return color + '|' + data;
}
function refreshCovers() {
  buildIndex(); renderSidebar(); rerender(true);
  const id = currentId();
  if (id) refreshAfterEdit(id);
}
// Dónde se guarda cada tipo de imagen: canción, artista o álbum
const coverMap = (scope) => (scope === 'track' ? S.coverTrack : scope === 'artist' ? (S.coverArtist = S.coverArtist || {}) : S.coverAlbum);
async function changeCover(scope, key) {
  const f = await pickImage();
  if (!f) return false;
  try {
    const v = await coverFromFile(f);
    coverMap(scope)[key] = v;
    save('coverTrack', 'coverAlbum', 'coverArtist'); refreshCovers();
    toast(scope === 'track' ? 'Portada de la canción cambiada' : scope === 'artist' ? 'Foto del artista cambiada' : 'Portada del álbum cambiada');
    return true;
  } catch { toast('No se pudo usar esa imagen. Prueba con un JPG, PNG o WebP.'); return false; }
}
function clearCover(scope, key) {
  delete coverMap(scope)[key];
  save('coverTrack', 'coverAlbum', 'coverArtist'); refreshCovers();
  toast(scope === 'artist' ? 'Se restauró la foto original del artista' : 'Se restauró la portada original');
}
// ---------- Color del álbum (la luz del álbum y el color del reproductor) ----------
const COLOR_PRESETS = ['#1db954', '#e22134', '#ff6437', '#f5a623', '#f2d531', '#7ed321', '#0d9488', '#1e90ff', '#3b5bdb', '#7c3aed', '#c026d3', '#ec4899', '#8d6e63', '#64748b'];
function setAlbumColor(key, hex) {
  if (!HEX6.test(hex || '')) return;
  S.colorAlbum = S.colorAlbum || {};
  S.colorAlbum[key] = hex.toLowerCase();
  save('colorAlbum'); refreshCovers();
  toast('Color del álbum cambiado');
}
function clearAlbumColor(key) {
  if (S.colorAlbum) delete S.colorAlbum[key];
  save('colorAlbum'); refreshCovers();
  toast('Se restauró el color de la portada');
}
function changeAlbumColor(key) {
  const al = S.albums.get(key);
  const start = albumColorOf(key) || (al && HEX6.test(al.color || '') ? al.color : '') || '#1db954';
  let cur = start.toLowerCase();
  const prev = h('div', { class: 'ac-prev' }, h('div', { class: 'ac-prev-t' }, al ? al.name : 'Álbum'), h('div', { class: 'ac-prev-s' }, 'Así se verá la luz del álbum y el reproductor'));
  const paint = () => { prev.style.setProperty('--hc', vivid(cur) || cur); sw.forEach((b) => b.classList.toggle('on', b.dataset.c === cur)); };
  const pick = h('input', { type: 'color', class: 'ac-pick', value: cur, title: 'Elegir otro color' });
  const sw = COLOR_PRESETS.map((c) => h('button', { type: 'button', class: 'ac-sw', 'data-c': c, style: { background: c }, title: c, onClick: () => { cur = c; pick.value = c; paint(); } }));
  pick.addEventListener('input', () => { cur = pick.value.toLowerCase(); paint(); });
  const body = h('div', { class: 'ac' }, prev, h('div', { class: 'ac-grid' }, sw, pick),
    h('div', { class: 'ed-note', style: { margin: '10px 0 0' } }, 'Cambia el color de la luz del álbum y el del reproductor cuando suena una canción de este álbum. Se guarda en tu cuenta.'));
  const actions = [{ label: 'Cancelar' }];
  if (S.colorAlbum && S.colorAlbum[key]) actions.push({ label: 'Color de la portada', onClick: () => clearAlbumColor(key) });
  actions.push({ label: 'Guardar', primary: true, onClick: () => setAlbumColor(key, cur) });
  openModal({ title: 'Color del álbum', body, actions });
  paint();
}

// ============================================================
//  Me gusta, playlists, canvas
// ============================================================
S.likeSet = new Set();
const isLiked = (id) => S.likeSet.has(id);
function toggleLike(id) {
  if (S.likeSet.has(id)) { S.likeSet.delete(id); S.likes = S.likes.filter((x) => x !== id); toast('Quitada de Canciones que te gustan'); }
  else { S.likeSet.add(id); S.likes.unshift(id); toast('Guardada en Canciones que te gustan'); }
  save('likes'); refreshLikes();
  if (route.name === 'liked') rerender(true);
  renderSidebar();
}
function refreshLikes() {
  $$('[data-like]').forEach((b) => {
    const on = S.likeSet.has(b.dataset.like);
    b.classList.toggle('on', on);
    b.innerHTML = on ? ICON.heartOn : ICON.heart;
    b.title = on ? 'Quitar de Canciones que te gustan' : 'Guardar en Canciones que te gustan';
  });
}
const likeBtn = (id, cls) => h('button', {
  class: cls + (isLiked(id) ? ' on' : ''), 'data-like': id, html: isLiked(id) ? ICON.heartOn : ICON.heart,
  title: isLiked(id) ? 'Quitar de Canciones que te gustan' : 'Guardar en Canciones que te gustan',
  onClick: (e) => { e.stopPropagation(); toggleLike(id); }
});

const findPl = (id) => S.playlists.find((p) => p.id === id) || (window.Mixes ? window.Mixes.find(id) : null);   // «auto:…» = mixes de «Hecho para ti»
// Portada propia de una playlist: se guarda en p.cv como «#color|data:image/jpeg;base64,…» (igual que las de álbum y canción)
const plCv = (p) => parseCv(p && p.cv);
const plCoverSrc = (p, tr) => { const c = plCv(p); return c ? c.data : ((tr || playlistTracks(p)).find((t) => t.cover) || {}).cover; };
async function changePlaylistCover(pid) {
  const p = S.playlists.find((x) => x.id === pid);
  if (!p) return;
  const f = await pickImage();
  if (!f) return;
  try {
    p.cv = await coverFromFile(f);
    save('playlists'); renderSidebar(); rerender(true);
    toast('Portada de la playlist cambiada');
  } catch { toast('No se pudo usar esa imagen. Prueba con un JPG, PNG o WebP.'); }
}
function clearPlaylistCover(pid) {
  const p = S.playlists.find((x) => x.id === pid);
  if (!p) return;
  delete p.cv; save('playlists'); renderSidebar(); rerender(true);
  toast('Se restauró la portada original');
}
function newPlaylistWith(ids) {
  askName({
    title: 'Crear playlist', label: 'Nombre de la playlist', value: 'Mi playlist n.º ' + (S.playlists.length + 1), okLabel: 'Crear',
    onOk: (name) => {
      const p = { id: uid(), name, ids: [...ids], created: Date.now() };
      S.playlists.push(p); save('playlists'); renderSidebar();
      if (ids.length) toast(`Creada «${name}»`); else openPlaylist(p.id);
    }
  });
}
function addToPlaylist(pid, ids) {
  const p = findPl(pid); if (!p) return;
  let n = 0;
  for (const id of ids) if (!p.ids.includes(id)) { p.ids.push(id); n++; }
  save('playlists'); renderSidebar();
  toast(n ? `Agregada a «${p.name}»` : 'Ya estaba en la playlist');
  if (route.name === 'playlist' && route.arg === pid) rerender(true);
}
function removeFromPlaylist(pid, id) {
  const p = findPl(pid); if (!p) return;
  p.ids = p.ids.filter((x) => x !== id); save('playlists'); renderSidebar();
  if (route.name === 'playlist' && route.arg === pid) rerender(true);
}
function renamePlaylist(pid) {
  const p = findPl(pid); if (!p) return;
  askName({ title: 'Cambiar nombre', label: 'Nombre', value: p.name, onOk: (name) => { p.name = name; save('playlists'); renderSidebar(); rerender(true); } });
}
function deletePlaylist(pid) {
  const p = findPl(pid); if (!p) return;
  openModal({
    title: '¿Eliminar playlist?', body: `Se eliminará «${p.name}». Tus canciones no se borran del disco.`,
    actions: [{ label: 'Cancelar' }, { label: 'Eliminar', primary: true, onClick: () => {
      S.playlists = S.playlists.filter((x) => x.id !== pid); save('playlists'); renderSidebar();
      if (route.name === 'playlist' && route.arg === pid) navigate('home');
      toast('Playlist eliminada');
    } }]
  });
}

// ============================================================
//  Agregar canciones a una playlist buscándolas
// ============================================================
function openAddSongs(pid) {
  if (!findPl(pid)) return;
  const input = h('input', { class: 'field', type: 'text', placeholder: 'Busca por canción, artista o álbum…', spellcheck: 'false', autocomplete: 'off' });
  const info = h('div', { class: 'pick-info' });
  const list = h('div', { class: 'pick-list' });
  const MAX = 80;
  const render = () => {
    const pl = findPl(pid); if (!pl) return;
    const words = norm(input.value).split(/\s+/).filter(Boolean);
    let res; let label;
    if (words.length) {
      const all = S.tracks.filter((t) => words.every((w) => (t._s || '').includes(w)));
      res = all.slice(0, MAX);
      label = all.length > MAX ? `${all.length} resultados (mostrando los primeros ${MAX}; escribe más para afinar)` : plural(all.length, 'resultado', 'resultados');
    } else {
      res = S.recents.map(getTrack).filter(Boolean).slice(0, 30);
      if (!res.length) res = S.tracks.slice().sort((a, b) => (b.added || 0) - (a.added || 0)).slice(0, 30);
      label = 'Escribe arriba para buscar en toda tu biblioteca. Mientras tanto, estas son tus canciones recientes:';
    }
    info.textContent = label;
    list.innerHTML = '';
    if (!res.length) { list.append(h('div', { class: 'pick-empty' }, words.length ? 'No se encontró nada con esa búsqueda.' : 'Tu biblioteca está vacía.')); return; }
    for (const t of res) {
      const added = pl.ids.includes(t.id);
      const btn = h('button', { class: 'btn sm ' + (added ? 'ghost' : 'green') + ' pick-add', disabled: added }, added ? 'Agregada ✓' : 'Agregar');
      btn.addEventListener('click', () => {
        addToPlaylist(pid, [t.id]);
        btn.textContent = 'Agregada ✓'; btn.disabled = true; btn.classList.remove('green'); btn.classList.add('ghost');
      });
      list.append(h('div', { class: 'pick-row' },
        h('div', { class: 'pick-cv' }, coverEl(t.cover, '', t.album)),
        h('div', { class: 'pick-t' }, h('div', { class: 'n' }, t.title), h('div', { class: 's' }, `${t.artist} • ${isUnknownAlbum(t.album) ? 'Sencillo' : t.album}`)),
        btn));
    }
  };
  input.addEventListener('input', debounce(render, 60));
  input.addEventListener('keydown', (e) => { if (e.key === 'Escape') $('#modalRoot').innerHTML = ''; });
  openModal({ title: 'Agregar canciones a «' + findPl(pid).name + '»', body: h('div', null, input, info, list), actions: [{ label: 'Listo', primary: true }] });
  const m = $('#modalRoot .modal'); if (m) m.classList.add('wide');
  render();
  setTimeout(() => input.focus(), 30);
}

// ============================================================
//  Editar la información de una canción (título, álbum, año, pista y letra)
// ============================================================
function lrcFromSynced(lines) {
  return lines.map((ln) => {
    const cs = Math.round(Math.max(0, ln.t) * 100);
    const m = Math.floor(cs / 6000), sec = Math.floor((cs % 6000) / 100), c = cs % 100;
    return `[${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(c).padStart(2, '0')}]${ln.text || ''}`;
  }).join('\n');
}
function refreshAfterEdit(id) {
  setTimeout(() => {
    if (currentId() !== id) return;
    const cur = getTrack(id); if (!cur) return;
    renderPlayerLeft(cur);
    document.title = `${cur.title} • ${cur.artist}`;
    setMediaSession(cur);
    loadLyricsFor(cur);
    if (S.panel) renderPanel();
    if (fsOpen) renderFs();
  }, 60);
}
// ---------- Editar artistas (global, igual que el resto de metadatos) ----------
const escRe = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const swapName = (str, from, to) => { if (!str) return ''; const re = new RegExp(escRe(from), 'i'); return re.test(str) ? str.replace(re, to) : ''; };   // '' = nada que cambiar
async function renameArtistIn(tracks, from, to) {
  const items = [];
  for (const t of tracks) {
    const f = {};
    const a = swapName(t.artist, from, to); if (a && a !== t.artist) f.artist = a;
    const aa = swapName(t.albumArtist, from, to); if (aa && aa !== t.albumArtist) f.albumArtist = aa;
    if (Object.keys(f).length) items.push({ id: t.id, fields: f });
  }
  if (items.length) await api.editTracks(items);
  return items.length;
}
function openRenameArtist(ar) {
  askName({
    title: 'Editar artista', label: 'Nombre del artista', value: ar.name, max: 120, okLabel: 'Guardar',
    onOk: async (v) => {
      if (v === ar.name) return;
      const n = await renameArtistIn(ar.tracks, ar.name, v);
      toast(n ? `Artista cambiado en ${n} ${n === 1 ? 'canción' : 'canciones'}` : 'No hubo cambios');
    }
  });
}

function openEditTrack(t) {
  const init = { title: t.title || '', album: isUnknownAlbum(t.album) ? '' : (t.album || ''), year: t.year ? String(t.year) : '', track: t.track ? String(t.track) : '', artist: (t.artist && t.artist !== 'Artista desconocido') ? t.artist : '', albumArtist: t.albumArtist || '' };
  const field = (label, el, cls) => h('label', { class: 'ed-f ' + (cls || '') }, h('span', { class: 'ed-l' }, label), el);
  const digits = (el) => el.addEventListener('input', () => { el.value = el.value.replace(/\D/g, ''); });
  const fTitle = h('input', { class: 'field', type: 'text', value: init.title, maxlength: '300', spellcheck: 'false' });
  const fAlbum = h('input', { class: 'field', type: 'text', value: init.album, maxlength: '300', spellcheck: 'false', placeholder: 'Álbum desconocido' });
  const fYear = h('input', { class: 'field', type: 'text', value: init.year, maxlength: '4', inputmode: 'numeric', placeholder: 'Ej. 2019' });
  const fTrack = h('input', { class: 'field', type: 'text', value: init.track, maxlength: '3', inputmode: 'numeric', placeholder: 'Ej. 1' });
  digits(fYear); digits(fTrack);
  const fArtist = h('input', { class: 'field', type: 'text', value: init.artist, maxlength: '300', spellcheck: 'false', placeholder: 'Artista desconocido' });
  const fAA = h('input', { class: 'field', type: 'text', value: init.albumArtist, maxlength: '300', spellcheck: 'false', placeholder: 'Igual que el artista' });
  const ckAll = h('input', { type: 'checkbox', style: { marginRight: '8px' } });
  const fLrc = h('textarea', { class: 'field ed-lrc', rows: '9', spellcheck: 'false' });
  const lrcHint = 'Pega aquí la letra. Con tiempos se mueve sola, por ejemplo: [00:12.30] Primera línea';
  let lrcTouched = false, lrcInit = '';
  fLrc.disabled = true; fLrc.placeholder = 'Cargando letra…';
  api.lyricsRaw({ id: t.id, ref: t.remote ? (t.lrc ? 'b2:' + t.lrc : '') : t.path })
    .then((txt) => { lrcInit = txt || ''; fLrc.value = lrcInit; })
    .catch(() => {})
    .finally(() => { fLrc.disabled = false; fLrc.placeholder = lrcHint; });
  fLrc.addEventListener('input', () => { lrcTouched = true; });

  const bImport = h('button', { class: 'btn ghost sm', type: 'button' }, 'Importar archivo .lrc…');
  bImport.addEventListener('click', async () => {
    const txt = await api.pickLrc();
    if (txt == null) return;
    fLrc.value = txt; lrcTouched = true;
  });
  const bFind = h('button', { class: 'btn ghost sm', type: 'button' }, 'Buscar en LRCLIB');
  bFind.addEventListener('click', async () => {
    bFind.disabled = true; const old = bFind.textContent; bFind.textContent = 'Buscando…';
    try {
      const r = await api.getLyrics({ title: fTitle.value.trim() || t.title, artist: fArtist.value.trim() || t.artist, album: fAlbum.value.trim() || t.album, duration: t.duration || 0, online: true });
      if (r && r.synced && r.synced.length) { fLrc.value = lrcFromSynced(r.synced); lrcTouched = true; toast('Letra con tiempos encontrada en LRCLIB'); }
      else if (r && r.plain) { fLrc.value = r.plain; lrcTouched = true; toast('Letra sin tiempos encontrada en LRCLIB'); }
      else if (r && r.instrumental) toast('LRCLIB dice que esta canción es instrumental');
      else toast('No se encontró la letra en LRCLIB');
    } catch { toast('No se pudo buscar en LRCLIB (revisa tu internet)'); }
    bFind.disabled = false; bFind.textContent = old;
  });

  const bDz = h('button', { class: 'btn ghost sm', type: 'button' }, 'Rellenar datos con Deezer');
  bDz.addEventListener('click', async () => {
    if (!api.deezerFill) { toast('Esta función no está disponible'); return; }
    bDz.disabled = true; const old = bDz.textContent; bDz.textContent = 'Buscando…';
    try {
      const r = await api.deezerFill({ title: fTitle.value.trim() || t.title, artist: fArtist.value.trim() || t.artist, album: fAlbum.value.trim() || t.album, duration: t.duration || 0 });
      if (!r) toast('Deezer no encontró esta canción. Prueba corrigiendo el título o el artista.');
      else if (r.error) toast('No se pudo buscar en Deezer (revisa tu internet)');
      else {
        let n = 0;
        const put = (f, v) => { if (v && !String(f.value).trim()) { f.value = String(v); n++; } };
        put(fArtist, r.artist); put(fAA, r.albumArtist); put(fAlbum, r.album); put(fYear, r.year); put(fTrack, r.track);
        toast(n ? `Se rellenaron ${n} ${n === 1 ? 'dato' : 'datos'} con Deezer. Revisa y pulsa Guardar.` : 'No faltaba ningún dato: los campos ya estaban completos');
      }
    } catch { toast('No se pudo buscar en Deezer'); }
    bDz.disabled = false; bDz.textContent = old;
  });

  const cvBox = h('div', { class: 'ed-cover' });
  const paintCv = () => {
    cvBox.innerHTML = '';
    const act = h('div', { class: 'ed-cvb' },
      h('div', { class: 'ed-l', style: { marginBottom: '2px' } }, 'Portada'),
      h('button', { class: 'btn ghost sm', type: 'button', onClick: async () => { if (await changeCover('track', t.id)) paintCv(); } }, 'Cambiar portada de esta canción'),
      h('button', { class: 'btn ghost sm', type: 'button', onClick: async () => { if (await changeCover('album', t.albumKey)) paintCv(); } }, 'Cambiar portada de todo el álbum'),
      h('button', { class: 'btn ghost sm', type: 'button', onClick: () => changeAlbumColor(t.albumKey) }, 'Cambiar color del álbum'),
      (S.coverTrack[t.id] || S.coverAlbum[t.albumKey]) ? h('button', { class: 'btn ghost sm', type: 'button', onClick: () => { clearCover('track', t.id); clearCover('album', t.albumKey); paintCv(); } }, 'Quitar portadas personalizadas') : null,
      h('div', { class: 'ed-note', style: { margin: '2px 0 0' } }, 'Se aplica al momento y se guarda en tu cuenta (se ve en todos tus aparatos, no en los de tus amigos).'));
    const big = coverEl(t.cover, 'ed-cv', t.album); big.style.width = big.style.height = '96px';
    cvBox.append(big, act);
  };
  paintCv();
  const body = h('div', { class: 'ed' },
    cvBox,
    field('Título', fTitle),
    field('Artista', fArtist),
    h('label', { class: 'ed-note', style: { display: 'flex', alignItems: 'center', margin: '-2px 0 10px', cursor: 'pointer' } }, ckAll, 'Cambiar este nombre también en todas las canciones de este artista'),
    field('Artista del álbum', fAA),
    field('Nombre del álbum', fAlbum),
    h('div', { class: 'ed-row' }, field('Año', fYear), field('N.º de pista', fTrack)),
    h('div', { class: 'ed-btns' }, bDz),
    h('div', { class: 'ed-l', style: { marginTop: '14px' } }, 'Letra (LRC)'),
    fLrc,
    h('div', { class: 'ed-btns' }, bImport, bFind),
    h('div', { class: 'ed-note' }, (t.remote ? 'Los cambios son globales: se guardan en el servidor y se ven en tu PC, tu celular y con tus amigos. ' : 'Esta canción solo está en este aparato, así que el cambio se guarda aquí. ') + 'No se modifican los archivos de música. Si dejas un campo vacío, se usa el dato original de la canción.'));

  const actions = [{ label: 'Cancelar' }];
  if (t.edited) actions.push({ label: 'Restaurar original', onClick: async () => { await api.resetTrackEdit(t.id); toast('Se restauró la información original'); refreshAfterEdit(t.id); } });
  actions.push({
    label: 'Guardar', primary: true, keep: true,
    onClick: async (close) => {
      const title = fTitle.value.trim();
      if (!title) { fTitle.focus(); toast('El título no puede quedar vacío'); return false; }
      const patch = {};
      if (title !== init.title) patch.title = title;
      if (fAlbum.value.trim() !== init.album) patch.album = fAlbum.value.trim();
      if (fYear.value !== init.year) patch.year = fYear.value;
      if (fTrack.value !== init.track) patch.track = fTrack.value;
      if (fArtist.value.trim() !== init.artist) patch.artist = fArtist.value.trim();
      if (fAA.value.trim() !== init.albumArtist) patch.albumArtist = fAA.value.trim();
      if (lrcTouched && fLrc.value.trim() !== lrcInit.trim()) patch.lrc = fLrc.value;
      if (!Object.keys(patch).length) { close(); toast('No hiciste cambios'); return; }
      await api.editTrack(t.id, patch);
      let more = 0;
      if (ckAll.checked && patch.artist && init.artist) {
        const from = primaryArtist(init.artist), to = primaryArtist(patch.artist);
        if (from !== to) more = await renameArtistIn(S.tracks.filter((x) => x.id !== t.id && x.artistKey === t.artistKey), from, to);
      }
      close(); toast(more ? `Información guardada (artista cambiado también en ${more} ${more === 1 ? 'canción más' : 'canciones más'})` : 'Información guardada'); refreshAfterEdit(t.id);
    }
  });
  openModal({ title: 'Editar información', body, actions });
  const m = $('#modalRoot .modal'); if (m) m.classList.add('wide');
  setTimeout(() => { fTitle.focus(); fTitle.select(); }, 30);
}

const playlistTracks = (p) => p.ids.map(getTrack).filter(Boolean);
const likedTracks = () => S.likes.map(getTrack).filter(Boolean);

async function assignCanvas(scope, t) {
  // FASE 9: el video se copia al teléfono y SOLO se guarda aquí (lcvTrack / lcvAlbum no se sincronizan con la cuenta)
  const f = await api.pickCanvas();
  if (!f) return;
  if (scope === 'track') S.lcvTrack[t.id] = f; else S.lcvAlbum[t.albumKey] = f;
  save('lcvTrack', 'lcvAlbum');
  toast(scope === 'track' ? 'Canvas del teléfono asignado a la canción (solo en este aparato)' : 'Canvas del teléfono asignado al álbum (solo en este aparato)');
  refreshCanvas(true); refreshRows(); gcLocalCanvas();
}
// Borra del teléfono los videos de canvas que ya no usa ninguna canción ni álbum
function gcLocalCanvas() {
  if (!api.localCanvasGc) return;
  const used = [...Object.values(S.lcvTrack || {}), ...Object.values(S.lcvAlbum || {})].filter((v) => typeof v === 'string' && v.startsWith('lfloc:canvas/'));
  try { api.localCanvasGc(used); } catch { /* sin puente */ }
}
// Escribe la ruta (o pega el enlace) de un video que ya está en tu bucket de Tigris y lo asigna como canvas
function assignCanvasLink(scope, t) {
  askName({
    title: scope === 'track' ? 'Canvas de esta canción' : 'Canvas de todo el álbum',
    label: 'Ruta del video en Tigris (ej. canvas/mi-cancion.mp4) o su enlace', okLabel: 'Asignar', max: 600,
    onOk: async (text) => {
      const p = await api.parseB2Path(text);
      if (!p) { toast('Escribe la ruta del archivo de video, por ejemplo canvas/mi-cancion.mp4'); return; }
      const ref = 'b2:' + p;
      if (scope === 'track') S.canvasTrack[t.id] = ref; else S.canvasAlbum[t.albumKey] = ref;
      save('canvasTrack', 'canvasAlbum');
      toast(scope === 'track' ? 'Canvas asignado a la canción' : 'Canvas asignado al álbum');
      refreshCanvas(true); refreshRows();
    }
  });
}
function clearCanvas(t) {
  delete S.canvasTrack[t.id]; delete S.canvasAlbum[t.albumKey]; delete S.lcvTrack[t.id]; delete S.lcvAlbum[t.albumKey];
  save('canvasTrack', 'canvasAlbum', 'lcvTrack', 'lcvAlbum'); toast('Canvas quitado'); refreshCanvas(true); refreshRows(); gcLocalCanvas();
}
function canvasOf(t) {
  if (!t || !S.canvasEnabled) return '';
  return S.lcvTrack[t.id] || S.canvasTrack[t.id] || t.canvas || S.lcvAlbum[t.albumKey] || S.canvasAlbum[t.albumKey] || t.canvasAlbum || '';
}
const hasManualCanvas = (t) => !!(S.lcvTrack[t.id] || S.canvasTrack[t.id] || S.lcvAlbum[t.albumKey] || S.canvasAlbum[t.albumKey]);

// ---------- FASE 9: enviar el enlace de una canción de Tigris por WhatsApp ----------
// Se manda un ENLACE A UNA PÁGINA (worker-share.js) que muestra la portada en la vista previa de WhatsApp y abre la app.
// El enlace NO lleva el audio ni la ruta del archivo: solo el identificador de la canción y su título/artista/álbum.
// Solo canciones de Tigris: las del teléfono no tienen enlace.
function shareUrl(t) {
  const root = String(B2.share || '').replace(/\/+$/, '');
  if (!t || !t.remote || !root) return '';
  const q = new URLSearchParams({ t: String(t.title || '').slice(0, 150), a: String(t.artist || '').slice(0, 150), b: isUnknownAlbum(t.album) ? '' : String(t.album || '').slice(0, 150) });
  return `${root}/s/${encodeURIComponent(t.id)}?${q}`;
}
// Quien abre el enlace con LocalFy: la app recibe localfy://song/<id> y reproduce esa canción si está en su biblioteca
S.pendingSong = '';
function resolveSharedSong(final) {
  const id = S.pendingSong;
  if (!id) return;
  const t = S.T && S.T.get(id);
  if (t) { S.pendingSong = ''; playTracks([t], 0); return; }
  if (final) { S.pendingSong = ''; toast('Esa canción no está en tu biblioteca de LocalFy.'); }
}
window.addEventListener('lf-open-song', (e) => { S.pendingSong = String((e && e.detail) || ''); resolveSharedSong(!!S.libReady); });
if (window.__lfSong) { S.pendingSong = String(window.__lfSong); window.__lfSong = ''; }
async function shareWhatsApp(t) {
  if (!t || !t.remote) { toast('Solo se pueden enviar por WhatsApp canciones de Tigris.'); return; }
  const url = shareUrl(t);
  if (!url) { toast('Falta el servidor de enlaces: pon «shareBase» en config/b2-config.json (ver NOTAS_COMPARTIR.txt).'); return; }
  const text = `${t.title} — ${t.artist}\n${url}`;
  try { const r = api.shareWhatsApp ? await api.shareWhatsApp(text) : null; if (r && r.ok) return; } catch { /* se prueba con el enlace de WhatsApp */ }
  api.openUrl('https://wa.me/?text=' + encodeURIComponent(text));
}
const whatsappItem = (t) => (t.remote
  ? { label: 'Enviar por WhatsApp (enlace)', icon: 'send', onClick: () => shareWhatsApp(t) }
  : { label: 'Enviar por WhatsApp (solo canciones de Tigris)', icon: 'send', disabled: true });

// ---------- FASE 9: canciones del teléfono (se quedan en el aparato) ----------
async function addLocalSongs() {
  if (!api.localAddSongs) { toast('Esta función es solo de la app de Android.'); return; }
  let r = null;
  try { r = await api.localAddSongs(); } catch { r = null; }
  if (!r || !(r.added || r.skipped || r.failed)) return;     // no eligió nada
  const parts = [];
  if (r.added) parts.push(r.added === 1 ? '1 canción añadida' : `${r.added} canciones añadidas`);
  if (r.skipped) parts.push(r.skipped === 1 ? '1 ya estaba' : `${r.skipped} ya estaban`);
  if (r.failed) parts.push(r.failed === 1 ? '1 no se pudo leer' : `${r.failed} no se pudieron leer`);
  toast(parts.join(' • ') + (r.added ? ' (solo en este teléfono)' : ''));
}
function removeLocalSong(t) {
  openModal({
    title: 'Quitar de este teléfono',
    body: h('div', null, `«${t.title}» se quitará de LocalFy y se borrará la copia que guardó la app. Tu archivo original no se toca.`),
    actions: [{ label: 'Cancelar' }, { label: 'Quitar', primary: true, onClick: async () => {
      delete S.lcvTrack[t.id]; save('lcvTrack');
      try { await api.localRemoveSong(t.id); } catch { /* ya no estaba */ }
      gcLocalCanvas(); toast('Canción quitada');
    } }]
  });
}

// ============================================================
//  Piezas de interfaz reutilizables
// ============================================================
function coverEl(src, cls = '', seed = '', round = false) {
  const d = h('div', { class: 'cover ' + cls + (round ? ' round' : '') });
  const ph = () => {
    const hue = hueOf(seed || 'x');
    return h('div', { class: 'ph', html: ICON.songs, style: { background: `linear-gradient(135deg,hsl(${hue} 42% 34%),hsl(${(hue + 45) % 360} 48% 18%))` } });
  };
  if (src) {
    const img = h('img', { src: fileUrl(src), loading: 'lazy', decoding: 'async', draggable: 'false' });
    img.onerror = () => { img.remove(); d.append(ph()); };
    d.append(img);
  } else d.append(ph());
  return d;
}

function tile({ title, sub, cover, seed, round, onOpen, onPlay, onMenu, noPlay, cls, note }) {
  const play = noPlay ? null : h('button', { class: 'mini-play', html: ICON.play, title: 'Reproducir', onClick: (e) => { e.stopPropagation(); onPlay && onPlay(); } });
  return h('div', { class: 'tile' + (cls ? ' ' + cls : ''), onClick: onOpen, onContextmenu: (e) => { e.preventDefault(); onMenu && onMenu(e); } },
    h('div', { class: 'coverwrap' }, coverEl(cover, '', seed, round), play),
    h('div', { class: 'tt', title }, title), h('div', { class: 'ts' }, sub), note ? h('div', { class: 'tnote' }, note) : null);
}
const albumSub = (al) => [al.year || '', al.artist].filter(Boolean).join(' • ');
function albumTile(al) {
  return tile({ title: al.name, sub: albumSub(al), cover: al.cover, seed: al.name, onOpen: () => openAlbum(al.key),
    onPlay: () => playTracks(al.tracks, 0), onMenu: (e) => collectionMenu(e, al.tracks, { album: al }) });
}
function artistTile(ar) {
  return tile({ title: ar.name, sub: 'Artista', cover: ar.cover, seed: ar.name, round: true, onOpen: () => openArtist(ar.key),
    onPlay: () => playTracks(ar.tracks, 0), onMenu: (e) => collectionMenu(e, ar.tracks, { artist: ar }) });
}
function playlistTile(p) {
  const tr = playlistTracks(p);
  return tile({ title: p.name, sub: 'Playlist • ' + plural(tr.length, 'canción', 'canciones'), cover: plCoverSrc(p, tr), seed: p.name,
    onOpen: () => openPlaylist(p.id), onPlay: () => tr.length && playTracks(tr, 0), onMenu: (e) => collectionMenu(e, tr, { playlist: p }) });
}

function collectionMenu(e, tracks, { album, playlist, liked, artist, auto } = {}) {
  const ids = tracks.map((t) => t.id);
  const items = [
    { label: 'Reproducir', icon: 'play', disabled: !tracks.length, onClick: () => playTracks(tracks, 0) },
    { label: 'Reproducir en aleatorio', icon: 'shuffle', disabled: !tracks.length, onClick: () => playTracks(tracks, null, { shuffle: true }) },
    { label: 'Agregar a la cola', icon: 'qadd', disabled: !tracks.length, onClick: () => { addToQueue(ids); toast('Agregadas a la cola'); } },
    { label: 'Agregar a la playlist', icon: 'plus', disabled: !tracks.length, sub: [
      { label: 'Nueva playlist', icon: 'plus', onClick: () => newPlaylistWith(ids) }, { sep: true },
      ...S.playlists.filter((p) => !playlist || p.id !== playlist.id).map((p) => ({ label: p.name, onClick: () => addToPlaylist(p.id, ids) }))] }
  ];
  { const d = dlMenuItem(tracks); if (d) items.push({ sep: true }, d); }
  if (auto) items.push({ sep: true }, { label: 'Guardar como playlist', icon: 'plus', onClick: () => window.Mixes.saveAsPlaylist(auto) });
  if (artist) items.push({ sep: true }, { label: 'Iniciar radio del artista', icon: 'shuffle', onClick: () => window.Mixes.radioOfArtist(artist) });
  if (album) items.push({ sep: true }, { label: 'Iniciar radio del álbum', icon: 'shuffle', onClick: () => window.Mixes.radioOfAlbum(album) });
  if (artist) {
    items.push({ sep: true }, { label: 'Editar nombre del artista…', icon: 'edit', onClick: () => openRenameArtist(artist) }, { label: 'Cambiar foto del artista…', icon: 'edit', onClick: () => changeCover('artist', artist.key) });
    if (S.coverArtist && S.coverArtist[artist.key]) items.push({ label: 'Quitar foto personalizada del artista', icon: 'close', onClick: () => clearCover('artist', artist.key) });
  }
  if (album) {
    items.push({ sep: true }, { label: 'Cambiar portada del álbum…', icon: 'edit', onClick: () => changeCover('album', album.key) });
    if (S.coverAlbum[album.key]) items.push({ label: 'Quitar portada personalizada del álbum', icon: 'close', onClick: () => clearCover('album', album.key) });
    items.push({ label: 'Cambiar color del álbum…', icon: 'edit', onClick: () => changeAlbumColor(album.key) });
    if (albumColorOf(album.key)) items.push({ label: 'Quitar color personalizado del álbum', icon: 'close', onClick: () => clearAlbumColor(album.key) });
    items.push({ sep: true }, { label: 'Escribir ruta de canvas (Tigris) para el álbum…', icon: 'video', onClick: () => assignCanvasLink('album', album.tracks[0]) }, { label: 'Canvas del teléfono para todo el álbum (solo local)…', icon: 'video', onClick: () => assignCanvas('album', album.tracks[0]) });
    if (S.canvasAlbum[album.key] || S.lcvAlbum[album.key]) items.push({ label: 'Quitar canvas del álbum', icon: 'close', onClick: () => clearCanvas(album.tracks[0]) });
  }
  if (playlist) items.push({ sep: true }, { label: 'Agregar canciones…', icon: 'plus', onClick: () => openAddSongs(playlist.id) }, { label: 'Cambiar nombre', icon: 'edit', onClick: () => renamePlaylist(playlist.id) }, { label: 'Cambiar portada…', icon: 'edit', onClick: () => changePlaylistCover(playlist.id) }, ...(playlist.cv ? [{ label: 'Quitar portada personalizada', icon: 'close', onClick: () => clearPlaylistCover(playlist.id) }] : []), { label: 'Eliminar playlist', icon: 'trash', onClick: () => deletePlaylist(playlist.id) });
  showMenu(e.clientX, e.clientY, items);
}

function trackMenu(x, y, t, opts = {}) {
  const ctx = opts.ctx;
  const items = [
    { label: 'Reproducir', icon: 'play', onClick: () => (ctx ? playTracks(ctx, Math.max(0, ctx.indexOf(t))) : playTracks([t], 0)) },
    { label: 'Agregar a la cola', icon: 'qadd', onClick: () => { addToQueue([t.id]); toast('Agregada a la cola'); } },
    { label: 'Iniciar radio de esta canción', icon: 'shuffle', onClick: () => window.Mixes.radioOfTrack(t) },
    { label: isLiked(t.id) ? 'Quitar de Canciones que te gustan' : 'Guardar en Canciones que te gustan', icon: isLiked(t.id) ? 'heartOn' : 'heart', onClick: () => toggleLike(t.id) },
    window.Social ? window.Social.menuItem(t) : null,
    whatsappItem(t),
    dlMenuItem([t]),
    { sep: true },
    { label: 'Agregar a la playlist', icon: 'plus', sub: [
      { label: 'Nueva playlist', icon: 'plus', onClick: () => newPlaylistWith([t.id]) }, { sep: true },
      ...S.playlists.map((p) => ({ label: p.name, onClick: () => addToPlaylist(p.id, [t.id]) }))] },
    opts.playlistId ? { label: 'Quitar de esta playlist', icon: 'trash', onClick: () => removeFromPlaylist(opts.playlistId, t.id) } : null,
    { sep: true },
    { label: 'Ir al álbum', icon: 'albums', onClick: () => openAlbum(t.albumKey) },
    { label: 'Ir al artista', icon: 'artist', onClick: () => openArtist(t.artistKey) },
    { sep: true },
    { label: 'Editar información…', icon: 'edit', onClick: () => openEditTrack(t) },
    { label: 'Cambiar portada de la canción…', icon: 'edit', onClick: () => changeCover('track', t.id) },
    { label: 'Cambiar portada del álbum…', icon: 'edit', onClick: () => changeCover('album', t.albumKey) },
    S.coverTrack[t.id] ? { label: 'Quitar portada personalizada de la canción', icon: 'close', onClick: () => clearCover('track', t.id) } : null,
    S.coverAlbum[t.albumKey] ? { label: 'Quitar portada personalizada del álbum', icon: 'close', onClick: () => clearCover('album', t.albumKey) } : null,
    { label: 'Cambiar color del álbum…', icon: 'edit', onClick: () => changeAlbumColor(t.albumKey) },
    albumColorOf(t.albumKey) ? { label: 'Quitar color personalizado del álbum', icon: 'close', onClick: () => clearAlbumColor(t.albumKey) } : null,
    { sep: true },
    { label: 'Escribir ruta de canvas (Tigris) para esta canción…', icon: 'video', onClick: () => assignCanvasLink('track', t) },
    { label: 'Escribir ruta de canvas (Tigris) para todo el álbum…', icon: 'video', onClick: () => assignCanvasLink('album', t) },
    { label: 'Canvas del teléfono para esta canción (solo local)…', icon: 'video', onClick: () => assignCanvas('track', t) },
    { label: 'Canvas del teléfono para todo el álbum (solo local)…', icon: 'video', onClick: () => assignCanvas('album', t) },
    hasManualCanvas(t) ? { label: 'Quitar canvas asignado', icon: 'close', onClick: () => clearCanvas(t) } : null,
    t.local ? { sep: true } : null,
    t.local ? { label: 'Quitar de este teléfono', icon: 'trash', onClick: () => removeLocalSong(t) } : null,
    t.remote || t.local ? null : { sep: true },
    t.remote || t.local ? null : { label: 'Mostrar en el explorador', icon: 'folder', onClick: () => api.showInFolder(t.path) }
  ].filter(Boolean);
  showMenu(x, y, items);
}

// ---------- Tabla de canciones ----------
const dateFmt = new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short', year: 'numeric' });
const linkTo = (text, fn) => h('a', { onClick: (e) => { e.stopPropagation(); fn(); } }, text);

function trackRow(t, i, list, opts, grid) {
  const pl = opts.ctx || list, pi = (opts.ctxOffset || 0) + i;
  const play = () => { if (currentId() === t.id) togglePlay(); else playTracks(pl, pi); };
  const cv = canvasOf(t);
  const row = h('div', { class: 'row' + (opts.compact ? ' compact' : ''), 'data-id': t.id, style: { gridTemplateColumns: grid },
    // Celular: un solo toque reproduce (antes hacía falta doble toque). Los botones internos (corazón, ⋯, enlaces) no cuentan.
    onClick: (e) => { if (e.target.closest('button,a')) return; play(); },
    onContextmenu: (e) => { e.preventDefault(); trackMenu(e.clientX, e.clientY, t, { ctx: pl, playlistId: opts.playlistId }); } },
    h('div', { class: 'idx' }, h('span', { class: 'n' }, opts.number ? opts.number(t, i) : i + 1),
      h('span', { class: 'pp', onClick: (e) => { e.stopPropagation(); play(); } }, h('span', { class: 'ip', html: ICON.play }), h('span', { class: 'ipa', html: ICON.pause })),
      h('span', { class: 'eq' }, h('i'), h('i'), h('i'), h('i'))),
    h('div', { class: 'tcell' }, opts.cover ? coverEl(t.cover, '', t.album) : null,
      h('div', { class: 'tinfo' },
        h('div', { class: 'ttl', title: t.title }, h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis' } }, t.title), cv ? h('span', { class: 'cv', title: 'Tiene canvas', html: ICON.video }) : null),
        h('div', { class: 'art' }, linkTo(t.artist, () => openArtist(t.artistKey))))),
    opts.album ? h('div', { class: 'alb' }, linkTo(t.album, () => openAlbum(t.albumKey))) : null,
    opts.added ? h('div', { class: 'dt' }, t.added ? dateFmt.format(new Date(t.added)) : '') : null,
    h('div', { class: 'last' }, likeBtn(t.id, 'like'), h('span', { class: 'dur' }, fmtTime(t.duration)),
      h('button', { class: 'more', html: ICON.dots, title: 'Más opciones', onClick: (e) => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); trackMenu(r.left - 200, r.bottom, t, { ctx: pl, playlistId: opts.playlistId }); } })));
  if (currentId() === t.id) row.classList.add('playing');
  return row;
}

function trackTable(list, opts = {}) {
  const cols = ['40px', 'minmax(180px,6fr)'];
  if (opts.album) cols.push('minmax(120px,4fr)');
  if (opts.added) cols.push('minmax(110px,3fr)');
  cols.push('130px');
  const grid = cols.join(' ');
  const sort = opts.sort;
  const th = (label, key, cls = '') => h('div', { class: 'h ' + cls + (sort && key ? ' sortable' : '') + (sort && sort.key === key ? ' on' : ''),
    onClick: sort && key ? () => sort.onSort(key) : null }, label + (sort && sort.key === key ? (sort.dir > 0 ? ' ▲' : ' ▼') : ''));
  const head = h('div', { class: 'thead', style: { gridTemplateColumns: grid } },
    th('#', opts.numKey || '', 'r'), th('Título', 'title'), opts.album ? th('Álbum', 'album') : null, opts.added ? th('Agregada', 'added') : null, th('Duración', 'duration', 'r'));
  head.firstChild.style.justifySelf = 'center';
  const body = h('div', { class: 'tbody' });
  const wrap = h('div', { class: 'ttable' }, head, body);
  let n = 0;
  const more = (count) => {
    const frag = document.createDocumentFragment();
    for (let k = 0; k < count && n < list.length; k++, n++) frag.append(trackRow(list[n], n, list, opts, grid));
    body.append(frag);
  };
  more(30);
  if (n < list.length) {
    const sentinel = h('div', { style: { height: '2px' } });
    wrap.append(sentinel);
    const io = new IntersectionObserver((es) => {
      if (!sentinel.isConnected) { io.disconnect(); return; }
      if (es.some((x) => x.isIntersecting)) { more(40); if (n >= list.length) { io.disconnect(); sentinel.remove(); } }
    }, { root: $('#main'), rootMargin: '900px' });
    io.observe(sentinel);
  }
  return wrap;
}

function markPlayingRows() {
  const id = currentId();
  $$('.row.playing').forEach((r) => r.classList.remove('playing'));
  if (id) $$(`.row[data-id="${id}"]`).forEach((r) => r.classList.add('playing'));
  $$('.lib-item .t.playing').forEach((r) => r.classList.remove('playing'));
}
function refreshRows() { if (route.name === 'songs' || route.name === 'album' || route.name === 'artist' || route.name === 'playlist' || route.name === 'liked' || route.name === 'search') rerender(true); }

// ============================================================
//  Navegación y vistas
// ============================================================
let route = { name: 'home', arg: null };
const hist = [{ name: 'home', arg: null }];
let hi = 0;

function navigate(name, arg = null, push = true) {
  if (push) { hist.splice(hi + 1); hist.push({ name, arg }); hi = hist.length - 1; }
  route = { name, arg };
  rerender(false); updateNav();
}
function go(dir) {
  const ni = hi + dir;
  if (ni < 0 || ni >= hist.length) return;
  hi = ni; route = { ...hist[hi] };
  if (route.name !== 'search') $('#search').value = '';
  else $('#search').value = route.arg || '';
  rerender(false); updateNav();
}
const openAlbum = (k) => navigate('album', k);
const openArtist = (k) => navigate('artist', k);
const openPlaylist = (id) => navigate('playlist', id);

// ---- Repintado automático (biblioteca, Deezer, nube…): solo si cambió algo que se ve, y sin molestar ----
let lastSig = '', lastTouch = 0, softTimer = 0, lastSoftAt = 0;
['touchstart', 'touchmove', 'pointerdown', 'wheel', 'keydown'].forEach((ev) => addEventListener(ev, () => { lastTouch = Date.now(); }, { passive: true, capture: true }));
// Huella de lo que muestran las pantallas (canciones, álbumes, años, portadas, me gusta, playlists). El género no se ve en las listas, no cuenta.
function dataSig() {
  let x = 5381;
  const add = (s) => { for (let i = 0; i < s.length; i++) x = ((x << 5) + x + s.charCodeAt(i)) | 0; };
  for (const t of S.tracks) { add(t.id); add(t.title || ''); add(t.artist || ''); add(t.album || ''); add(String(t.year || 0)); add(t.cover ? 'c' + t.cover.length : '-'); add(t.albumArtist || ''); add(String(t.track || 0)); add(t.apic ? 'p' + t.apic.length : '-'); }
  try { if (route.name === 'liked') add(JSON.stringify(S.likes || [])); add(JSON.stringify(S.playlists || [])); } catch (_) {}   // los corazones se actualizan en su sitio; la lista de «Me gusta» solo cuenta si estás viéndola
  return S.tracks.length + ':' + x;
}
function softRerender() {
  if (dataSig() === lastSig) return;                 // nada de lo que se ve cambió: la pantalla no se toca
  clearTimeout(softTimer);
  const attempt = () => {
    if (document.hidden) return;                     // se hará al volver a la app
    const a = document.activeElement;
    const typing = a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA');
    // Si estás tocando, deslizando o escribiendo, o acaba de haber otro repintado, se espera
    if (typing || Date.now() - lastTouch < 2500 || Date.now() - lastSoftAt < 6000) { softTimer = setTimeout(attempt, 1500); return; }
    if (dataSig() === lastSig) return;
    lastSoftAt = Date.now();
    const main = $('#main'); main.classList.add('quiet');   // sin fundidos ni animaciones de entrada en este repintado
    rerender(true);
    setTimeout(() => main.classList.remove('quiet'), 900);
  };
  softTimer = setTimeout(attempt, 700);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) softRerender(); });

function rerender(keepScroll) {
  // Si es un repintado automático (biblioteca, Deezer, nube…) y estás en «Amigos», NO se redibuja:
  // así no se borra lo que escribes en entrar / crear cuenta / chat. «Amigos» se actualiza solo con sus propios eventos.
  if (keepScroll === true && route.name === 'social' && $('#main').firstElementChild) { updateNav(); renderSidebar(); return; }
  const main = $('#main');
  const st = keepScroll ? main.scrollTop : 0;
  const view = VIEWS[route.name] || VIEWS.home;
  let node;
  try { node = view(); } catch (e) { console.error(e); node = h('div', { class: 'empty-note' }, 'No se pudo mostrar esta vista.'); }
  main.innerHTML = '';
  main.append(node);
  main.scrollTop = st;
  // Las listas largas se pintan por tandas: si todavía no son lo bastante altas, se vuelve a poner el scroll en su sitio (antes saltaba hacia arriba)
  if (keepScroll && st > 0 && main.scrollTop < st - 2) {
    const t0 = lastTouch; let n = 0;
    const fix = () => { if (lastTouch !== t0 || ++n > 45 || !main.isConnected) return; main.scrollTop = st; if (main.scrollTop < st - 2) requestAnimationFrame(fix); };
    requestAnimationFrame(fix);
  }
  lastSig = dataSig();
  updateNav();
  renderSidebar();
}

function updateNav() {
  $('#btnBack').disabled = hi <= 0;
  $('#btnFwd').disabled = hi >= hist.length - 1;
  $$('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.route === route.name));
  $('#btnHome').style.color = route.name === 'home' ? '#fff' : '';
}

const greeting = () => { const hr = new Date().getHours(); return hr < 6 || hr >= 20 ? 'Buenas noches' : hr < 12 ? 'Buenos días' : 'Buenas tardes'; };
const hasLibrary = () => S.tracks.length > 0;

function specialCover(kind) {
  const d = h('div', { class: 'cover liked-cover' }, h('div', { class: 'ph', html: kind === 'liked' ? ICON.heartOn : ICON.shuffle }));
  if (kind === 'mix') d.style.background = 'linear-gradient(135deg,#0d7377,#32e0c4)';
  return d;
}

function welcome() {
  return h('div', { class: 'welcome' }, h('div', { class: 'welcome-box' },
    h('div', { class: 'big-logo', html: ICON.songs }),
    h('h1', null, 'Tu música, en tu celular'),
    h('p', null, 'Conecta tu Tigris en Ajustes y LocalFy leerá las portadas, artistas y álbumes de tus carpetas para reproducirlos por internet.'),
    h('button', { class: 'btn green', html: ICON.settings ? ICON.settings + '<span>Abrir Ajustes</span>' : '<span>Abrir Ajustes</span>', onClick: () => openSettings() }),
    api.localAddSongs ? h('button', { class: 'btn ghost', style: { marginTop: '10px' }, html: ICON.plus + '<span>Añadir canciones del teléfono</span>', onClick: addLocalSongs }) : null,
    h('div', { class: 'tip' }, h('b', null, 'Canvas (videos que decoran la canción)'), h('br'),
      'Sube a Tigris un video con el mismo nombre que la canción, por ejemplo ', h('code', null, 'cancion.mp3'), ' + ', h('code', null, 'cancion.mp4'),
      '. Para todo un álbum, guarda un video llamado ', h('code', null, 'canvas.mp4'), ' en su carpeta.')));
}

function shelf(title, tiles, seeAll) {
  if (!tiles.length) return null;
  return h('section', { class: 'section' },
    h('div', { class: 'section-head' }, h('h2', null, title), seeAll ? h('a', { onClick: seeAll }, 'Mostrar todo') : null),
    h('div', { class: 'shelf' }, tiles));
}

function quickItem({ title, cover, onOpen, onPlay }) {
  return h('div', { class: 'quick-item', onClick: onOpen },
    cover, h('div', { class: 'qt', title }, title),
    h('button', { class: 'mini-play', html: ICON.play, onClick: (e) => { e.stopPropagation(); onPlay(); } }));
}

function recentAlbums() {
  const seen = new Set(); const out = [];
  for (const id of S.recents) {
    const t = getTrack(id);
    if (!t || !S.albums.has(t.albumKey) || seen.has(t.albumKey)) continue;
    seen.add(t.albumKey); out.push(S.albums.get(t.albumKey));
    if (out.length >= 12) break;
  }
  return out;
}

function viewHome() {
  if (!hasLibrary() && !S.folders.length) return welcome();
  if (!hasLibrary()) return h('div', { class: 'empty-note' }, S.scan ? 'Leyendo tu música…' : 'No se encontraron canciones en tus carpetas. Abre «Ajustes» (engranaje de arriba) para agregar otra.');
  const cur = getTrack(currentId());
  const quick = [];
  quick.push(quickItem({ title: 'Canciones que te gustan', cover: specialCover('liked'), onOpen: () => navigate('liked'), onPlay: () => { const l = likedTracks(); l.length ? playTracks(l, 0) : toast('Aún no tienes canciones favoritas'); } }));
  quick.push(quickItem({ title: 'Mix aleatorio de toda tu música', cover: specialCover('mix'), onOpen: () => navigate('songs'), onPlay: () => playTracks(S.tracks, null, { shuffle: true }) }));
  const rec = recentAlbums();
  const used = new Set();
  for (const al of rec) { if (quick.length >= 8) break; used.add(al.key); quick.push(quickItem({ title: al.name, cover: coverEl(al.cover, '', al.name), onOpen: () => openAlbum(al.key), onPlay: () => playTracks(al.tracks, 0) })); }
  for (const p of S.playlists) { if (quick.length >= 8) break; const tr = playlistTracks(p); quick.push(quickItem({ title: p.name, cover: coverEl(plCoverSrc(p, tr), '', p.name), onOpen: () => openPlaylist(p.id), onPlay: () => tr.length && playTracks(tr, 0) })); }
  const newest = albumList().sort((a, b) => b.added - a.added);
  for (const al of newest) { if (quick.length >= 8) break; if (used.has(al.key)) continue; used.add(al.key); quick.push(quickItem({ title: al.name, cover: coverEl(al.cover, '', al.name), onOpen: () => openAlbum(al.key), onPlay: () => playTracks(al.tracks, 0) })); }
  const page = h('div', { class: 'page' },
    h('div', { class: 'home-top', style: { '--hc': vivid(cur && cur.color) || '#1f5b3f' } }, h('h1', null, greeting()), h('div', { class: 'quick' }, quick)),
    shelf('Escuchado recientemente', rec.map(albumTile)),
    ...(window.Mixes ? window.Mixes.homeShelves() : []),
    shelf('Agregado recientemente', newest.slice(0, 20).map(albumTile), () => { S.sortAlbums = 'added'; navigate('albums'); }),
    shelf('Tus playlists', S.playlists.map(playlistTile)),
    shelf('Artistas', artistList().sort((a, b) => b.tracks.length - a.tracks.length).slice(0, 20).map(artistTile), () => navigate('artists')),
    shelf('Tus álbumes', albumList().sort((a, b) => COLS.compare(a.name, b.name)).slice(0, 20).map(albumTile), () => navigate('albums')));
  return page;
}

const SORTS = {
  title: (a, b) => COL.compare(a.title, b.title),
  album: (a, b) => COL.compare(a.album, b.album) || (a.disc - b.disc) || (a.track - b.track),
  added: (a, b) => a.added - b.added,
  duration: (a, b) => a.duration - b.duration
};
S.sortSongs = { key: 'title', dir: 1 };
S.sortAlbums = 'name';
S.albumsView = 'grid';

function playHeader(tracks, extra) {
  const cur = currentId();
  const playingHere = cur && tracks.some((t) => t.id === cur);
  return h('div', { class: 'actions' },
    h('button', { class: 'big-play', title: 'Reproducir', html: playingHere && isPlaying() ? ICON.pause : ICON.play,
      onClick: () => { if (playingHere) togglePlay(); else tracks.length && playTracks(tracks, 0); } }),
    h('button', { class: 'act-btn', title: 'Reproducción aleatoria', html: ICON.shuffle, onClick: () => tracks.length && playTracks(tracks, null, { shuffle: true }) }),
    extra);
}

function viewSongs() {
  if (!hasLibrary()) return welcome();
  const { key, dir } = S.sortSongs;
  const list = S.tracks.slice().sort((a, b) => dir * SORTS[key](a, b));
  const sort = { key, dir, onSort: (k) => { S.sortSongs = { key: k, dir: S.sortSongs.key === k ? -S.sortSongs.dir : 1 }; rerender(true); } };
  return h('div', { class: 'page' },
    h('div', { class: 'home-top', style: { '--hc': '#2b3d55', paddingBottom: '18px' } }, h('h1', { style: { marginBottom: '4px' } }, 'Canciones'), h('div', { style: { color: '#cfd6df' } }, plural(list.length, 'canción', 'canciones') + ' • ' + fmtTotal(list.reduce((s, t) => s + t.duration, 0))),
      api.localAddSongs ? h('button', { class: 'btn ghost sm', style: { marginTop: '12px' }, html: ICON.plus + '<span>Añadir canciones del teléfono</span>', onClick: addLocalSongs }) : null),
    playHeader(list), trackTable(list, { cover: true, album: true, added: true, sort, numKey: '' }));
}

// Pinta una lista grande por tandas (una por fotograma) para no congelar la pantalla al abrirla
function chunked(box, items, build, first = 18, step = 18) {
  let i = 0;
  const add = (n) => { const f = document.createDocumentFragment(); for (let k = 0; k < n && i < items.length; k++, i++) f.append(build(items[i], i)); box.append(f); };
  add(first);
  const next = () => { if (i >= items.length || !box.isConnected) return; add(step); requestAnimationFrame(next); };
  if (i < items.length) requestAnimationFrame(next);
  return box;
}
const ICON_GRID = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 3h8v8H3V3zm10 0h8v8h-8V3zM3 13h8v8H3v-8zm10 0h8v8h-8v-8z"/></svg>';
const ICON_LIST = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 5h18v2H3V5zm0 6h18v2H3v-2zm0 6h18v2H3v-2z"/></svg>';
// Álbum en formato lista (portada + nombre + artista): más fácil de recorrer con el pulgar
function albumRow(al) {
  return h('div', { class: 'arow', onClick: () => openAlbum(al.key) },
    coverEl(al.cover, '', al.name),
    h('div', { class: 'meta' }, h('div', { class: 't' }, al.name), h('div', { class: 's' }, 'Álbum • ' + albumSub(al) + ' • ' + plural(al.tracks.length, 'canción', 'canciones'))),
    h('button', { class: 'more', title: 'Más opciones', html: ICON.dots, onClick: (e) => { e.stopPropagation(); collectionMenu(e, al.tracks, { album: al }); } }));
}
function viewAlbums() {
  if (!hasLibrary()) return welcome();
  const opts = [['name', 'A–Z'], ['artist', 'Artista'], ['year', 'Año'], ['added', 'Recientes']];
  const cmp = { name: (a, b) => COLS.compare(a.name, b.name), artist: (a, b) => COLS.compare(a.artist, b.artist) || COLS.compare(a.name, b.name), year: (a, b) => (b.year - a.year) || COLS.compare(a.name, b.name), added: (a, b) => b.added - a.added }[S.sortAlbums];
  const list = albumList().sort(cmp);
  const asList = S.albumsView === 'list';
  return h('div', { class: 'page albums-page' },
    h('div', { class: 'page-title ptw' }, h('div', null, h('span', null, 'Álbumes'), h('small', null, plural(list.length, 'álbum', 'álbumes'))),
      h('button', { class: 'view-toggle', title: asList ? 'Ver en cuadrícula' : 'Ver en lista', html: asList ? ICON_GRID : ICON_LIST, onClick: () => { S.albumsView = asList ? 'grid' : 'list'; save('albumsView'); rerender(true); } })),
    h('div', { class: 'sortbar' }, opts.map(([k, l]) => h('button', { class: 'chip' + (S.sortAlbums === k ? ' on' : ''), onClick: () => { S.sortAlbums = k; rerender(true); } }, l))),
    h('div', { class: 'section' }, asList ? chunked(h('div', { class: 'alist' }), list, albumRow) : chunked(h('div', { class: 'grid' }), list, albumTile)));
}

function viewArtists() {
  if (!hasLibrary()) return welcome();
  const list = artistList().sort((a, b) => COLS.compare(a.name, b.name));
  return h('div', { class: 'page' }, h('div', { class: 'page-title' }, 'Artistas'),
    h('div', { class: 'section' }, chunked(h('div', { class: 'grid' }), list, artistTile)));
}

function hero({ kind, title, cover, round, color, sub, onTitle }) {
  return h('div', { class: 'hero', style: { '--hc': vivid(color) || '#535353' } }, cover,
    h('div', { class: 'hero-info' }, h('div', { class: 'hero-kind' }, kind),
      h('div', { class: 'hero-title' + (onTitle ? ' editable' : ''), title, onClick: onTitle }, title),
      h('div', { class: 'hero-sub' }, sub)));
}
const dot = () => h('span', null, '•');

function viewAlbum() {
  const al = S.albums.get(route.arg);
  if (!al) return h('div', { class: 'empty-note' }, 'No se encontró este álbum.');
  const bigCover = coverEl(al.cover, '', al.name); bigCover.style.width = bigCover.style.height = '232px';
  const page = h('div', { class: 'page' },
    hero({ kind: 'Álbum', title: al.name, cover: bigCover, color: al.color,
      sub: [linkTo(al.artist, () => openArtist(al.artistKey)), al.year ? dot() : null, al.year || null, dot(), plural(al.tracks.length, 'canción', 'canciones') + ', ' + fmtTotal(al.duration)] }),
    playHeader(al.tracks, h('button', { class: 'act-btn sm', title: 'Más opciones', html: ICON.dots, onClick: (e) => collectionMenu(e, al.tracks, { album: al }) })));
  if (al.discs > 1) {
    let off = 0;
    const byDisc = new Map();
    al.tracks.forEach((t) => { if (!byDisc.has(t.disc)) byDisc.set(t.disc, []); byDisc.get(t.disc).push(t); });
    for (const [d, list] of byDisc) {
      page.append(h('div', { class: 'disc-head' }, h('span', { html: ICON.albums }), 'Disco ' + d));
      page.append(trackTable(list, { ctx: al.tracks, ctxOffset: off, number: (t, i) => t.track || i + 1 }));
      off += list.length;
    }
  } else page.append(trackTable(al.tracks, { number: (t, i) => t.track || i + 1 }));
  return page;
}

// ---------- Catálogo de Deezer (perfil de artista) ----------
const TYPE_LABEL = { album: 'Álbum', ep: 'EP', single: 'Sencillo' };
const catClean = (name) => norm(String(name || '')
  .replace(/\s-\s*(single|ep)$/i, '')
  .replace(/\s*[(\[][^)\]]*(deluxe|edition|remaster|expanded|anniversary|version|bonus|explicit|special|complete|collector|platinum|tour|feat|ft\.|with)[^)\]]*[)\]]/ig, '')
  .replace(/\s-\s*[^-]*(deluxe|edition|remaster|expanded|anniversary|version|bonus)[^-]*$/i, ''))
  .replace(/[^a-z0-9]+/g, ' ').trim();
S.catalog = {};

function discographyByYear(albums) {
  const years = new Map();
  for (const al of albums) { const y = al.year || 0; if (!years.has(y)) years.set(y, []); years.get(y).push(al); }
  return [...years.entries()].sort((a, b) => (a[0] === 0) - (b[0] === 0) || b[0] - a[0]);
}

function remoteAlbumTile(a) {
  return tile({ title: a.name, sub: [a.year || '', TYPE_LABEL[a.type] || 'Álbum'].filter(Boolean).join(' • '), cover: a.cover, seed: a.name, noPlay: true, cls: 'nolib', note: 'No está en tu biblioteca' });
}

// Qué tienes de un álbum/sencillo de Deezer: { album, tracks } o null
function ownedMatch(ar, a) {
  const key = catClean(a.name);
  if (!key) return null;
  for (const al of ar.albums.values()) if (catClean(al.name) === key) return { album: al, tracks: al.tracks };
  if (a.type === 'single') {
    const t = ar.tracks.find((x) => catClean(x.title) === key);
    if (t) return { album: S.albums.get(t.albumKey) || null, tracks: [t] };
  }
  return null;
}

function drawCatalog(ar, latestBox, missBox, info) {
  latestBox.innerHTML = ''; missBox.innerHTML = '';
  const note = (txt) => h('div', { class: 'cat-note' }, txt);
  if (!info || !info.found) {
    if (info && info.off) return;
    latestBox.append(note(info && info.offline ? 'Sin internet: no se pudieron cargar los lanzamientos de Deezer.' : 'Deezer no encontró a este artista. Revisa que su nombre esté bien escrito en tus archivos.'));
    return;
  }
  if (info.offline) latestBox.append(note('Sin internet: se muestra lo último que se guardó de Deezer.'));
  const list = info.albums || [];
  const match = new Map(list.map((a) => [a.id, ownedMatch(ar, a)]));
  const latest = list.slice(0, 10);
  const latestIds = new Set(latest.map((a) => a.id));
  if (latest.length) {
    const tiles = latest.map((a) => {
      const m = match.get(a.id);
      if (!m) return remoteAlbumTile(a);
      const sub = [a.year || '', TYPE_LABEL[a.type] || 'Álbum', 'En tu biblioteca'].filter(Boolean).join(' • ');
      const cover = (m.album && m.album.cover) || (m.tracks[0] && m.tracks[0].cover) || a.cover;
      return tile({ title: a.name, sub, cover, seed: a.name, onOpen: () => (m.album ? openAlbum(m.album.key) : playTracks(m.tracks, 0)),
        onPlay: () => playTracks(m.tracks, 0), onMenu: (e) => collectionMenu(e, m.tracks, m.album ? { album: m.album } : {}) });
    });
    latestBox.append(shelf('Últimos lanzamientos', tiles));
  }
  const missing = list.filter((a) => a.type !== 'single' && !match.get(a.id) && !latestIds.has(a.id)).slice(0, 80);
  if (missing.length) {
    const sec = h('section', { class: 'section', style: { marginTop: '18px' } },
      h('div', { class: 'section-head' }, h('h2', null, 'No está en tu biblioteca')),
      h('div', { class: 'cat-sub' }, 'Álbumes de ' + (info.artistName || ar.name) + ' que Deezer conoce y tú no tienes. Solo para que los conozcas: no se pueden reproducir aquí.'));
    for (const [y, als] of discographyByYear(missing)) {
      sec.append(h('div', { class: 'year-head' }, y || 'Sin año'), h('div', { class: 'grid' }, als.map(remoteAlbumTile)));
    }
    missBox.append(sec);
  }
}

function loadCatalog(ar, latestBox, missBox) {
  if (S.deezer === false) return;
  const memo = S.catalog[ar.key];
  if (memo && Date.now() - memo.at < 10 * 60e3) { drawCatalog(ar, latestBox, missBox, memo.info); return; }
  latestBox.append(h('div', { class: 'cat-note' }, 'Buscando lanzamientos en Deezer…'));
  const owned = [...ar.albums.values()].map((al) => al.name);
  api.deezerArtist(ar.name, owned).then((info) => {
    if (info && info.pic && !ar.custom && ar.cover !== info.pic) { ar.cover = info.pic; ar.color = info.picColor || ar.color; ar.pic = info.pic; ar.picColor = info.picColor || ''; }
    if (info && (info.found || !info.offline)) S.catalog[ar.key] = { at: Date.now(), info };
    if (latestBox.isConnected) drawCatalog(ar, latestBox, missBox, info);
  }).catch(() => { if (latestBox.isConnected) { latestBox.innerHTML = ''; } });
}

function viewArtist() {
  const ar = S.artists.get(route.arg);
  if (!ar) return h('div', { class: 'empty-note' }, 'No se encontró este artista.');
  const bigCover = coverEl(ar.cover, '', ar.name, true); bigCover.style.width = bigCover.style.height = '232px';
  const albums = [...ar.albums.values()].sort((a, b) => (b.year - a.year) || COLS.compare(a.name, b.name));
  const popular = ar.tracks.slice().sort((a, b) => (S.plays[b.id] || 0) - (S.plays[a.id] || 0) || SORTS.title(a, b));
  const page = h('div', { class: 'page' },
    hero({ kind: 'Artista', title: ar.name, cover: bigCover, round: true, color: ar.color, sub: [plural(ar.tracks.length, 'canción', 'canciones'), dot(), plural(albums.length, 'álbum', 'álbumes')] }),
    playHeader(ar.tracks, [
      h('button', { class: 'btn ghost sm', title: 'Cambiar la foto del artista', html: ICON.edit + '<span>Cambiar foto</span>', onClick: () => changeCover('artist', ar.key) }),
      S.coverArtist && S.coverArtist[ar.key] ? h('button', { class: 'btn ghost sm', title: 'Volver a la foto original', onClick: () => clearCover('artist', ar.key) }, h('span', null, 'Quitar foto')) : null
    ]));
  const box = h('div');
  let showAll = false;
  const draw = () => {
    box.innerHTML = '';
    const list = popular.slice(0, showAll ? 20 : 5);
    box.append(trackTable(list, { cover: true, compact: true, ctx: popular }));
    if (popular.length > 5) box.append(h('button', { class: 'more-btn', onClick: () => { showAll = !showAll; draw(); } }, showAll ? 'Mostrar menos' : 'Ver más'));
  };
  draw();
  page.append(h('div', { class: 'section-head', style: { padding: '8px 28px 0' } }, h('h2', null, 'Populares')), box);
  const latestBox = h('div'), missBox = h('div');
  page.append(latestBox);
  // Tu discografía: todos tus álbumes agrupados por año, lo más reciente arriba
  const disc = h('section', { class: 'section', style: { marginTop: '18px' } }, h('div', { class: 'section-head' }, h('h2', null, 'Tu discografía')));
  for (const [y, als] of discographyByYear(albums)) disc.append(h('div', { class: 'year-head' }, y || 'Sin año'), h('div', { class: 'grid' }, als.map(albumTile)));
  page.append(disc, missBox);
  loadCatalog(ar, latestBox, missBox);
  return page;
}

function viewPlaylist(isLikedView) {
  const p = isLikedView ? { id: 'liked', name: 'Canciones que te gustan' } : findPl(route.arg);
  if (!p) return h('div', { class: 'empty-note' }, 'No se encontró esta playlist.');
  const tracks = isLikedView ? likedTracks() : playlistTracks(p);
  const cov = isLikedView ? specialCover('liked') : coverEl(plCoverSrc(p, tracks), '', p.name);
  cov.style.width = cov.style.height = '232px';
  if (!isLikedView && !p.auto) { cov.classList.add('cover-edit'); cov.title = 'Cambiar portada'; cov.addEventListener('click', () => changePlaylistCover(p.id)); }
  const page = h('div', { class: 'page' },
    hero({ kind: p.auto ? 'Hecho para ti' : 'Playlist', title: p.name, cover: cov, color: isLikedView ? '#4a3aa8' : (plCv(p) && plCv(p).color) || (tracks.find((t) => t.color) || {}).color,
      sub: [plural(tracks.length, 'canción', 'canciones'), tracks.length ? dot() : null, tracks.length ? fmtTotal(tracks.reduce((s, t) => s + t.duration, 0)) : null],
      onTitle: isLikedView || p.auto ? null : () => renamePlaylist(p.id) }),
    playHeader(tracks, isLikedView ? null : p.auto ? [
      h('button', { class: 'btn ghost sm', title: 'Guardarlo como una playlist tuya', html: ICON.plus + '<span>Guardar como playlist</span>', onClick: () => window.Mixes.saveAsPlaylist(p) })] : [
      h('button', { class: 'btn ghost sm', title: 'Buscar canciones y agregarlas a esta playlist', html: ICON.plus + '<span>Agregar canciones</span>', onClick: () => openAddSongs(p.id) }),
      h('button', { class: 'act-btn sm', title: 'Más opciones', html: ICON.dots, onClick: (e) => collectionMenu(e, tracks, { playlist: p }) })]));
  if (!tracks.length) page.append(h('div', { class: 'empty-note' }, isLikedView ? 'Toca el corazón de una canción para guardarla aquí.' : [
    'Esta playlist está vacía. ',
    h('button', { class: 'btn green sm', style: { marginLeft: '8px' }, onClick: () => openAddSongs(p.id) }, 'Buscar y agregar canciones')]));
  else page.append(trackTable(tracks, { cover: true, album: true, added: true, playlistId: isLikedView || p.auto ? null : p.id }));
  return page;
}

// ---------- Buscador con filtros ----------
const SF = { title: '', artist: '', album: '', genre: '', from: '', to: '', sort: 'rel' };
const sfActive = () => !!(SF.title || SF.artist || SF.album || SF.genre || SF.from || SF.to);
const genresOf = (t) => String(t.genre || '').split(/\s*[,;]\s*/).map((x) => x.trim()).filter(Boolean);
function libGenres() {
  const m = new Map();
  for (const t of S.tracks) for (const g of genresOf(t)) { const k = norm(g); const e = m.get(k); if (e) e.n++; else m.set(k, { name: g, n: 1 }); }
  return [...m.entries()].sort((a, b) => b[1].n - a[1].n || COLS.compare(a[1].name, b[1].name)).map(([k, v]) => ({ key: k, name: v.name, n: v.n }));
}
function sfPredicate() {
  const tk = (v) => norm(v).split(/\s+/).filter(Boolean);
  const nT = tk(SF.title), nR = tk(SF.artist), nA = tk(SF.album), g = norm(SF.genre);
  let y1 = parseInt(SF.from, 10) || 0, y2 = parseInt(SF.to, 10) || 0;
  if (y1 && y2 && y2 < y1) [y1, y2] = [y2, y1];
  const lo = y1 || 0, hi = y1 && !y2 ? y1 : (y2 || 0);       // solo «Año» = ese año; con «hasta» = rango
  return (t) => {
    if (nT.length) { const x = norm(t.title); if (!nT.every((w) => x.includes(w))) return false; }
    if (nR.length) { const x = norm(t.artist + ' ' + (t.albumArtist || '')); if (!nR.every((w) => x.includes(w))) return false; }
    if (nA.length) { const x = norm(t.album); if (!nA.every((w) => x.includes(w))) return false; }
    if (g && !genresOf(t).some((x) => norm(x) === g)) return false;
    if (lo || hi) { if (!t.year) return false; if (lo && t.year < lo) return false; if (hi && t.year > hi) return false; }
    return true;
  };
}
const SEARCH_SORTS = [['rel', 'Por defecto'], ['name', 'Nombre'], ['year', 'Año'], ['added', 'Recientes']];
function sortSongs(list) {
  if (SF.sort === 'name') return list.slice().sort(SORTS.title);
  if (SF.sort === 'year') return list.slice().sort((a, b) => (b.year - a.year) || SORTS.title(a, b));
  if (SF.sort === 'added') return list.slice().sort((a, b) => (b.added || 0) - (a.added || 0));
  return list;
}
function sortAlbumsBy(list) {
  if (SF.sort === 'name') return list.slice().sort((a, b) => COLS.compare(a.name, b.name));
  if (SF.sort === 'year') return list.slice().sort((a, b) => (b.year - a.year) || COLS.compare(a.name, b.name));
  if (SF.sort === 'added') return list.slice().sort((a, b) => b.added - a.added);
  return list;
}

function filterBar(onChange) {
  let clear = null;
  const sync = () => { if (clear) clear.style.display = sfActive() ? '' : 'none'; };
  const redraw = debounce(() => { sync(); onChange(); }, 140);
  const text = (key, label, ph) => h('label', { class: 'sf-f' }, h('span', null, label),
    h('input', { class: 'field sf', type: 'text', value: SF[key], placeholder: ph, spellcheck: 'false', autocomplete: 'off', onInput: (e) => { SF[key] = e.target.value; redraw(); } }));
  const year = (key, label, ph) => h('label', { class: 'sf-f sf-y' }, h('span', null, label),
    h('input', { class: 'field sf', type: 'text', inputmode: 'numeric', maxlength: '4', value: SF[key], placeholder: ph, autocomplete: 'off',
      onInput: (e) => { const v = e.target.value.replace(/\D/g, '').slice(0, 4); if (v !== e.target.value) e.target.value = v; SF[key] = v; redraw(); } }));
  const sel = h('select', { class: 'field sf', onChange: (e) => { SF.genre = e.target.value; sync(); onChange(); } }, h('option', { value: '' }, 'Todos'));
  const gl = libGenres();
  for (const g of gl) sel.append(h('option', { value: g.name }, g.name + ' (' + g.n + ')'));
  if (SF.genre && !gl.some((g) => g.name === SF.genre)) sel.append(h('option', { value: SF.genre }, SF.genre));
  sel.value = SF.genre;
  clear = h('button', { class: 'btn ghost sm', onClick: () => { Object.assign(SF, { title: '', artist: '', album: '', genre: '', from: '', to: '' }); rerender(true); } }, 'Limpiar filtros');
  const sortbar = h('div', { class: 'sortbar', style: { padding: '2px 0 0' } }, h('span', { class: 'sf-l' }, 'Ordenar'),
    SEARCH_SORTS.map(([k, l]) => h('button', { class: 'chip' + (SF.sort === k ? ' on' : ''), onClick: (e) => { SF.sort = k; $$('.chip', sortbar).forEach((c) => c.classList.remove('on')); e.currentTarget.classList.add('on'); onChange(); } }, l)));
  sync();
  const noData = S.tracks.length && !S.tracks.some((t) => t.genre) ? h('div', { class: 'sd', style: { marginTop: '6px' } }, 'Aún no hay géneros en tu biblioteca' + (S.deezer === false ? '. Activa «Completar datos con Deezer» en Ajustes.' : ': se irán completando con Deezer poco a poco.')) : null;
  return h('div', { class: 'sf-bar' },
    h('div', { class: 'sf-grid' }, text('title', 'Canción', 'Nombre de la canción'), text('artist', 'Artista', 'Nombre del artista'), text('album', 'Álbum', 'Nombre del álbum'),
      h('label', { class: 'sf-f' }, h('span', null, 'Género'), sel), year('from', 'Año / desde', 'Ej. 2010'), year('to', 'Hasta (opcional)', 'Ej. 2020')),
    h('div', { class: 'sf-foot' }, sortbar, clear), noData);
}

function viewSearch() {
  const q = (route.arg || '').trim();
  const page = h('div', { class: 'page', style: { paddingTop: '16px' } });
  const results = h('div');
  const draw = () => { results.innerHTML = ''; results.append(searchResults(q)); };
  page.append(filterBar(draw), results);
  draw();
  return page;
}

function searchResults(q) {
  const active = sfActive();
  if (!q && !active) return h('div', { class: 'nores' }, h('h3', null, 'Busca en tu música'), 'Escribe el nombre de una canción, un álbum o un artista, o usa los filtros de arriba.');
  const tokens = norm(q).split(/\s+/).filter(Boolean);
  const match = (hay) => tokens.every((tk) => hay.includes(tk));
  const pass = active ? sfPredicate() : null;
  let songs = S.tracks.filter((t) => (!q || match(t._s)) && (!pass || pass(t)));
  let albums, artists;
  if (!active) {
    albums = albumList().filter((a) => match(norm(a.name + ' ' + a.artist)));
    artists = artistList().filter((a) => match(norm(a.name)));
  } else {
    const aSet = new Set(songs.map((t) => t.albumKey)), rSet = new Set(songs.map((t) => t.artistKey));
    albums = albumList().filter((a) => aSet.has(a.key));
    artists = artistList().filter((a) => rSet.has(a.key));
  }
  if (!songs.length && !albums.length && !artists.length) {
    return h('div', { class: 'nores' }, h('h3', null, q ? `No se encontró «${q}»` : 'Ninguna canción cumple esos filtros'),
      active ? 'Hay filtros activos: prueba quitando alguno (los géneros y años dependen de los metadatos de tus archivos).' : 'Revisa la ortografía o prueba con otra palabra.');
  }
  const page = h('div');
  const head = (txt) => h('div', { class: 'section-head', style: { padding: '14px 28px 0' } }, h('h2', null, txt));
  let top = null;
  if (q) {
    const nq = norm(q);
    const ar0 = artists.find((a) => a.key.startsWith(nq)) || null;
    const al0 = albums.find((a) => norm(a.name).startsWith(nq)) || null;
    const so0 = songs.find((t) => norm(t.title).startsWith(nq)) || null;
    if (ar0) top = { kind: 'Artista', title: ar0.name, sub: '', cover: coverEl(ar0.cover, '', ar0.name, true), open: () => openArtist(ar0.key), play: () => playTracks(ar0.tracks, 0) };
    else if (al0) top = { kind: 'Álbum', title: al0.name, sub: al0.artist, cover: coverEl(al0.cover, '', al0.name), open: () => openAlbum(al0.key), play: () => playTracks(al0.tracks, 0) };
    else { const t = so0 || songs[0]; if (t) top = { kind: 'Canción', title: t.title, sub: t.artist, cover: coverEl(t.cover, '', t.album), open: () => playTracks(songs, songs.indexOf(t)), play: () => playTracks(songs, songs.indexOf(t)) }; }
    if (!top && albums[0]) top = { kind: 'Álbum', title: albums[0].name, sub: albums[0].artist, cover: coverEl(albums[0].cover, '', albums[0].name), open: () => openAlbum(albums[0].key), play: () => playTracks(albums[0].tracks, 0) };
  }
  songs = sortSongs(songs); albums = sortAlbumsBy(albums);
  if (top) {
    const topCard = h('div', { class: 'top-result', onClick: top.open }, top.cover,
      h('div', { class: 'tt', title: top.title }, top.title), h('div', { class: 'ts' }, top.sub, h('span', { class: 'pill' }, top.kind)),
      h('button', { class: 'mini-play', html: ICON.play, onClick: (e) => { e.stopPropagation(); top.play(); } }));
    const songBox = songs.length ? h('div', null, trackTable(songs.slice(0, 5), { cover: true, compact: true, ctx: songs })) : null;
    page.append(h('div', { class: 'search-grid' },
      h('div', null, h('div', { class: 'section-head' }, h('h2', null, 'Resultado principal')), topCard),
      h('div', null, songs.length ? h('div', { class: 'section-head' }, h('h2', null, 'Canciones')) : null, songBox)));
    if (songs.length > 5) page.append(head('Todas las canciones (' + songs.length + ')'), trackTable(songs.slice(5), { cover: true, album: true, ctx: songs, ctxOffset: 5, number: (t, i) => i + 6 }));
  } else if (songs.length) {
    page.append(head(plural(songs.length, 'canción', 'canciones')), trackTable(songs, { cover: true, album: true, ctx: songs, number: (t, i) => i + 1 }));
  }
  if (artists.length) page.append(shelf('Artistas', artists.slice(0, 20).map(artistTile)));
  if (albums.length) page.append(shelf('Álbumes', albums.slice(0, 20).map(albumTile)));
  return page;
}

const VIEWS = {
  home: viewHome, songs: viewSongs, albums: viewAlbums, artists: viewArtists, album: viewAlbum,
  artist: viewArtist, playlist: () => viewPlaylist(false), liked: () => viewPlaylist(true), search: viewSearch,
  wrapped: () => window.Wrapped.view(),
  social: () => window.Social.view(),
  profile: () => window.Profile.view()
};

// ============================================================
//  Barra lateral
// ============================================================
function renderNav() {
  const items = [['home', 'Inicio', 'home'], ['songs', 'Canciones', 'songs'], ['albums', 'Álbumes', 'albums'], ['artists', 'Artistas', 'artist'], ['wrapped', 'Wrapped', 'wrapped'], ['social', 'Amigos', 'chat']];
  const nav = $('#nav'); nav.innerHTML = '';
  for (const [r, label, icon] of items) nav.append(h('button', { class: 'nav-item', 'data-route': r, html: ICON[icon] + '<span>' + label + '</span>', onClick: () => navigate(r) }));
  if (window.Wrapped) window.Wrapped.refreshBadge();
  if (window.Social) window.Social.refreshBadge();
}

S.libFilter = 'playlists';
function libItem({ cover, title, sub, active, onClick, onMenu, playing }) {
  return h('div', { class: 'lib-item' + (active ? ' active' : ''), onClick, onContextmenu: (e) => { e.preventDefault(); onMenu && onMenu(e); } },
    cover, h('div', { class: 'meta' }, h('div', { class: 't' + (playing ? ' playing' : ''), title }, title), h('div', { class: 's' }, sub)));
}
function renderSidebar() {
  const chips = $('#libChips'); chips.innerHTML = '';
  for (const [k, l] of [['playlists', 'Playlists'], ['albums', 'Álbumes'], ['artists', 'Artistas']]) chips.append(h('button', { class: 'chip' + (S.libFilter === k ? ' on' : ''), onClick: () => { S.libFilter = k; renderSidebar(); } }, l));
  const list = $('#libList'); const keep = list.scrollTop; list.innerHTML = '';
  const small = (el) => { el.style.width = el.style.height = '48px'; return el; };
  const cur = getTrack(currentId());
  if (S.libFilter === 'playlists') {
    const lk = likedTracks();
    list.append(libItem({ cover: small(specialCover('liked')), title: 'Canciones que te gustan', sub: 'Playlist • ' + plural(lk.length, 'canción', 'canciones'), active: route.name === 'liked', onClick: () => navigate('liked'),
      onMenu: (e) => collectionMenu(e, lk, { liked: true }) }));
    for (const p of S.playlists.slice().reverse()) {
      const tr = playlistTracks(p);
      list.append(libItem({ cover: small(coverEl(plCoverSrc(p, tr), '', p.name)), title: p.name, sub: 'Playlist • ' + plural(tr.length, 'canción', 'canciones'),
        active: route.name === 'playlist' && route.arg === p.id, onClick: () => openPlaylist(p.id), onMenu: (e) => collectionMenu(e, tr, { playlist: p }) }));
    }
    if (!S.playlists.length) list.append(h('div', { class: 'empty-lib' }, 'Crea tu primera playlist con el botón +.'));
  } else if (S.libFilter === 'albums') {
    const al = albumList().sort((a, b) => COLS.compare(a.name, b.name));
    if (!al.length) list.append(h('div', { class: 'empty-lib' }, 'Aún no hay álbumes. Agrega una carpeta con música.'));
    for (const a of al.slice(0, 600)) list.append(libItem({ cover: small(coverEl(a.cover, '', a.name)), title: a.name, sub: 'Álbum • ' + a.artist, active: route.name === 'album' && route.arg === a.key,
      playing: cur && cur.albumKey === a.key, onClick: () => openAlbum(a.key), onMenu: (e) => collectionMenu(e, a.tracks, { album: a }) }));
  } else {
    const ar = artistList().sort((a, b) => COLS.compare(a.name, b.name));
    if (!ar.length) list.append(h('div', { class: 'empty-lib' }, 'Aún no hay artistas. Agrega una carpeta con música.'));
    for (const a of ar.slice(0, 600)) list.append(libItem({ cover: small(coverEl(a.cover, '', a.name, true)), title: a.name, sub: 'Artista', active: route.name === 'artist' && route.arg === a.key,
      playing: cur && cur.artistKey === a.key, onClick: () => openArtist(a.key), onMenu: (e) => collectionMenu(e, a.tracks, { artist: a }) }));
  }
  list.scrollTop = keep;
  renderScan();
}
function renderScan() {
  const box = $('#scanBox');
  if (!S.scan) { box.hidden = true; return; }
  box.hidden = false; box.innerHTML = '';
  const pct = S.scan.total ? Math.round((S.scan.done / S.scan.total) * 100) : 0;
  box.append(h('div', null, `${S.scan.label ? 'Sincronizando ' + S.scan.label : 'Leyendo tu música'}… ${S.scan.done} / ${S.scan.total}`), h('div', { class: 'bar' }, h('i', { style: { width: pct + '%' } })));
}

// ============================================================
//  Motor de reproducción
// ============================================================
// Android: el audio lo reproduce ExoPlayer en el servicio nativo (native-audio.js); en el resto, el <audio> normal
const audio = window.__lfNativeAudioClass ? new window.__lfNativeAudioClass() : new Audio();
window.__lfAudio = audio; document.dispatchEvent(new Event('lf-audio'));
audio.preload = 'auto';
const P = { queue: [], orig: [], qi: -1, nextCount: 0, token: 0, tried: false, counted: false, fails: 0, seeking: false };
// Formatos que Chromium no reproduce directamente: se convierten al vuelo con ffmpeg
const NEEDS_CONVERT = new Set(['.wma', '.ape', '.wv', '.aif', '.aiff', '.aifc', '.dsf', '.dff', '.tta', '.mpc', '.mka']);

const currentId = () => (P.qi >= 0 ? P.queue[P.qi] : null);
const isPlaying = () => !audio.paused && !audio.ended;

// Guardia de reproducción: si el usuario pidió «play» y el sistema pausa el audio solo en los primeros segundos
// (choque de foco de audio con el WebView, bocina del teléfono, etc.), se reanuda sola en vez de quedarse pausada.
const G = { want: false, at: 0, tries: 0 };
function wantPlay(on) { G.want = !!on; if (on) { G.at = Date.now(); G.tries = 0; } }
const recentPlay = (ms) => G.want && Date.now() - G.at < ms;
audio.addEventListener('pause', () => {
  if (audio.__native || !G.want || audio.ended || audio.error || Date.now() - G.at > 4000 || G.tries >= 4) return;
  const n = ++G.tries;
  setTimeout(() => { if (G.want && audio.paused && !audio.ended) audio.play().catch(() => {}); }, 100 * n);
});

function playTracks(list, idx = 0, opts = {}) {
  const ids = list.map((t) => (typeof t === 'string' ? t : t.id)).filter((id) => getTrack(id));
  if (!ids.length) return;
  if (opts.shuffle) { S.shuffle = true; save('shuffle'); idx = Math.floor(Math.random() * ids.length); }
  if (idx == null || idx < 0 || idx >= ids.length) idx = 0;
  P.orig = ids.slice();
  P.nextCount = 0;
  P.radio = opts.radio || null;          // radio sin fin: la cola se rellena sola (mixes.js)
  if (S.shuffle && !opts.radio) {
    const first = ids[idx];
    P.queue = [first, ...shuffleArr(ids.filter((_, i) => i !== idx))];
    P.qi = 0;
  } else { P.queue = ids.slice(); P.qi = idx; }
  P.fails = 0;
  loadTrack(P.qi, { autoplay: true });
  updateShuffleBtn();
}

async function loadTrack(index, { autoplay = true, position = 0 } = {}) {
  if (index < 0 || index >= P.queue.length) return;
  const t = getTrack(P.queue[index]);
  if (!t) { next(true); return; }
  P.qi = index; P.tried = false; P.counted = false; P.started = false; P.sTries = 0; P.sDirect = false;
  if (window.Wrapped) window.Wrapped.onLoad();
  const token = ++P.token;
  let src = fileUrl(t.path);
  if (!t.remote && !t.local && NEEDS_CONVERT.has(extOf(t.path))) {
    toast('Convirtiendo formato…');
    const out = await api.transcode(t.path);
    if (token !== P.token) return;
    if (!out) { audioFailed(t); return; }
    src = fileUrl(out); P.tried = true;
  }
  audio.src = src;
  try { audio.currentTime = 0; } catch { /* aún sin metadatos */ }
  if (position > 0) audio.addEventListener('loadedmetadata', () => { try { audio.currentTime = position; } catch { /* ignorar */ } }, { once: true });
  wantPlay(autoplay);
  if (autoplay) {
    audio.play().catch(() => { /* se maneja en el evento error */ });
    S.recents = [t.id, ...S.recents.filter((x) => x !== t.id)].slice(0, 60);
    save('recents');
  }
  onTrackChanged(t);
  saveQueueSoon();
  if (window.Mixes) window.Mixes.onTrack();
}

function addToQueue(ids) {
  ids = ids.filter((id) => getTrack(id));
  if (!ids.length) return;
  if (P.qi < 0) { playTracks(ids, 0); return; }
  P.queue.splice(P.qi + 1 + P.nextCount, 0, ...ids);
  P.nextCount += ids.length;
  if (S.panel === 'queue') renderPanel();
  saveQueueSoon();
}

function togglePlay() {
  if (P.qi < 0) {
    if (hasLibrary()) playTracks(S.tracks.slice().sort(SORTS.title), 0);
    return;
  }
  if (audio.paused) { wantPlay(true); audio.play().catch(() => {}); } else { wantPlay(false); audio.pause(); }
}

function next(auto = false) {
  if (!P.queue.length) return;
  if (auto && S.repeat === 'one') { P.counted = false; if (window.Wrapped) window.Wrapped.onLoop(); audio.currentTime = 0; audio.play().catch(() => {}); return; }
  let ni = P.qi + 1;
  if (ni >= P.queue.length) {
    if (S.repeat === 'all' || !auto) ni = 0;
    else { loadTrack(0, { autoplay: false }); return; }
  }
  if (P.nextCount > 0) P.nextCount--;
  loadTrack(ni, { autoplay: true });
}
function prev() {
  if (!P.queue.length) return;
  if (audio.currentTime > 3) { audio.currentTime = 0; return; }
  let pi = P.qi - 1;
  if (pi < 0) pi = S.repeat === 'all' ? P.queue.length - 1 : 0;
  loadTrack(pi, { autoplay: true });
}

function toggleShuffle() {
  S.shuffle = !S.shuffle; save('shuffle');
  if (P.qi >= 0) {
    const cur = P.queue[P.qi];
    if (S.shuffle) {
      P.orig = P.queue.slice();
      P.queue = [cur, ...shuffleArr(P.queue.filter((_, i) => i !== P.qi))];
      P.qi = 0; P.nextCount = 0;
    } else {
      const base = P.orig.length ? P.orig : P.queue;
      const at = base.indexOf(cur);
      P.queue = base.slice(); P.qi = at >= 0 ? at : 0; P.nextCount = 0;
    }
    if (S.panel === 'queue') renderPanel();
    saveQueueSoon();
  }
  updateShuffleBtn();
}
function cycleRepeat() {
  S.repeat = S.repeat === 'off' ? 'all' : S.repeat === 'all' ? 'one' : 'off';
  save('repeat'); updateRepeatBtn();
}

function audioFailed(t) {
  P.fails++;
  toast(`No se pudo reproducir «${t ? t.title : 'la canción'}»`);
  if (P.fails < Math.min(P.queue.length, 6)) setTimeout(() => next(true), 700);
  else { wantPlay(false); audio.pause(); }
}

audio.addEventListener('error', async () => {
  const t = getTrack(currentId());
  if (!t) return;
  // Canción de Tigris que aún no sonó: se prueba otra forma de llegar al archivo (Cloudflare → otra ruta → Tigris directo)
  if (t.remote && B2.stream && !P.started && P.sTries < 6) {
    P.sTries++;
    let src = '';
    if (!B2.confirmed && B2.mode < STREAM_MODES.length - 1) { B2.mode++; src = fileUrl(t.path); }
    else if (B2.confirmed && !P.sDirect && STREAM_MODES[B2.mode] !== 'direct') { P.sDirect = true; src = fileUrl(t.path, true); }   // el worker falló: solo esta canción va directa
    if (src) { audio.src = src; audio.play().catch(() => {}); return; }
  }
  if (t.remote && B2.stream && !B2.confirmed) B2.mode = 0;     // nada funcionó: la próxima vez se vuelve a empezar
  if (!P.tried && !t.remote && !t.local) {
    P.tried = true;
    const token = P.token;
    toast('Convirtiendo formato…');
    const out = await api.transcode(t.path);
    if (token !== P.token) return;
    if (out) { audio.src = fileUrl(out); audio.play().catch(() => {}); return; }
  }
  audioFailed(t);
});
audio.addEventListener('playing', () => {
  if (P.started) return;
  P.started = true;
  const t = getTrack(currentId());
  if (t && t.remote && B2.stream && !P.sDirect && STREAM_MODES[B2.mode] !== 'direct' && (!B2.confirmed || S.streamMode !== B2.mode)) {
    B2.confirmed = true; S.streamMode = B2.mode; save('streamMode');
  }
});
audio.addEventListener('ended', () => next(true));
audio.addEventListener('play', () => { document.body.classList.add('is-playing'); P.fails = 0; syncPlayState(); startRaf(); });
audio.addEventListener('pause', () => { document.body.classList.remove('is-playing'); syncPlayState(); saveQueueSoon(); if (window.Wrapped) window.Wrapped.persistNow(); });
audio.addEventListener('loadedmetadata', () => { updateTimes(); });
audio.addEventListener('durationchange', () => { updateTimes(); });
audio.addEventListener('timeupdate', () => {
  if (window.Wrapped) window.Wrapped.onTime();
  if (!P.counted && audio.duration && audio.currentTime >= Math.min(30, audio.duration / 2)) {
    P.counted = true;
    const id = currentId();
    if (id) { S.plays[id] = (S.plays[id] || 0) + 1; save('plays'); }
  }
});

function setVolumeFromSlider() {
  const v = Number($('#vol').value) / 100;
  S.volume = v; audio.volume = S.muted ? 0 : v * v;
  paintSlider($('#vol'), v * 100, 100); updateVolIcon(); save('volume');
}
function toggleMute() {
  S.muted = !S.muted; audio.volume = S.muted ? 0 : S.volume * S.volume; updateVolIcon(); save('muted');
}

// Cola guardada para continuar donde lo dejaste
// Android: deja lista la siguiente canción en el motor nativo para pasar a ella sin hueco y sin depender de la interfaz con la pantalla apagada
function preloadNextTrack() {
  if (!audio.preloadNext) return;
  let url = '';
  try {
    if (P.qi >= 0 && P.queue.length && S.repeat !== 'one') {
      let ni = P.qi + 1;
      if (ni >= P.queue.length) ni = S.repeat === 'all' ? 0 : -1;
      const t = ni >= 0 ? getTrack(P.queue[ni]) : null;
      if (t && !(!t.remote && !t.local && NEEDS_CONVERT.has(extOf(t.path)))) url = fileUrl(t.path);
    }
  } catch { url = ''; }
  audio.preloadNext(url);
}
const saveQueueSoon = debounce(() => {
  preloadNextTrack();
  if (P.qi < 0) return;
  const lo = Math.max(0, P.qi - 20);
  api.saveState({ queueSave: { ids: P.queue.slice(lo, P.qi + 400), qi: P.qi - lo, pos: audio.currentTime || 0, nextCount: P.nextCount } });
}, 1200);
setInterval(() => { if (isPlaying() && !window.__lfScreenOff) saveQueueSoon(); }, 8000);
addEventListener('beforeunload', () => { if (window.Wrapped) window.Wrapped.persistNow(); if (P.qi >= 0) { const lo = Math.max(0, P.qi - 20); api.saveState({ queueSave: { ids: P.queue.slice(lo, P.qi + 400), qi: P.qi - lo, pos: audio.currentTime || 0, nextCount: P.nextCount } }); } });

// ============================================================
//  Barra del reproductor
// ============================================================
function paintSlider(el, val, max) { el.style.setProperty('--pct', (max ? (val / max) * 100 : 0) + '%'); }
function updateTimes() {
  const dur = audio.duration && isFinite(audio.duration) ? audio.duration : (getTrack(currentId()) || {}).duration || 0;
  $('#tDur').textContent = fmtTime(dur);
  if (!P.seeking) {
    const cur = audio.currentTime || 0;
    $('#tCur').textContent = fmtTime(cur);
    const v = dur ? Math.min(1000, (cur / dur) * 1000) : 0;
    $('#seek').value = v; paintSlider($('#seek'), v, 1000);
  }
}
function syncPlayState() {
  const playing = isPlaying();
  setIcon($('#btnPlay'), playing ? 'pause' : 'play');
  $('#btnPlay').title = playing ? 'Pausar' : 'Reproducir';
  $$('.big-play').forEach((b) => { b.innerHTML = playing && (route.name === 'album' || route.name === 'artist' || route.name === 'playlist' || route.name === 'liked' || route.name === 'songs') && pageHasCurrent() ? ICON.pause : ICON.play; });
  syncCanvasPlayback();
  if (window.Social) window.Social.onPlayState();
}
function pageHasCurrent() { const id = currentId(); return !!(id && $(`#main .row[data-id="${id}"]`)); }
function updateShuffleBtn() { const b = $('#btnShuffle'); b.classList.toggle('on', S.shuffle); b.title = S.shuffle ? 'Desactivar aleatorio' : 'Activar aleatorio'; }
function updateRepeatBtn() {
  const b = $('#btnRepeat'); setIcon(b, S.repeat === 'one' ? 'repeat1' : 'repeat');
  b.classList.toggle('on', S.repeat !== 'off');
  b.title = S.repeat === 'off' ? 'Activar repetir' : S.repeat === 'all' ? 'Repetir una canción' : 'Desactivar repetir';
}
function updateVolIcon() {
  const v = S.muted ? 0 : S.volume;
  setIcon($('#btnMute'), v === 0 ? 'mute' : v < 0.5 ? 'volLow' : 'vol');
}

function renderPlayerLeft(t) {
  const el = $('#plLeft'); el.innerHTML = '';
  if (!t) return;
  const cov = coverEl(t.cover, '', t.album);
  cov.addEventListener('click', () => setPanel('now', true));
  el.append(cov, h('div', { class: 'info' },
    h('div', { class: 't', title: t.title, onClick: () => openAlbum(t.albumKey) }, t.title),
    h('div', { class: 'a' }, linkTo(t.artist, () => openArtist(t.artistKey)))),
  likeBtn(t.id, 'like-big'));
}

function onTrackChanged(t) {
  renderPlayerLeft(t);
  updateTimes();
  markPlayingRows();
  document.title = `${t.title} • ${t.artist}`;
  setMediaSession(t);
  refreshCanvas(false);
  loadLyricsFor(t);
  if (S.panel) renderPanel();
  if (fsOpen) renderFs();
  syncPlayState();
  renderSidebar();
}

function setMediaSession(t) {
  if (window.__lfNativeTrack) window.__lfNativeTrack(t);   // Android: notificación y pantalla bloqueada
  if (!('mediaSession' in navigator)) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: t.artist, album: t.album, artwork: t.cover ? [{ src: fileUrl(t.cover) }] : [] });
  } catch { /* ignorar */ }
}
function initMediaSession() {
  // Controles que usa el servicio nativo de Android (notificación, audífonos, pantalla bloqueada)
  window.__lfPlayer = {
    play: () => { if (P.qi < 0) togglePlay(); else { wantPlay(true); audio.play().catch(() => {}); } },
    pause: () => { wantPlay(false); audio.pause(); },
    recentPlay,
    next: () => next(false),
    prev: () => prev(),
    seek: (sec) => { if (Number.isFinite(sec)) audio.currentTime = sec; }
  };
  if (!('mediaSession' in navigator)) return;
  const set = (a, f) => { try { navigator.mediaSession.setActionHandler(a, f); } catch { /* no soportado */ } };
  set('play', () => { wantPlay(true); audio.play().catch(() => {}); });
  set('pause', () => { wantPlay(false); audio.pause(); });
  set('previoustrack', () => prev());
  set('nexttrack', () => next(false));
  set('seekto', (d) => { if (d.seekTime != null) audio.currentTime = d.seekTime; });
}

// Bucle de animación: progreso suave y letra sincronizada
let rafId = 0;
function startRaf() {
  if (rafId) return;
  // ~8 actualizaciones por segundo bastan para la barra y la letra (a 60 fps el teléfono gastaba batería y se sentía lento)
  let last = 0;
  const loop = (ts) => {
    if (!isPlaying()) { rafId = 0; return; }
    if (!document.hidden && !window.__lfScreenOff && ts - last >= (window.__lfLite ? 200 : 120)) { last = ts; updateTimes(); updateLyricsActive(); }
    rafId = requestAnimationFrame(loop);
  };
  rafId = requestAnimationFrame(loop);
}

// ============================================================
//  Canvas (videos decorativos)
// ============================================================
const cvVideo = h('video', { muted: true, loop: true, playsinline: true, preload: 'auto', disablepictureinpicture: true });
cvVideo.muted = true; cvVideo.loop = true;
let cvSrc = '';
let cvActive = false;
function refreshCanvas(force) {
  const t = getTrack(currentId());
  const path = t ? canvasOf(t) : '';
  const url = path ? fileUrl(path) : '';
  if (url !== cvSrc || force) {
    cvSrc = url; cvActive = false;
    if (url) { cvVideo.src = url; cvVideo.load(); } else { cvVideo.removeAttribute('src'); cvVideo.load(); }
  }
  if (S.panel === 'now' || fsOpen) { if (S.panel === 'now') renderPanel(); if (fsOpen) renderFs(); }
}
cvVideo.addEventListener('loadeddata', () => { cvActive = true; if ((S.panel === 'now' || fsOpen)) { if (S.panel === 'now') renderPanel(); if (fsOpen) renderFs(); } syncCanvasPlayback(); });
cvVideo.addEventListener('error', () => { if (cvSrc) { cvActive = false; cvSrc = ''; cvVideo.removeAttribute('src'); toast('No se pudo abrir el video del canvas'); if (S.panel === 'now') renderPanel(); if (fsOpen) renderFs(); } });
function syncCanvasPlayback() {
  if (!cvSrc || !cvVideo.isConnected) return;
  if (isPlaying() && !document.hidden && !window.__lfScreenOff) cvVideo.play().catch(() => {}); else cvVideo.pause();   // con la pantalla apagada el video NO se decodifica (le quitaba CPU al audio)
}
document.addEventListener('visibilitychange', () => { syncCanvasPlayback(); });
document.addEventListener('lf-screen', (ev) => {
  document.documentElement.classList.toggle('screen-off', !!(ev && ev.detail && !ev.detail.on));   // con la pantalla apagada se frenan las animaciones
  syncCanvasPlayback();
  if (ev && ev.detail && ev.detail.on) { try { updateTimes(); updateLyricsActive(); } catch { /* aún no hay pantalla */ } startRaf(); }
});
const canvasReady = () => !!(cvSrc && cvActive);

// ============================================================
//  Letras
// ============================================================
const L = { id: null, synced: null, plain: null, idx: -1, loading: false, inst: false, src: '', tr: null, trTok: 0 };
async function loadLyricsFor(t) {
  L.id = t.id; L.synced = null; L.plain = null; L.idx = -1; L.loading = false; L.inst = false; L.src = ''; L.tr = null; L.trTok++;
  const online = S.lrclib !== false;                       // letras en línea (LRCLIB)
  const own = t.lrcEdited || (t.remote ? !!t.lrc : !!(t.hasLyrics || t.path)); // letra propia (editada, .lrc al lado o dentro del archivo)
  if (!own && !online) { renderLyricBoxes(); return; }
  L.loading = online; renderLyricBoxes();
  try {
    const r = await api.getLyrics({
      id: t.id,
      ref: t.remote ? (t.lrc ? 'b2:' + t.lrc : '') : t.path,
      title: t.title, artist: t.artist, album: t.album, duration: t.duration || 0, online
    });
    if (L.id !== t.id) return;
    L.synced = r.synced; L.plain = r.plain; L.inst = !!r.instrumental; L.src = r.source || '';
  } catch { /* sin letra */ }
  if (L.id !== t.id) return;
  L.loading = false; L.idx = -1;
  renderLyricBoxes();
  updateLyricsActive(true);
  loadTranslation(false);
}
// Traducción al español: se muestra debajo de cada línea de la letra
async function loadTranslation(manual) {
  const tok = ++L.trTok, id = L.id;
  L.tr = null;
  if (!S.lyrTr || !hasLyrics() || !api.translateLyrics) { renderLyricBoxes(); updateLyricsActive(true); return; }
  const lines = L.synced ? L.synced.map((l) => l.text || '') : L.plain.split(/\r?\n/);
  try {
    const r = await api.translateLyrics({ lines });
    if (tok !== L.trTok || id !== L.id) return;
    if (r && r.same) { if (manual) toast('Esta letra ya está en español'); }
    else if (r && Array.isArray(r.lines) && r.lines.length === lines.length) { L.tr = r.lines; if (manual) toast('Letra traducida al español'); }
    else if (manual) toast('No se pudo traducir esta letra');
  } catch { if (tok === L.trTok && manual) toast('No se pudo traducir (revisa tu internet)'); }
  if (tok !== L.trTok || id !== L.id) return;
  renderLyricBoxes(); updateLyricsActive(true);
}
function toggleTranslate() {
  if (P.qi < 0 || !hasLyrics()) { toast('Esta canción no tiene letra para traducir'); return; }
  S.lyrTr = !S.lyrTr; save('lyrTr');
  $$('.tr-btn').forEach((b) => b.classList.toggle('on', !!S.lyrTr));
  if (S.lyrTr) toast('Traduciendo al español…');
  loadTranslation(true);
}
const trLine = (i) => (L.tr && L.tr[i] && L.tr[i].trim() ? h('span', { class: 'tr' }, L.tr[i]) : null);
function lyricsContent(box) {
  box.innerHTML = '';
  if (L.synced) {
    box.classList.remove('plain');
    L.synced.forEach((ln, i) => box.append(h('p', { 'data-i': i }, ln.text || '♪', trLine(i))));
  } else if (L.plain) {
    box.classList.add('plain');
    L.plain.split(/\r?\n/).forEach((ln, i) => box.append(h('p', null, ln || '\u00a0', trLine(i))));
  } else if (box.classList.contains('lyr-box')) {
    box.classList.add('plain');
    box.append(h('div', { class: 'lyr-empty' }, L.loading ? 'Buscando la letra…' : L.inst ? 'Instrumental ♪' : S.lrclib === false
      ? 'Sin letra. Guarda un .lrc con el mismo nombre de la canción o activa las letras en línea en Ajustes.'
      : 'No se encontró la letra de esta canción. Puedes guardar un .lrc con el mismo nombre (si tiene tiempos, se mueve sola).'));
  }
  if (L.src === 'lrclib' && (L.synced || L.plain) && box.classList.contains('lyr-box')) box.append(h('div', { class: 'lyr-credit' }, 'Letra de LRCLIB'));
}
const hasLyrics = () => !!(L.synced || L.plain);
function renderLyricBoxes() {
  $$('.lyr-box, .fs-lyr').forEach((b) => lyricsContent(b));
  if (fsOpen) $('#fs').classList.toggle('nolyr', !hasLyrics());
}
function updateLyricsActive(force) {
  if (!L.synced) return;
  const tt = audio.currentTime + 0.25;
  let lo = 0, hi2 = L.synced.length - 1, idx = -1;
  while (lo <= hi2) { const mid = (lo + hi2) >> 1; if (L.synced[mid].t <= tt) { idx = mid; lo = mid + 1; } else hi2 = mid - 1; }
  if (idx === L.idx && !force) return;
  L.idx = idx;
  $$('.lyr-box, .fs-lyr').forEach((box) => {
    const ps = box.children;
    for (let i = 0; i < ps.length; i++) { ps[i].classList.toggle('cur', i === idx); ps[i].classList.toggle('past', i < idx); ps[i].style.setProperty('--d', Math.min(5, Math.abs(i - idx))); }
    const p = ps[idx];
    if (p && box.clientHeight) box.scrollTo({ top: p.offsetTop - box.clientHeight / 2 + p.clientHeight / 2, behavior: force ? 'auto' : 'smooth' });
  });
}

// ============================================================
//  Panel derecho: En reproducción / Cola
// ============================================================
function setPanel(name, forceOpen) {
  S.panel = (S.panel === name && !forceOpen) ? null : name;
  save('panel');
  renderPanel();
}
function renderPanel() {
  const rp = $('#rightpanel');
  $('#btnNow').classList.toggle('on', S.panel === 'now');
  $('#btnQueue').classList.toggle('on', S.panel === 'queue');
  $('#btnLyrics').classList.toggle('on', S.panel === 'now' && hasLyrics());
  if (!S.panel) { rp.hidden = true; rp.innerHTML = ''; placeCanvas(); return; }
  rp.hidden = false;
  const keep = rp.scrollTop;
  rp.innerHTML = '';
  const t = getTrack(currentId());
  if (S.panel === 'queue') renderQueue(rp, t); else renderNow(rp, t);
  rp.scrollTop = keep;
  placeCanvas();
  renderLyricBoxes(); updateLyricsActive(true);
}
function panelHead(title) {
  return h('div', { class: 'rp-head' }, h('h3', null, title), h('button', { class: 'icon-btn', html: ICON.close, title: 'Cerrar', onClick: () => { S.panel = null; save('panel'); renderPanel(); } }));
}
function renderNow(rp, t) {
  const base = t && t.color;
  const top = vivid(base, 0.3) || '#3a3a3a';
  const card = vivid(base, 0.4, 0.45) || '#4a4a4a';
  const heroMode = !!(t && canvasReady());
  const mid = `color-mix(in srgb, ${top} 45%, #121212)`;
  const wrap = h('div', { class: 'rp' + (heroMode ? ' hero-mode' : ''), style: { '--hc': top, '--mid': mid, '--card': card, background: heroMode ? `linear-gradient(180deg, ${mid} 0%, #121212 100%)` : `linear-gradient(180deg, ${top} 0%, ${mid} 40%, #121212 85%)` } });
  const head = panelHead(t ? t.album : 'En reproducción');
  if (!t) { wrap.append(head, h('div', { class: 'empty-note' }, 'Elige una canción para empezar.')); rp.append(wrap); return; }
  const media = h('div', { class: 'rp-media' + (heroMode ? ' has-video' : ''), id: 'rpMedia' });
  if (!heroMode) media.append(coverEl(t.cover, '', t.album));
  const titleRow = h('div', { class: 'rp-title' }, h('div', { class: 't', onClick: () => openAlbum(t.albumKey) }, t.title), likeBtn(t.id, 'like-big'));
  const artRow = h('div', { class: 'rp-art' }, linkTo(t.artist, () => openArtist(t.artistKey)));
  if (heroMode) wrap.append(h('div', { class: 'rp-hero' }, media, head, h('div', { class: 'rp-grow' }), titleRow, artRow));
  else wrap.append(head, media, titleRow, artRow);
  const lyr = h('div', { class: 'lyr-box' });
  const lyrCard = h('div', { class: 'rp-card lyr-card' }, h('h4', null, 'Letra', h('span', { class: 'lyr-links' }, h('a', { class: 'tr-btn' + (S.lyrTr ? ' on' : ''), title: 'Traducir la letra al español', onClick: toggleTranslate }, 'Traducir'), h('a', { onClick: () => { if (window.LyricShare) window.LyricShare.open(); } }, 'Compartir'), h('a', { onClick: () => openFs() }, 'Ver grande'))), lyr);
  wrap.append(lyrCard);
  const fmt = [t.codec || t.container, t.bits ? t.bits + '-bit' : '', t.sampleRate ? (t.sampleRate / 1000).toFixed(t.sampleRate % 1000 ? 1 : 0) + ' kHz' : '', t.bitrate ? t.bitrate + ' kbps' : ''].filter(Boolean).join(' • ');
  const kv = [['Álbum', t.album], ['Artista', t.artist], t.year ? ['Año', t.year] : null, t.genre ? ['Género', t.genre] : null, ['Formato', (t.lossless ? 'Sin pérdida • ' : '') + fmt], ['Canvas', canvasOf(t) ? 'Sí' : S.canvasEnabled ? 'No (clic derecho → asignar)' : 'Desactivado']].filter(Boolean);
  wrap.append(h('div', { class: 'rp-card' }, h('h4', null, 'Información'), h('div', { class: 'kv' }, kv.map(([k, v]) => [h('div', { class: 'k' }, k), h('div', { class: 'v' }, String(v))]))));
  const nxt = getTrack(P.queue[P.qi + 1]);
  if (nxt) wrap.append(h('div', { class: 'rp-card' }, h('h4', null, 'Siguiente en la cola', h('a', { onClick: () => setPanel('queue', true) }, 'Abrir cola')),
    h('div', { class: 'qrow', style: { margin: '0 -8px' }, onClick: () => next(false) }, coverEl(nxt.cover, '', nxt.album), h('div', { class: 'qi' }, h('div', { class: 'qt' }, nxt.title), h('div', { class: 'qa' }, nxt.artist)))));
  rp.append(wrap);
}
function renderQueue(rp, t) {
  const wrap = h('div', { class: 'rp' }, panelHead('Cola'));
  if (!t) { wrap.append(h('div', { class: 'empty-note' }, 'La cola está vacía. Reproduce algo o agrega canciones con clic derecho → «Agregar a la cola».')); rp.append(wrap); return; }
  wrap.append(h('div', { class: 'q-sec' }, 'Reproduciendo'), qrow(t, P.qi, true));
  const rest = P.queue.slice(P.qi + 1);
  if (rest.length) {
    wrap.append(h('div', { class: 'q-sec' }, 'A continuación', h('a', { onClick: () => { P.queue.splice(P.qi + 1); P.nextCount = 0; renderPanel(); saveQueueSoon(); } }, 'Vaciar')));
    const MAX = 150;
    rest.slice(0, MAX).forEach((id, i) => { const tt = getTrack(id); if (tt) wrap.append(qrow(tt, P.qi + 1 + i, false)); });
    if (rest.length > MAX) wrap.append(h('div', { class: 'q-sec' }, `y ${rest.length - MAX} más…`));
  }
  rp.append(wrap);
}
function qrow(t, index, cur) {
  return h('div', { class: 'qrow', onClick: () => loadTrack(index, { autoplay: true }), onContextmenu: (e) => { e.preventDefault(); trackMenu(e.clientX, e.clientY, t, {}); } },
    coverEl(t.cover, '', t.album), h('div', { class: 'qi' }, h('div', { class: 'qt' + (cur ? ' playing' : ''), title: t.title }, t.title), h('div', { class: 'qa' }, t.artist)));
}
// El mismo <video> se mueve entre el panel y la pantalla completa
function placeCanvas() {
  const target = fsOpen ? $('#fsMedia') : (S.panel === 'now' ? $('#rpMedia') : null);
  if (target && canvasReady()) { target.innerHTML = ''; target.append(cvVideo); syncCanvasPlayback(); }
  else if (cvVideo.isConnected && !target) cvVideo.remove();
}

// ============================================================
//  Pantalla completa (canvas grande + letra)
// ============================================================
let fsOpen = false;
function openFs() { if (P.qi < 0) { toast('Reproduce una canción primero'); return; } fsOpen = true; $('#fs').hidden = false; renderFs(); }
function closeFs() { fsOpen = false; $('#fs').hidden = true; $('#fs').innerHTML = ''; if (S.panel) renderPanel(); else placeCanvas(); }
function renderFs() {
  const t = getTrack(currentId());
  const fs = $('#fs');
  if (!t) { closeFs(); return; }
  fs.innerHTML = '';
  const media = h('div', { class: 'fs-media' + (canvasReady() ? '' : ' square'), id: 'fsMedia' });
  if (!canvasReady()) media.append(coverEl(t.cover, '', t.album));
  fs.style.setProperty('--fsc', vivid(t.color, 0.3) || '#222');
  fs.append(h('div', { class: 'fs-bg', style: t.cover ? { backgroundImage: `url("${fileUrl(t.cover)}")` } : { background: t.color || '#222' } }), h('div', { class: 'fs-shade' }),
    h('button', { class: 'fs-close', html: ICON.close, title: 'Cerrar (Esc)', onClick: closeFs }),
    h('button', { class: 'fs-tr tr-btn' + (S.lyrTr ? ' on' : ''), title: 'Traducir la letra al español', onClick: toggleTranslate }, 'ES'),
    h('button', { class: 'fs-share', html: ICON.send, title: 'Compartir letra', onClick: () => { if (window.LyricShare) window.LyricShare.open(); } }),
    h('div', { class: 'fs-in' },
      h('div', { class: 'fs-left' }, media, h('div', { class: 'fs-meta' }, h('div', { class: 't' }, t.title), h('div', { class: 'a' }, t.artist))),
      h('div', { class: 'fs-right' }, h('div', { class: 'fs-lyr' }))));
  fs.classList.toggle('nolyr', !hasLyrics());
  placeCanvas(); renderLyricBoxes(); updateLyricsActive(true);
}

// ============================================================
//  Ajustes
// ============================================================
function openSettings() {
  const body = h('div');
  const render = () => {
    body.innerHTML = '';
    body.append(h('div', { class: 'sec-t' }, 'Carpetas de música'));
    if (!S.folders.length) body.append(h('div', { style: { color: '#b3b3b3', marginBottom: '10px' } }, 'Aún no agregaste carpetas.'));
    S.folders.forEach((f) => body.append(h('div', { class: 'frow' }, h('div', { class: 'fp' }, f),
      h('button', { class: 'icon-btn', html: ICON.close, title: 'Quitar carpeta', onClick: async () => { S.folders = await api.removeFolder(f); render(); } }))));
    body.append(h('div', { style: { display: 'flex', gap: '10px', marginTop: '6px', flexWrap: 'wrap' } },
      api.localAddSongs ? h('button', { class: 'btn green sm', html: ICON.plus + '<span>Añadir canciones del teléfono</span>', onClick: addLocalSongs }) : null,
      h('button', { class: 'btn green sm', html: ICON.plus + '<span>Agregar carpeta</span>', onClick: async () => { S.folders = await api.addFolders(); render(); } }),
      h('button', { class: 'btn ghost sm', html: ICON.refresh + '<span>Volver a leer</span>', onClick: () => { api.rescan(); toast('Leyendo tu música…'); } })));
    // ----- Sonido -----
    body.append(h('div', { class: 'sec-t', style: { marginTop: '18px' } }, 'Sonido'), h('button', { class: 'btn green sm', html: '<span>Ecualizador</span>', onClick: () => { $('#modalRoot').innerHTML = ''; window.LFEQ && window.LFEQ.open(); } }));
    // ----- Tigris -----
    body.append(h('div', { class: 'sec-t', style: { marginTop: '18px' } }, 'Música en Tigris'));
    const bv = S.b2 || {};
    const fId = h('input', { class: 'field', type: 'text', value: bv.keyId || '', placeholder: 'Access Key ID', spellcheck: 'false', autocomplete: 'off' });
    const fKey = h('input', { class: 'field', type: 'password', value: '', placeholder: bv.hasKey ? 'Secret Access Key (ya guardado; déjalo vacío para conservarlo)' : 'Secret Access Key', spellcheck: 'false', autocomplete: 'off' });
    const fBucket = h('input', { class: 'field', type: 'text', value: bv.bucket || '', placeholder: 'Nombre del bucket', spellcheck: 'false' });
    const fPrefix = h('input', { class: 'field', type: 'text', value: bv.prefix || '', placeholder: 'Carpeta de música dentro del bucket (opcional, ej. Musica)', spellcheck: 'false' });
    const fCanvas = h('input', { class: 'field', type: 'text', value: bv.canvasPrefix || '', placeholder: 'Carpeta de canvas (opcional, ej. canvas)', spellcheck: 'false' });
    const fStream = h('input', { class: 'field', type: 'text', value: bv.streamCustom || '', placeholder: 'Servidor de streaming Cloudflare (vacío = el de LocalFy; «off» = usar solo Tigris)', spellcheck: 'false' });
    const status = h('div', { class: 'sd', style: { margin: '8px 0 2px', minHeight: '16px' } }, bv.enabled ? (bv.error ? 'Error: ' + bv.error : 'Tigris conectado. Se sincroniza al abrir LocalFy.' + (bv.stream ? ' Streaming por Cloudflare' + (B2.confirmed ? ' (funcionando).' : ' (se comprueba al reproducir).') : ' Streaming directo de Tigris (el bucket debe ser público) o por Cloudflare.')) : 'Sin conectar.');
    [fId, fKey, fBucket, fPrefix, fCanvas, fStream].forEach((f) => { f.style.marginBottom = '8px'; f.style.userSelect = 'text'; });
    const cfgNow = () => ({ keyId: fId.value, appKey: fKey.value, bucket: fBucket.value, prefix: fPrefix.value, canvasPrefix: fCanvas.value, streamBase: fStream.value });
    body.append(fId, fKey, fBucket, fPrefix, fCanvas, fStream, status, h('div', { style: { display: 'flex', gap: '10px', flexWrap: 'wrap', marginTop: '4px' } },
      h('button', { class: 'btn green sm', html: ICON.refresh + '<span>Guardar y sincronizar</span>', onClick: async () => {
        applyB2Cfg(await api.setB2(cfgNow()));
        status.textContent = 'Guardado. Leyendo tu música de Tigris…'; toast('Sincronizando con Tigris…');
      } }),
      h('button', { class: 'btn ghost sm', onClick: async () => {
        applyB2Cfg(await api.setB2(cfgNow()));
        status.textContent = 'Probando…'; const r = await api.testB2(); status.textContent = r.message;
      } }, h('span', null, 'Probar conexión')),
      h('button', { class: 'btn ghost sm', onClick: async () => { applyB2Cfg(await api.clearB2()); render(); toast('Tigris desconectado'); } }, h('span', null, 'Desconectar'))));
    body.append(h('div', { class: 'tip' }, h('b', null, 'Cómo ordenar tu bucket'), h('br'),
      'Usa una clave de solo lectura (listFiles + readFiles) limitada a ese bucket.', h('br'),
      h('code', null, 'Artista/Álbum/01 - Canción.mp3'), h('br'),
      h('code', null, '01 - Canción.lrc'), ' → letra propia (si no hay, LocalFy la busca en LRCLIB)', h('br'),
      h('code', null, 'cover.jpg'), ' → portada del álbum', h('br'),
      h('b', null, 'Canvas fácil:'), ' sube los videos a una carpeta llamada ', h('code', null, 'canvas'), ' con el nombre de la canción (', h('code', null, 'Canción.mp4'), '), o ponle ', h('code', null, 'canvas.mp4'), ' al álbum. También: clic derecho en una canción → «Escribir ruta de canvas (Tigris)».'));
    body.append(h('div', { class: 'sec-t', style: { marginTop: '18px' } }, 'Descargas (sin internet)'));
    const dlBox = h('div', { class: 'sd', style: { margin: '8px 0 2px', minHeight: '16px' } }, '');
    const dlShow = () => {
      const n = Object.keys(DL.map).length;
      dlBox.textContent = n ? `${n} ${n === 1 ? 'canción descargada' : 'canciones descargadas'} (${dlMB(DL.size)}). Suenan sin internet y no gastan el servidor.` : 'Aún no descargaste canciones. Clic derecho en una canción, álbum o playlist → «Descargar para escuchar sin internet».';
    };
    dlShow();
    body.append(dlBox, h('div', { style: { display: 'flex', gap: '8px', marginTop: '6px' } }, h('button', { class: 'btn ghost sm', onClick: async () => { await api.dlClear(); await dlInit(); dlShow(); toast('Descargas borradas'); } }, h('span', null, 'Borrar todas las descargas'))));
    const swL = h('div', { class: 'switch' + (S.lrclib !== false ? ' on' : ''), onClick: () => { S.lrclib = S.lrclib === false; save('lrclib'); if (getTrack(currentId())) loadLyricsFor(getTrack(currentId())); render(); } });
    body.append(h('div', { class: 'swrow' }, h('div', null, h('div', null, 'Buscar letras en línea (LRCLIB)'), h('div', { class: 'sd' }, 'Si una canción no trae letra, se descarga con tiempos desde lrclib.net y se guarda en tu PC')), swL));
    const stI = h('div', { class: 'sd', style: { marginTop: '4px' } }, '');
    const showDeezer = () => api.deezerStatus().then((r) => {
      if (!stI.isConnected) return;
      const mins = Math.max(1, Math.ceil((r.pending * 0.9) / 60));
      stI.textContent = !r.on ? 'Apagado' : `Completadas: ${r.found} • Fotos de artistas: ${r.photos || 0} • Sin resultado: ${r.missing} • Pendientes: ${r.pending}` + (r.pending ? ` (≈ ${mins} min, poco a poco)` : '');
    }).catch(() => {});
    const swI = h('div', { class: 'switch' + (S.deezer !== false ? ' on' : ''), onClick: async () => {
      S.deezer = S.deezer === false; save('deezer'); S.catalog = {};
      await api.deezerEnable(S.deezer); toast(S.deezer ? 'Deezer activado: se completarán los datos que falten' : 'Deezer apagado'); render(); rerender(true);
    } });
    body.append(h('div', { class: 'swrow' }, h('div', null, h('div', null, 'Completar datos con Deezer'),
      h('div', { class: 'sd' }, 'Rellena lo que falte: artista, álbum, artista del álbum, número de pista, género, año y portada (nunca cambia lo que ya tienen tus archivos), pone la foto de cada artista y muestra lanzamientos en sus perfiles. Se guarda en el teléfono y va poco a poco.'), stI), swI));
    showDeezer();
    // Reintentar lo «sin resultado» ahora mismo (sin esperar los 7 días)
    const btnRetry = h('button', { class: 'btn ghost sm', style: { marginTop: '8px' }, onClick: async () => {
      if (S.deezer === false) { toast('Activa «Completar datos con Deezer» primero'); return; }
      btnRetry.disabled = true;
      try {
        const r = await api.deezerRetry();
        S.catalog = {};
        toast(r && r.cleared ? `Buscando de nuevo ${r.cleared} sin resultado…` : 'No había nada sin resultado');
      } catch { toast('No se pudo reintentar'); }
      btnRetry.disabled = false;
      showDeezer(); setTimeout(showDeezer, 4000); setTimeout(showDeezer, 12000);
    } }, h('span', null, 'Reintentar los «Sin resultado»'));
    body.append(h('div', { style: { display: 'flex', gap: '8px' } }, btnRetry));
    const sw = h('div', { class: 'switch' + (S.canvasEnabled ? ' on' : ''), onClick: () => { S.canvasEnabled = !S.canvasEnabled; save('canvasEnabled'); refreshCanvas(true); refreshRows(); render(); } });
    body.append(h('div', { class: 'swrow' }, h('div', null, h('div', null, 'Mostrar canvas (videos)'), h('div', { class: 'sd' }, 'Los videos que decoran cada canción')), sw));
    body.append(h('div', { class: 'tip' }, h('b', null, 'Cómo agregar un canvas'), h('br'),
      '1) Un video con el mismo nombre que la canción: ', h('code', null, 'cancion.mp3'), ' + ', h('code', null, 'cancion.mp4'), h('br'),
      '2) Un video ', h('code', null, 'canvas.mp4'), ' en la carpeta del álbum (sirve para todas sus canciones).', h('br'),
      '3) Menú ⋯ de una canción → «Canvas del teléfono…»: el video se copia al teléfono y se queda solo en este aparato (no se sube a ningún servidor). Formatos: mp4, webm, m4v, mov.')); 
    body.append(h('div', { class: 'sec-t', style: { marginTop: '18px' } }, 'Pantalla y efectos'));
    const swK = h('div', { class: 'switch' + (S.keepAwake !== false ? ' on' : ''), onClick: () => { S.keepAwake = S.keepAwake === false; save('keepAwake'); applyDisplayPrefs(); toast(S.keepAwake ? 'La pantalla no se apagará mientras uses LocalFy' : 'La pantalla se apaga como siempre'); render(); } });
    body.append(h('div', { class: 'swrow' }, h('div', null, h('div', null, 'Mantener la pantalla encendida'), h('div', { class: 'sd' }, 'Dentro de LocalFy la pantalla no se apaga sola (gasta más batería). Al salir de la app vuelve a su tiempo normal; la música sigue sonando.')), swK));
    const swF = h('div', { class: 'switch' + (S.fx !== false ? ' on' : ''), onClick: () => { S.fx = S.fx === false; save('fx'); applyDisplayPrefs(); render(); } });
    body.append(h('div', { class: 'swrow' }, h('div', null, h('div', null, 'Efectos visuales'), h('div', { class: 'sd' }, 'Luces de color que se mueven suave en «En reproducción» y en pantalla completa, y animaciones al tocar. Apágalo si tu teléfono va justo.')), swF));
    // ----- Ambientación por temporada: botón para activar/desactivar + elegir época -----
    body.append(h('div', { class: 'sec-t', style: { marginTop: '18px' } }, 'Ambientación de temporada'));
    const swS = h('div', { class: 'switch' + (S.season !== false ? ' on' : ''), onClick: () => {
      S.season = S.season === false; save('season');
      if (window.Seasons) window.Seasons.apply({ toast: S.season !== false });
      if (S.season === false) toast('Ambientación desactivada');
      render();
    } });
    const seasonNow = window.Seasons ? window.Seasons.current() || window.Seasons.autoKey() : '';
    body.append(h('div', { class: 'swrow' }, h('div', null, h('div', null, 'Ambientación según la época' + (S.season !== false && seasonNow ? ' · ' + window.Seasons.name(seasonNow) : '')),
      h('div', { class: 'sd' }, 'Cada mes la app cambia de color y caen detalles de la temporada: Navidad en diciembre, verano en enero, mes del amor en febrero, primavera en marzo y abril, mes de la madre en mayo, orgullo en junio, amistad en julio, Fiestas Agostinas en agosto, independencia en septiembre, Halloween en octubre y mes de los difuntos en noviembre.')), swS));
    if (S.season !== false && window.Seasons) {
      const selS = h('select', { class: 'field', onChange: (e) => { S.seasonPick = e.target.value; save('seasonPick'); window.Seasons.apply({ toast: true }); render(); } },
        h('option', { value: '', selected: !S.seasonPick }, 'Automática (según el mes)'),
        window.Seasons.list().map((x) => h('option', { value: x.key, selected: S.seasonPick === x.key }, x.emoji + ' ' + x.month + ' · ' + x.name)));
      body.append(h('div', { class: 'swrow' }, h('div', null, h('div', null, 'Época'), h('div', { class: 'sd' }, 'Déjala en automática para que cambie sola cada mes, o prueba cualquiera de las otras.')), selS));
    }
    if (api.messageWatch) {   // solo en Android
      body.append(h('div', { class: 'sec-t', style: { marginTop: '18px' } }, 'Mensajes de amigos'));
      const swM = h('div', { class: 'switch' + (S.msgNotif !== false ? ' on' : ''), onClick: () => {
        S.msgNotif = S.msgNotif === false; save('msgNotif');
        if (window.Social && window.Social.syncNotif) window.Social.syncNotif();
        toast(S.msgNotif ? 'Te avisaremos cuando te escriban' : 'Ya no recibirás avisos de mensajes');
        render();
      } });
      body.append(h('div', { class: 'swrow' }, h('div', null, h('div', null, 'Avisarme cuando me escriban'), h('div', { class: 'sd' }, 'Llega una notificación al teléfono con cada mensaje de tus amigos, incluso con LocalFy cerrada. Para eso Android muestra una notificación pequeña y silenciosa («Atenta a tus mensajes»).')), swM));
    }
    if (api.bgStatus) {   // solo en Android
      body.append(h('div', { class: 'sec-t', style: { marginTop: '18px' } }, 'Música con la pantalla apagada'));
      const stB = h('div', { class: 'sd', style: { margin: '4px 0 8px' } }, 'Comprobando…');
      let brand = '';
      const showB = () => api.bgStatus().then((r) => {
        brand = r.brand || '';
        if (!stB.isConnected) return;
        stB.textContent = r.ignoring ? 'Listo: LocalFy está excluida del ahorro de batería.' : 'El ahorro de batería de tu teléfono puede cortar la música al apagar la pantalla.';
      }).catch(() => {});
      body.append(stB, h('button', { class: 'btn green sm', onClick: async () => { await api.bgRequest(); setTimeout(showB, 1500); } }, h('span', null, 'Permitir en segundo plano')));
      body.append(h('div', { class: 'tip' }, h('b', null, 'Si la música se corta con la pantalla apagada'), h('br'),
        'Xiaomi / Redmi / POCO: Ajustes ▸ Apps ▸ LocalFy ▸ Ahorro de batería ▸ «Sin restricciones», y activa «Inicio automático».', h('br'),
        'Samsung: Batería ▸ Límites de uso en segundo plano ▸ quita LocalFy de «Apps en suspensión».', h('br'),
        'Huawei / Honor: Batería ▸ Inicio de aplicaciones ▸ LocalFy ▸ «Administrar manualmente» y activa todo.', h('br'),
        'OPPO / Realme / OnePlus / Vivo: permite «Actividad en segundo plano» e «Inicio automático» para LocalFy.', h('br'),
        'Más marcas: ', h('a', { href: '#', onClick: (e) => { e.preventDefault(); api.openUrl('https://dontkillmyapp.com'); } }, 'dontkillmyapp.com')));
      showB();
    }
    body.append(h('div', { class: 'sec-t', style: { marginTop: '18px' } }, 'Atajos de teclado'));
    const keys = [['Espacio', 'Reproducir / pausar'], ['Ctrl + ← / →', 'Anterior / siguiente'], ['← / →', 'Retroceder / adelantar 5 s'], ['Ctrl + ↑ / ↓', 'Volumen'], ['M', 'Silenciar'], ['Ctrl + S / Ctrl + R', 'Aleatorio / repetir'], ['L', 'Me gusta'], ['Ctrl + F', 'Buscar'], ['F11', 'Pantalla completa']];
    body.append(h('div', { class: 'kv', style: { gridTemplateColumns: '150px 1fr' } }, keys.map(([k, v]) => [h('div', { class: 'k' }, k), h('div', { class: 'v' }, v)])));
  };
  render();
  openModal({ title: 'Ajustes', body, actions: [{ label: 'Listo', primary: true }] });
}

// ============================================================
//  Arranque
// ============================================================
function addTemp(tracks) {
  for (const t of tracks) {
    t._s = norm(t.title + ' ' + t.artist + ' ' + t.album);
    t.albumKey = t.albumKey || '¦' + norm(t.album);
    t.artistKey = norm(primaryArtist(t.artist));
    S.temp.set(t.id, t);
  }
}

function restoreQueue(q) {
  if (S.restored || !q || !q.ids || !q.ids.length || !hasLibrary()) return;
  S.restored = true;
  const cur = q.ids[q.qi];
  const ids = q.ids.filter((id) => getTrack(id));
  if (!ids.length) return;
  let qi = ids.indexOf(cur); if (qi < 0) qi = 0;
  P.queue = ids; P.orig = ids.slice(); P.qi = qi; P.nextCount = q.nextCount || 0;
  loadTrack(qi, { autoplay: false, position: q.pos || 0 });
}

function applyB2Cfg(d) {
  S.b2 = d || { keyId: '', hasKey: false, bucket: '', enabled: false };
  B2.base = S.b2.base || ''; B2.token = S.b2.token || ''; B2.share = S.b2.share || '';
  B2.bucket = S.b2.bucket || ''; B2.stream = S.b2.stream || '';
  // Si cambió el servidor de streaming, se vuelve a buscar la forma que funciona
  if (S.streamFor !== B2.stream) { S.streamFor = B2.stream; S.streamMode = -1; save('streamMode', 'streamFor'); B2.mode = 0; B2.confirmed = false; }
  else if (B2.stream && S.streamMode >= 0 && S.streamMode < STREAM_MODES.length - 1) { B2.mode = S.streamMode; B2.confirmed = true; }
}

// Cambia los identificadores viejos (Google Drive) por los nuevos (Tigris) en todo lo guardado
const isUnknownAlbum = (a) => !a || /desconocid|unknown/i.test(a);
const refreshAfterMeta = debounce(() => { buildIndex(); softRerender(); if (P.qi >= 0) markPlayingRows(); }, 3000);
// Deezer va completando datos en segundo plano: aquí solo se rellenan los huecos de cada canción (y se adjunta la foto del artista)
function applyMeta(list) {
  let changed = false;
  for (const it of list || []) {
    const t = it && getTrack(it.id), m = it && it.meta;
    if (!t || !m) continue;
    let c = false;
    if (!t.genre && m.genre) { t.genre = m.genre; c = true; }
    if (!t.year && m.year) { t.year = m.year; c = true; }
    if (isUnknownAlbum(t.album) && m.album) { t.album = m.album; c = true; }
    if ((!t.artist || /^(artista desconocido|unknown artist)$/i.test(t.artist)) && m.artist) { t.artist = m.artist; c = true; }
    if (!t.albumArtist && m.albumArtist && (isUnknownAlbum(t.album) || norm(m.album) === norm(t.album) || !m.album)) { t.albumArtist = m.albumArtist; c = true; }
    if (!t.track && m.track) { t.track = m.track; if (m.disc > 1) t.disc = m.disc; c = true; }
    if (m.apic && t.apic !== m.apic) { t.apic = m.apic; t.apicc = m.apicc || ''; c = true; }
    if (t._co === '' && m.cover) { t._co = m.cover; t._cc = m.color || ''; }
    if (!t.cover && m.cover) { t.cover = m.cover; t.color = m.color || t.color || ''; c = true; }
    if (c) { t._s = norm(t.title + ' ' + t.artist + ' ' + t.album); t.artistKey = norm(primaryArtist(t.artist)); changed = true; }
  }
  if (changed) refreshAfterMeta();
}

function remapIds(map) {
  if (!map || !Object.keys(map).length) return false;
  const m = (id) => map[id] || id;
  const mapKeys = (o) => { const r = {}; for (const k of Object.keys(o || {})) r[m(k)] = o[k]; return r; };
  let n = 0;
  for (const id of S.likes) if (map[id]) n++;
  S.likes = [...new Set(S.likes.map(m))];
  S.likeSet = new Set(S.likes);
  applyDisplayPrefs();
  for (const p of S.playlists) { p.ids = [...new Set((p.ids || []).map(m))]; }
  S.recents = [...new Set(S.recents.map(m))];
  S.plays = mapKeys(S.plays); S.logMeta = mapKeys(S.logMeta); S.firstSeen = mapKeys(S.firstSeen);
  for (const e of S.log) if (Array.isArray(e) && map[e[1]]) { e[1] = map[e[1]]; n++; }
  save('likes', 'playlists', 'recents', 'plays', 'log', 'logMeta', 'firstSeen');
  if (window.Wrapped) window.Wrapped.persistNow();
  return n > 0 || Object.keys(map).length > 0;
}

function initUI() {
  const icons = { '#logo': 'songs', '#btnBack': 'back', '#btnFwd': 'fwd', '#btnHome': 'home', '#searchIcon': 'search', '#searchClear': 'close', '#btnSettings': 'gear', '#btnProfile': 'artist', '#btnFilters': 'filter',
    '#libIcon': 'library', '#btnNewPl': 'plus', '#btnAddFolder': 'folder', '#btnShuffle': 'shuffle', '#btnPrev': 'prev', '#btnPlay': 'play', '#btnNext': 'next',
    '#btnNow': 'pip', '#btnLyrics': 'mic', '#btnQueue': 'queue', '#btnFs': 'full' };
  for (const [sel, name] of Object.entries(icons)) setIcon($(sel), name);
  renderNav();
  $('#btnBack').onclick = () => go(-1);
  $('#btnFwd').onclick = () => go(1);
  $('#btnHome').onclick = () => { $('#search').value = ''; $('#searchClear').hidden = true; navigate('home'); };
  $('#btnSettings').onclick = openSettings;
  $('#btnFilters').onclick = () => { navigate('search', $('#search').value.trim()); };
  $('#btnNewPl').onclick = () => newPlaylistWith([]);
  $('#btnAddFolder').onclick = async () => { S.folders = await api.addFolders(); };
  $('#btnShuffle').onclick = toggleShuffle;
  $('#btnPrev').onclick = prev;
  $('#btnPlay').onclick = togglePlay;
  $('#btnNext').onclick = () => next(false);
  $('#btnRepeat').onclick = cycleRepeat;
  $('#btnNow').onclick = () => setPanel('now');
  $('#btnQueue').onclick = () => setPanel('queue');
  $('#btnLyrics').onclick = () => { if (P.qi < 0) { toast('Reproduce una canción primero'); return; } if (hasLyrics()) openFs(); else toast('Esta canción no tiene letra (guarda un archivo .lrc con su mismo nombre)'); };
  $('#btnFs').onclick = () => (fsOpen ? closeFs() : openFs());
  $('#btnMute').onclick = toggleMute;
  $('#vol').addEventListener('input', () => { if (S.muted) { S.muted = false; save('muted'); } setVolumeFromSlider(); });

  const seek = $('#seek');
  seek.addEventListener('pointerdown', () => { P.seeking = true; });
  seek.addEventListener('input', () => {
    P.seeking = true;
    const dur = audio.duration || 0;
    $('#tCur').textContent = fmtTime((seek.value / 1000) * dur); paintSlider(seek, seek.value, 1000);
  });
  seek.addEventListener('change', () => {
    const dur = audio.duration || 0;
    if (dur) audio.currentTime = (seek.value / 1000) * dur;
    P.seeking = false; updateTimes();
  });

  const search = $('#search');
  const doSearch = debounce((q) => {
    if (route.name === 'search') { route.arg = q; hist[hi].arg = q; rerender(false); }
    else if (q) navigate('search', q);
  }, 140);
  search.addEventListener('input', () => { $('#searchClear').hidden = !search.value; doSearch(search.value); });
  search.addEventListener('keydown', (e) => { if (e.key === 'Escape') { search.value = ''; $('#searchClear').hidden = true; doSearch(''); search.blur(); } });
  $('#searchClear').onclick = () => { search.value = ''; $('#searchClear').hidden = true; doSearch(''); search.focus(); };

  document.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && b.id !== 'vol') b.blur(); });
  addEventListener('contextmenu', (e) => e.preventDefault());

  addEventListener('keydown', (e) => {
    const tag = (e.target.tagName || '').toLowerCase();
    const typing = tag === 'input' && e.target.type === 'text' || tag === 'textarea';
    if (e.key === 'Escape') { if (fsOpen) closeFs(); else if ($('#modalRoot').firstChild) $('#modalRoot').innerHTML = ''; else closeMenu(); return; }
    if (e.ctrlKey && e.key.toLowerCase() === 'f') { e.preventDefault(); search.focus(); search.select(); return; }
    if (typing || $('#modalRoot').firstChild) return;
    const k = e.key.toLowerCase();
    if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
    else if (e.ctrlKey && e.key === 'ArrowRight') { e.preventDefault(); next(false); }
    else if (e.ctrlKey && e.key === 'ArrowLeft') { e.preventDefault(); prev(); }
    else if (e.ctrlKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); const v = Math.max(0, Math.min(100, Number($('#vol').value) + (e.key === 'ArrowUp' ? 5 : -5))); $('#vol').value = v; if (S.muted) { S.muted = false; save('muted'); } setVolumeFromSlider(); }
    else if (e.key === 'ArrowRight') { audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + 5); }
    else if (e.key === 'ArrowLeft') { audio.currentTime = Math.max(0, audio.currentTime - 5); }
    else if (k === 'm' && !e.ctrlKey) toggleMute();
    else if (k === 's' && e.ctrlKey) { e.preventDefault(); toggleShuffle(); }
    else if (k === 'r' && e.ctrlKey) { e.preventDefault(); cycleRepeat(); }
    else if (k === 'l' && !e.ctrlKey) { const id = currentId(); if (id) toggleLike(id); }
  });

  // Arrastrar y soltar carpetas o canciones
  let depth = 0;
  const hasFiles = (e) => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
  addEventListener('dragenter', (e) => { if (hasFiles(e)) { e.preventDefault(); depth++; $('#dropzone').hidden = false; } });
  addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
  addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) $('#dropzone').hidden = true; });
  addEventListener('drop', async (e) => {
    e.preventDefault(); depth = 0; $('#dropzone').hidden = true;
    const paths = [...(e.dataTransfer ? e.dataTransfer.files : [])].map((f) => api.pathForFile(f)).filter(Boolean);
    if (!paths.length) return;
    const r = await api.dropped(paths);
    if (r.addedFolders) toast('Carpeta agregada. Leyendo tu música…');
    if (r.tracks && r.tracks.length) { addTemp(r.tracks); playTracks(r.tracks, 0); }
    else if (!r.addedFolders) toast('No se encontraron canciones compatibles');
  });
}

// Pantalla siempre encendida dentro de la app + efectos visuales (se pueden apagar en Ajustes)
function applyDisplayPrefs() {
  try { if (api.keepAwake) api.keepAwake(S.keepAwake !== false); } catch { /* sin plugin */ }
  document.body.classList.toggle('fx-off', S.fx === false);
  try { if (window.Seasons) window.Seasons.apply(); } catch { /* sin ambientación */ }
}
document.addEventListener('visibilitychange', () => document.documentElement.classList.toggle('screen-off', document.hidden));

async function boot() {
  initUI();
  const st = (await api.getState()) || {};
  for (const k of PERSIST) if (st[k] !== undefined && st[k] !== null) S[k] = st[k];
  if (st.deezer === undefined && st.itunes === false) S.deezer = false;     // venía de una versión con iTunes apagado: se respeta
  S.panel = st.panel === undefined ? (innerWidth >= 1280 ? 'now' : null) : st.panel;
  S.likeSet = new Set(S.likes);
  if (window.Wrapped) window.Wrapped.migrate();
  $('#vol').value = Math.round(S.volume * 100);
  paintSlider($('#vol'), S.volume * 100, 100);
  audio.volume = S.muted ? 0 : S.volume * S.volume;
  updateShuffleBtn(); updateRepeatBtn(); updateVolIcon(); updateTimes();
  initMediaSession();

  api.onProgress((p) => { S.scan = p; renderScan(); });
  api.onLibrary(({ tracks, folders, partial, driveError }) => {
    setLibrary(tracks, folders);
    if (driveError) toast('Tigris: ' + driveError);
    if (S.pendingSong) resolveSharedSong(!partial && !driveError);
    if (!partial) { restoreQueue(st.queueSave); if (window.Wrapped) window.Wrapped.check(); S.libReady = !driveError; if (S.libReady && window.Profile) window.Profile.playlistsChanged(); }
    softRerender();
    if (P.qi >= 0) { markPlayingRows(); }
  });
  api.onMeta((list) => applyMeta(list));
  api.onB2Auth((a) => { if (a) { B2.base = a.base || B2.base; B2.token = a.token || B2.token; if (a.stream !== undefined) B2.stream = a.stream || B2.stream; if (a.share !== undefined) B2.share = a.share || B2.share; } });
  api.onIdMap((map) => { if (remapIds(map)) toast('Tus me gusta, playlists e historial se pasaron a Tigris'); api.idMapDone(); });
  api.onOpenTracks((tracks) => { if (tracks && tracks.length) { addTemp(tracks); playTracks(tracks, 0); } });

  const lib = await api.getLibrary();
  applyB2Cfg(lib.b2);
  await dlInit();
  setLibrary(lib.tracks, lib.folders);
  rerender(false);
  renderPanel();
  restoreQueue(st.queueSave);
  if (window.Wrapped) window.Wrapped.init();
  if (window.WeekStats) window.WeekStats.init();
  if (window.Social) window.Social.init();
  if (window.CloudSync) window.CloudSync.init();
  if (window.Profile) window.Profile.init();
  const launch = await api.launchFiles();
  if (launch && launch.length) { addTemp(launch); playTracks(launch, 0); }
}
boot();
