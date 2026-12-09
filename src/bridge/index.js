// LocalFy Android · puente entre la interfaz y el teléfono.
// Reemplaza al «preload.js» de la versión de PC: expone el mismo objeto window.localfy.
// SESIÓN 1: datos propios del celular (me gusta, playlists, ajustes, historial) y diseño.
// SESIÓN 2: Tigris (sesión, biblioteca, portadas, letras del bucket) y música por internet.
// SESIÓN 3: notificación con controles, pantalla bloqueada, audífonos, llamadas y segundo plano.
// SESIÓN 4: amigos y chat (Firebase), perfil, letras en línea (LRCLIB), datos de Deezer y edición de canciones.
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { StatusBar, Style } from '@capacitor/status-bar';
import { SplashScreen } from '@capacitor/splash-screen';
import { kvGet, kvSet } from './store.js';
import { initCovers, coverUrl } from './covers.js';
import { debounce, sleep } from './util.js';
import { createB2, parseB2Path } from './b2.js';
import { createDownloads } from './downloads.js';
import { parseLrc } from './lrc.js';
import { getColor } from './color.js';
import { createOverrides } from './overrides.js';
import { createLrclib } from './lrclib.js';
import { createTranslate } from './translate.js';
import { createDeezer } from './deezer.js';
import { createSocial } from './social.js';
import { initMedia, bgStatus, bgRequest, shareWhatsApp, keepAwake, shareImage, notifyMessage, clearMsgNotif, messageWatch, onOpenChat } from './media.js';
import { createLocals } from './locals.js';

const noop = () => {};
const EMPTY_B2 = { keyId: '', hasKey: false, bucket: '', prefix: '', canvasPrefix: '', enabled: false, base: '', token: '', error: '' };

let state = {};
// Guardado por partes: mientras suena la música cambian cada pocos segundos la posición de la cola y el historial de escucha.
// Antes cada cambio reescribía (y copiaba) TODO el estado —biblioteca, playlists, historial...— y eso congelaba el teléfono un instante,
// lo que se oía como un «pixelado» corto cada ~8 segundos. Ahora esas dos partes viven en su propia clave y el resto solo se guarda cuando cambia.
const HOT_QUEUE = ['queueSave'];
const HOT_LOG = ['log', 'logMeta', 'firstSeen', 'wrapped', 'wrappedSeen', 'logStart', 'wrappedOwner'];
const HOT = new Set([...HOT_QUEUE, ...HOT_LOG]);
const pickKeys = (keys) => { const o = {}; for (const k of keys) if (state[k] !== undefined) o[k] = state[k]; return o; };
const coldState = () => { const o = {}; for (const k of Object.keys(state)) if (!HOT.has(k)) o[k] = state[k]; return o; };
const saveCold = () => kvSet('state', coldState());
const saveQueue = () => kvSet('hotQueue', pickKeys(HOT_QUEUE));
const saveLog = () => kvSet('hotLog', pickKeys(HOT_LOG));
const saveNow = () => { saveCold(); saveQueue(); saveLog(); };
const saveSoon = debounce(saveCold, 500);
const saveQueueSoon = debounce(saveQueue, 1500);
const saveLogSoon = debounce(saveLog, 20000);

// ---------- Tigris ----------
// Las claves salen de Ajustes; si no hay, de config/b2-config.json (se empaqueta dentro de la app al compilar).
let bundled = {};
const streamOf = (v) => { const s = String(v || '').trim(); return /^https:\/\/[^\s]+$/i.test(s) ? s.replace(/\/+$/, '') : ''; };
// Servidor de streaming (Cloudflare): el de Ajustes si hay; si no, el de config/b2-config.json; «off» lo desactiva
const streamBase = () => { const own = String((state.b2 && state.b2.streamBase) || '').trim(); if (own.toLowerCase() === 'off') return ''; return streamOf(own || (bundled || {}).streamBase); };
// Servidor de enlaces para compartir (página con la portada que ve WhatsApp): config/b2-config.json → shareBase
const shareBase = () => streamOf((bundled || {}).shareBase);
function b2Config() {
  let c = state.b2 || {};
  if (!c.keyId || !c.appKey || !c.bucket) {
    const f = bundled || {};
    c = { keyId: c.keyId || f.keyId || '', appKey: c.appKey || f.applicationKey || f.appKey || '', bucket: c.bucket || f.bucket || '', prefix: c.prefix || f.prefix || '', canvasPrefix: c.canvasPrefix || f.canvasPrefix || '', apiBase: f.apiBase || '' };
  }
  return c;
}
// Si cambias las claves en config/b2-config.json (nuevo Access Key ID), reemplazan a las guardadas en Ajustes (una sola vez por Access Key ID)
function importBundledB2() {
  const f = bundled || {};
  const keyId = String(f.keyId || '').trim();
  const appKey = String(f.applicationKey || f.appKey || '').trim();
  const bucket = String(f.bucket || '').trim();
  if (!keyId || !appKey || !bucket || state.b2Bundled === keyId) return;
  state.b2 = { keyId, appKey, bucket, prefix: String(f.prefix || '').trim(), canvasPrefix: String(f.canvasPrefix || '').trim(), streamBase: String((state.b2 && state.b2.streamBase) || '') };
  state.b2Bundled = keyId;
  saveNow();
}
async function loadBundled() {
  try { const r = await fetch('b2-config.json', { cache: 'no-store' }); if (r.ok) bundled = JSON.parse(await r.text()) || {}; } catch { bundled = {}; }
}
const b2 = createB2({ getConfig: b2Config });
const dl = createDownloads({ sign: (n) => b2.signUrl(n) });

// ---------- Sesión 4: ediciones, letras, Deezer y amigos ----------
// Servidor de amigos: el enlace sale de Ajustes de Amigos; si no hay, de config/social-config.json (se empaqueta en la app).
let socialBundled = {};
async function loadSocialBundled() {
  try { const r = await fetch('social-config.json', { cache: 'no-store' }); if (r.ok) socialBundled = JSON.parse(await r.text()) || {}; } catch { socialBundled = {}; }
}
const overrides = createOverrides({
  getBase: () => (state.social && state.social.url) || socialBundled.databaseURL || '',
  isGlobal: (id) => lastRaw.some((t) => t.id === id && t.remote),   // solo las de Tigris se comparten con todos
  onChange: () => pushLibrary()
});
const lrclib = createLrclib({ parseLrc });
const translator = createTranslate();   // letras traducidas al español
// FASE 9: canciones propias del teléfono (se quedan en el aparato; no pasan por Tigris, Deezer ni Firebase)
const locals = createLocals();
// Lo que ve la pantalla = canciones + datos de Deezer (solo huecos, más la foto del artista) + ediciones del usuario (mandan sobre todo)
const deezer = createDeezer({
  getColor,
  // «deezer» es la casilla nueva; «itunes» es la de versiones anteriores (si estaba apagada, sigue apagada)
  isOn: () => (state.deezer !== undefined ? state.deezer : state.itunes) !== false,
  onUpdate: (list) => { try { cb.meta(list); } catch { /* la pantalla aún no está lista */ } }
});
const deezerOn = () => (state.deezer !== undefined ? state.deezer : state.itunes) !== false;
const view = (list) => overrides.apply(deezer.apply(list.concat(locals.tracks())));   // las canciones del teléfono también se completan con Deezer
const social = createSocial({
  getConfig: () => ({ databaseURL: (state.social && state.social.url) || socialBundled.databaseURL || '' }),
  getSession: () => state.social || null,
  setSession: (v) => { state.social = Object.assign({}, state.social && { url: state.social.url }, v || {}); saveSoon(); },
  onEvent: (ev) => { try { cb.social(ev); } catch { /* la pantalla aún no está lista */ } }
});

// ---------- Eventos hacia la pantalla ----------
const cb = { library: noop, progress: noop, auth: noop, meta: noop, social: noop };
let lastRaw = [];
let scanning = false, pendingScan = false, lastScanAt = 0;
const emitLibrary = (p) => { try { cb.library(p); } catch { /* la pantalla aún no está lista */ } };
const emitProgress = (p) => { try { cb.progress(p); } catch { /* idem */ } };

// Solo en la PWA (la compilación de Android no define __LF_PWA__): sin internet no se intenta leer Tigris ni salen avisos de error
const OFFLINE = () => typeof __LF_PWA__ !== 'undefined' && navigator.onLine === false;
async function rescan(force) {
  if (!force && OFFLINE()) { emitLibrary({ tracks: view(lastRaw), folders: [], partial: false, driveError: '' }); return; }
  if (scanning) { pendingScan = true; return; }
  scanning = true;
  lastScanAt = Date.now();
  let driveError = '';
  try {
    if (b2.enabled()) {
      const r = await b2.sync({
        onProgress: (done, total) => emitProgress({ done, total, label: 'Tigris' }),
        onPartial: (tracks) => { lastRaw = tracks; emitLibrary({ tracks: view(tracks), folders: [], partial: true }); }
      });
      driveError = r.error || '';
      lastRaw = r.tracks;
    } else lastRaw = [];
    emitLibrary({ tracks: view(lastRaw), folders: [], partial: false, driveError });
    deezer.enqueue(lastRaw.concat(locals.tracks()));          // Deezer completa en segundo plano lo que falte (artista, álbum, género, año, portada, foto del artista)
  } catch (e) {
    emitLibrary({ tracks: view(lastRaw), folders: [], partial: false, driveError: String((e && e.message) || e) });
  }
  scanning = false;
  emitProgress(null);
  if (pendingScan) { pendingScan = false; rescan(); }
}

// Datos que la pantalla necesita para armar los enlaces de reproducción (se guardan en el teléfono: arranca sin esperar la red)
async function publicB2({ fast = false } = {}) {
  const c = b2Config();
  const out = { keyId: c.keyId || '', hasKey: !!c.appKey, bucket: c.bucket || '', prefix: c.prefix || '', canvasPrefix: c.canvasPrefix || '', enabled: b2.enabled(), base: '', token: '', error: '', stream: streamBase(), share: shareBase(), streamCustom: String((state.b2 && state.b2.streamBase) || '') };
  if (!out.enabled) return out;
  const job = b2.access().then((a) => { Object.assign(out, a); return true; }, (e) => { out.error = String((e && e.message) || e); return true; });
  if (!fast) { await job; return out; }
  // En el arranque no se espera más de 2,5 s a Tigris: si tarda (sin señal), la pantalla recibe el enlace cuando llegue
  const quick = await Promise.race([job, sleep(2500).then(() => false)]);
  if (!quick) job.then(() => { if (out.base) cb.auth({ base: out.base, token: out.token, stream: out.stream, share: out.share }); });
  return out;
}
// Lectura automática: al volver a la app (si pasaron 5 min) y cada 10 min mientras esté abierta
function autoScan(minAge) {
  if (scanning || !b2.enabled() || OFFLINE()) return;
  if (Date.now() - lastScanAt < minAge) return;
  rescan();
}
// Ediciones: la pantalla recibe la lista otra vez, con los cambios ya aplicados
const pushLibrary = () => emitLibrary({ tracks: view(lastRaw), folders: [], partial: true });
const refreshAccess = () => { if (b2.enabled()) b2.access().then((a) => cb.auth(Object.assign({}, a, { stream: streamBase(), share: shareBase() }))).catch(noop); };

const ready = (async () => {
  state = (await kvGet('state', {})) || {};
  Object.assign(state, (await kvGet('hotQueue', {})) || {}, (await kvGet('hotLog', {})) || {});   // partes que cambian mientras suena la música
  if (!Array.isArray(state.folders)) state.folders = [];
  await loadBundled();
  await loadSocialBundled();
  importBundledB2();
  await initCovers();
  window.lfCoverUrl = coverUrl;
  await Promise.all([b2.init(), overrides.init(), lrclib.init(), translator.init(), deezer.init(), social.init(), locals.init()]);
  window.lfLocalUrl = locals.url;
  overrides.sync(true).catch(noop);   // baja las ediciones globales (las de otros aparatos y amigos)
  social.resume().catch(noop);        // retoma la sesión de amigos guardada (comprueba en segundo plano)
})();

// ---------- Entrada suave ----------
// El fondo gris-negro se queda un instante y luego la interfaz aparece con un desvanecido (el splash nativo se desvanece a la vez).
let revealed = false;
function revealApp() {
  if (revealed) return;
  revealed = true;
  document.documentElement.classList.add('lf-in');
  if (Capacitor.isNativePlatform()) SplashScreen.hide({ fadeOutDuration: 700 }).catch(noop);
}
Promise.race([ready, sleep(3000)]).then(() => sleep(Math.max(0, 900 - performance.now()) + 150)).then(revealApp, revealApp);

function toast(msg) {
  const t = document.getElementById('toast');
  if (!t) return;
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2600);
}

// Elegir un archivo de letra (.lrc / .txt) del teléfono
function pickText(accept) {
  return new Promise((resolve) => {
    const i = document.createElement('input');
    i.type = 'file'; i.accept = accept; i.style.display = 'none';
    i.onchange = async () => {
      const f = i.files && i.files[0]; i.remove();
      if (!f || f.size > 512 * 1024) return resolve(null);
      try { resolve((await f.text()).replace(/^\uFEFF/, '')); } catch { resolve(null); }
    };
    i.oncancel = () => { i.remove(); resolve(null); };
    document.body.appendChild(i); i.click();
  });
}

// Convierte una función de amigos en la respuesta { ok, data } que espera la pantalla
const wrapSocial = (fn) => async (...args) => {
  try { await ready; const r = await fn(...args); return { ok: true, data: r === undefined ? null : r }; }
  catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
};

const api = {
  // ----- datos propios -----
  getState: async () => { await ready; const { drive: _d, b2: _b, social: _s, ...rest } = state; return rest; },
  saveState: (patch) => {
    if (patch && typeof patch === 'object') {
      let cold = false, queue = false, log = false;
      for (const k of Object.keys(patch)) {
        if (k === 'folders' || k === 'drive' || k === 'b2' || k === 'social') continue;
        state[k] = patch[k];
        if (HOT_QUEUE.includes(k)) queue = true; else if (HOT_LOG.includes(k)) log = true; else cold = true;
      }
      if (cold) saveSoon();
      if (queue) saveQueueSoon();
      if (log) saveLogSoon();
    }
  },
  // ----- biblioteca (Sesión 2: Tigris) -----
  getLibrary: async () => {
    await ready;
    const raw = b2.cached();
    lastRaw = raw;
    setTimeout(() => deezer.enqueue(raw.concat(locals.tracks())), 4000);
    setTimeout(() => { if (b2.enabled()) rescan(); }, 80);
    return { folders: [], tracks: view(raw), b2: await publicB2({ fast: true }) };
  },
  addFolders: async () => { toast('En el celular la música viene de tu Tigris.'); return []; },
  removeFolder: async () => [],
  rescan: async () => { rescan(true); return true; },
  dropped: async () => ({ addedFolders: 0, tracks: [] }),
  launchFiles: async () => [],
  // FASE 9: canvas y canciones del teléfono (siempre locales)
  pickCanvas: async () => { await ready; try { return await locals.addCanvas(); } catch { return null; } },
  localCanvasGc: async (used) => { await ready; return locals.canvasGc(used); },
  localAddSongs: async () => {
    await ready;
    const r = await locals.addSongs((i, n) => toast(n > 1 ? `Añadiendo ${i} de ${n}…` : 'Añadiendo canción…'));
    if (r.added) { pushLibrary(); deezer.enqueue(locals.tracks()); }
    return r;
  },
  localRemoveSong: async (id) => { await ready; const ok = await locals.removeSong(String(id || '')); if (ok) pushLibrary(); return ok; },
  getB2: async () => { await ready; return publicB2(); },
  setB2: async (cfg) => {
    await ready;
    const c = cfg || {}; const old = state.b2 || {};
    state.b2 = {
      keyId: String(c.keyId || '').trim(),
      appKey: String(c.appKey || '').trim() || old.appKey || '',   // si se deja vacío, se conserva la guardada
      bucket: String(c.bucket || '').trim(),
      prefix: String(c.prefix || '').trim(),
      canvasPrefix: String(c.canvasPrefix || '').trim(),
      streamBase: String(c.streamBase || '').trim()
    };
    b2.reset(); saveNow(); rescan();
    return publicB2();
  },
  clearB2: async () => {
    await ready;
    state.b2 = { keyId: '', appKey: '', bucket: '', prefix: '', canvasPrefix: '', streamBase: String((state.b2 && state.b2.streamBase) || '') };
    b2.reset(); saveNow(); rescan();
    return publicB2();
  },
  testB2: async () => { await ready; return b2.test(); },
  parseB2Path: async (t) => parseB2Path(t),
  dlList: async () => { await ready; return dl.list(); },
  dlGet: async (ref) => { await ready; return dl.get(ref); },
  dlRemove: async (refs) => { await ready; return dl.remove(refs); },
  dlClear: async () => { await ready; return dl.clear(); },
  // ----- letras y datos (Sesión 4) -----
  // Orden: letra editada por ti → .lrc/.txt junto a la canción en el bucket → LRCLIB (si hay internet y está activado)
  getLyrics: async (arg) => {
    await ready;
    const a = typeof arg === 'string' ? { ref: arg } : (arg || {});
    const lrcEdit = a.id ? await overrides.lrcText(String(a.id)) : '';
    if (lrcEdit) {
      const synced = parseLrc(lrcEdit);
      return synced ? { synced, plain: null, source: 'edit' } : { synced: null, plain: lrcEdit.replace(/\[[^\]]*\]/g, '').trim() || null, source: 'edit' };
    }
    let local = { synced: null, plain: null };
    if (typeof a.ref === 'string' && a.ref.startsWith('b2:')) {
      try {
        const txt = await b2.fetchText(a.ref.slice(3));
        const synced = parseLrc(txt);
        local = synced ? { synced, plain: null } : { synced: null, plain: txt.replace(/\[[^\]]*\]/g, '').trim() || null };
      } catch { /* sin letra propia */ }
    }
    if (local.synced || !a.online || !a.title) return local;
    const on = await lrclib.lookup({ title: a.title, artist: a.artist, album: a.album, duration: a.duration });
    if (!on) return local;
    if (on.instrumental && !local.plain) return { synced: null, plain: null, instrumental: true, source: 'lrclib' };
    if (on.synced) return { synced: on.synced, plain: null, source: 'lrclib' };
    if (!local.plain && on.plain) return { synced: null, plain: on.plain, source: 'lrclib' };
    return local;
  },
  // Texto de la letra tal como está (para el editor): la editada o el archivo del bucket
  lyricsRaw: async (arg) => {
    await ready;
    const a = arg || {};
    const edited = a.id ? await overrides.lrcText(String(a.id)) : '';
    if (edited) return edited;
    try { if (typeof a.ref === 'string' && a.ref.startsWith('b2:')) return await b2.fetchText(a.ref.slice(3)); } catch { /* sin letra propia */ }
    return '';
  },
  // Traduce una letra (lista de líneas) al español → { same: true } si ya está en español, o { lines: [...] }
  translateLyrics: async (arg) => { await ready; return translator.lyrics((arg && arg.lines) || []); },
  pickLrc: () => pickText('.lrc,.txt,text/plain'),
  editTrack: async (id, fields) => {
    await ready;
    if (typeof id !== 'string' || !id) return { ok: false };
    overrides.set(id, fields && typeof fields === 'object' ? fields : {});
    pushLibrary();
    return { ok: true };
  },
  editTracks: async (items) => {
    await ready;
    if (!Array.isArray(items)) return { ok: false };
    for (const it of items.slice(0, 5000)) if (it && typeof it.id === 'string' && it.id) overrides.set(it.id, it.fields && typeof it.fields === 'object' ? it.fields : {});
    pushLibrary();
    return { ok: true };
  },
  resetTrackEdit: async (id) => {
    await ready;
    if (typeof id !== 'string' || !id) return { ok: false };
    overrides.remove(id);
    pushLibrary();
    return { ok: true };
  },
  deezerArtist: async (name, owned) => {
    await ready;
    if (!deezerOn()) return { found: false, off: true };
    try { return await deezer.artist(String(name || ''), Array.isArray(owned) ? owned.map(String).slice(0, 2000) : []); }
    catch (e) { return { found: false, error: String((e && e.message) || e) }; }
  },
  // Busca una canción en Deezer al momento (editor) → { artist, album, albumArtist, year, genre, track } | null | { error: true }
  deezerFill: async (q) => { await ready; try { return await deezer.lookupNow(q || {}); } catch { return { error: true }; } },
  deezerStatus: async () => { await ready; return deezer.status(); },
  // Vuelve a buscar en Deezer lo que quedó «sin resultado», sin esperar los 7 días
  deezerRetry: async () => {
    await ready;
    if (!deezerOn()) return { ...deezer.status(), cleared: 0 };
    const raw = lastRaw && lastRaw.length ? lastRaw : b2.cached();
    const cleared = deezer.retryMissing(raw.concat(locals.tracks()));
    return { ...deezer.status(), cleared };
  },
  deezerEnable: async (on) => { await ready; state.deezer = !!on; saveNow(); rescan(); return deezer.status(); },
  // ----- amigos (Sesión 4) -----
  // Cada respuesta llega como { ok, data } o { ok:false, error } (igual que en PC)
  socialStatus: wrapSocial(() => social.snapshot()),
  socialSetUrl: wrapSocial((url) => {
    state.social = Object.assign({}, state.social, { url: String(url || '').trim() });
    saveNow();
    social.configChanged();
    return social.snapshot();
  }),
  socialRegister: wrapSocial((n, p) => social.register(n, p)),
  socialLogin: wrapSocial((n, p) => social.login(n, p)),
  socialLogout: wrapSocial(() => social.logout()),
  socialAddFriend: wrapSocial((n) => social.addFriend(n)),
  socialRespond: wrapSocial((n, ok) => social.respond(n, ok)),
  socialRemoveFriend: wrapSocial((n) => social.removeFriend(n)),
  socialHistory: wrapSocial((n) => social.history(n)),
  socialSend: wrapSocial((to, msg) => social.send(to, msg || {})),
  socialMarkRead: wrapSocial((n) => social.markRead(n)),
  socialSharing: wrapSocial((on) => social.setSharing(on)),
  socialRecover: wrapSocial((n, c, p) => social.recover(n, c, p)),
  socialChangePass: wrapSocial((o, n) => social.changePassword(o, n)),
  socialNewRecovery: wrapSocial((p) => social.newRecoveryCode(p)),
  socialDeleteAccount: wrapSocial((p) => social.deleteAccount(p)),
  socialCancelRequest: wrapSocial((n) => social.cancelRequest(n)),
  socialProfile: wrapSocial((n) => social.getProfile(n)),
  socialProfileSave: wrapSocial((f) => social.saveProfile(f || {})),
  socialProfileImage: wrapSocial((kind, data) => social.setImage(kind, data)),
  socialPublishPlaylists: wrapSocial((list) => social.publishPlaylists(list)),
  socialWeekStats: wrapSocial((n) => social.weekStatsGet(n)),
  socialWeekStatsPublish: wrapSocial((m) => social.weekStatsPublish(m)),
  socialWrappedPubPut: wrapSocial((k, d) => social.wrappedPubPut(k, d)),
  socialWrappedPubGet: wrapSocial((n, k) => social.wrappedPubGet(n, k)),
  socialWrappedGet: wrapSocial(() => social.wrappedGet()),
  socialWrappedPut: wrapSocial((sub, data) => social.wrappedPut(sub, data)),
  socialSyncTs: wrapSocial(() => social.syncTs()),
  socialSyncAll: wrapSocial(() => social.syncAll()),
  socialSyncPush: wrapSocial((batch) => social.syncPush(batch)),
  socialNowPlaying: (p) => { const q = p || {}; ready.then(() => social.setNowPlaying(q.track, q.playing)); },
  // ----- sistema -----
  openUrl: (u) => { if (/^https?:\/\/[^\s]{3,300}$/i.test(String(u || ''))) Browser.open({ url: String(u) }).catch(noop); },
  showInFolder: noop,
  setFullScreen: noop,
  pathForFile: () => '',
  transcode: async () => null,
  idMapDone: async () => true,
  // ----- eventos (los envía el programa a la pantalla) -----
  onMeta: (f) => { cb.meta = f; }, onSocial: (f) => { cb.social = f; }, onIdMap: noop, onOpenTracks: noop,
  onB2Auth: (f) => { cb.auth = f; },
  onProgress: (f) => { cb.progress = f; },
  onLibrary: (f) => { cb.library = f; }
};
if (Capacitor.isNativePlatform()) { api.bgStatus = bgStatus; api.bgRequest = bgRequest; api.shareWhatsApp = shareWhatsApp; api.keepAwake = keepAwake; api.shareImage = shareImage;
  api.notifyMessage = notifyMessage; api.clearMsgNotif = clearMsgNotif; api.onOpenChat = onOpenChat;
  api.messageWatch = (o) => messageWatch({ ...(o || {}), url: (state.social && state.social.url) || socialBundled.databaseURL || '' });
}
window.localfy = api;

// ---------- Aspecto nativo ----------
if (Capacitor.isNativePlatform()) {
  initMedia();
  StatusBar.setStyle({ style: Style.Dark }).catch(noop);
  StatusBar.setBackgroundColor({ color: '#000000' }).catch(noop);
  StatusBar.setOverlaysWebView({ overlay: true }).catch(noop);
  // Botón «atrás» del teléfono: vuelve una pantalla; si ya no hay a dónde, cierra la app
  App.addListener('backButton', () => {
    const q = (s) => document.querySelector(s);
    // 1) menú ⋯ abierto  2) letra a pantalla completa  3) ventana  4) «En reproducción» o cola  5) biblioteca  6) pantalla anterior
    const menu = q('#menuRoot .ctx'); if (menu) { q('#menuRoot').innerHTML = ''; return; }
    const fs = q('#fs'); if (fs && !fs.hidden) { const c = q('#fs .fs-close'); if (c) { c.click(); return; } }
    const modalClose = q('#modalRoot .modal .close, #modalRoot [data-close], #modalRoot .m-close');
    if (modalClose) { modalClose.click(); return; }
    const rp = q('#rightpanel'); if (rp && !rp.hidden) { const on = q('#btnNow.on, #btnQueue.on, #btnLyrics.on'); if (on) { on.click(); return; } }
    if (document.body.classList.contains('lib')) { document.body.classList.remove('lib'); return; }
    const back = q('#btnBack');
    if (back && getComputedStyle(back).display !== 'none') { back.click(); return; }
    App.minimizeApp ? App.minimizeApp() : App.exitApp();
  });
  // Al salir de la app se guarda todo (ediciones, letras, Deezer y chats)
  const flushAll = () => { saveNow(); try { social.flush(); lrclib.flush(); translator.flush(); deezer.flush(); overrides.flush(); } catch { /* no crítico */ } };
  App.addListener('pause', flushAll);
  // Enlace compartido: localfy://song/<id>  (lo abre la página del enlace; solo funciona dentro de la app)
  const openSongLink = (url) => {
    const m = /^localfy:\/\/song\/([^/?#]+)/i.exec(String(url || ''));
    if (!m) return;
    let id = ''; try { id = decodeURIComponent(m[1]); } catch { id = m[1]; }
    window.__lfSong = id;
    try { window.dispatchEvent(new CustomEvent('lf-open-song', { detail: id })); } catch { /* aún no hay pantalla */ }
  };
  App.addListener('appUrlOpen', (e) => openSongLink(e && e.url));
  App.getLaunchUrl().then((r) => { if (r && r.url) openSongLink(r.url); }).catch(noop);
  App.addListener('resume', () => { refreshAccess(); autoScan(5 * 60e3); overrides.sync().catch(noop); });
}
setInterval(refreshAccess, 6 * 3600e3);
setInterval(() => { if (!document.hidden) overrides.sync().catch(noop); }, 60e3);   // ediciones globales de los demás
setInterval(() => autoScan(9 * 60e3), 10 * 60e3);
addEventListener('online', refreshAccess);
addEventListener('pagehide', saveNow);
document.addEventListener('visibilitychange', () => { if (document.hidden) saveNow(); });
