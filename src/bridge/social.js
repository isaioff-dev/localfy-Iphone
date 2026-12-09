// Cuentas, amigos, chat y «qué está escuchando cada uno».
// Usa una base de datos gratuita de Firebase (Realtime Database) solo como «buzón»:
//   users/<nombre>        → la cuenta (contraseña guardada cifrada, nunca en texto)
//   friends/<nombre>/...  → lista de amigos
//   requests/<nombre>/... → solicitudes de amistad pendientes
//   inbox/<nombre>/...    → mensajes que aún no se han recibido (se borran al recibirlos)
//   presence/<nombre>     → la canción que suena ahora y si está en línea
//   profileInfo/<nombre>  → perfil: nombre para mostrar, bio, color, y versiones de foto/banner
//   profileImg/<nombre>/avatar|banner → imágenes ya reducidas (data URL)
//   profilePl/<nombre>    → playlists públicas del perfil (solo canciones de Tigris)
//   outgoing/<nombre>/... → solicitudes de amistad que yo envié y siguen pendientes
//   weekStats/<nombre>/<lunes AAAA-MM-DD> → resumen de cada semana: 5 canciones y 5 artistas más escuchados (lo ven los amigos)
//   users/<nombre>        → además guarda rsalt/rhash: el código de recuperación, también cifrado
// Los chats completos se guardan en TU teléfono (no en el servidor).
import { scrypt as scryptJs } from 'scrypt-js';
import { http } from './http.js';
import { kvGet, kvSet } from './store.js';
import { utf8, bytesToHex, randBytes, randHex, tsEq, sleep } from './util.js';

export const NAME_RE = /^[a-z0-9_-]{3,20}$/;
const SRC_RE = /^b2:[^\0]{3,900}$/;
const ONLINE_MS = 75e3;       // se considera «en línea» si dio señal hace menos de esto
const BEAT_MS = 25e3;         // cada cuánto avisa que sigue en línea
const INBOX_MS = 4000;        // cada cuánto revisa si llegaron mensajes
const PEOPLE_MS = 12000;      // cada cuánto revisa amigos, solicitudes y canciones
const INFO_EVERY = 5;         // los perfiles (nombre, foto…) se vuelven a bajar cada tantas vueltas de «amigos»
const MAX_HISTORY = 1000;     // mensajes guardados por chat
const MAX_TEXT = 2000;
const IMG_RE = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const ACCENT_RE = /^#[0-9a-f]{6}$/i;
const IMG_MAX = { avatar: 90000, banner: 450000 };   // tamaño máximo (caracteres) de cada imagen
const MAX_PLAYLISTS = 30;
const MAX_PL_TRACKS = 300;

const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
// scrypt con los mismos parámetros que Node (N=16384, r=8, p=1): las cuentas de PC y de Android son compatibles
const scrypt = async (pass, salt) => bytesToHex(await scryptJs(utf8(String(pass)), utf8(String(salt)), 16384, 8, 1, 32));
const cleanName = (n) => String(n || '').trim().toLowerCase();

function cleanTrack(t) {
  if (!t || typeof t !== 'object') return null;
  const src = SRC_RE.test(t.src || '') ? t.src : '';
  const title = str(t.title, 200);
  if (!title) return null;
  return { src, title, artist: str(t.artist, 200), album: str(t.album, 200), duration: Number(t.duration) > 0 ? Math.min(Number(t.duration), 86400) : 0 };
}

// Letra compartida (tarjeta tipo Spotify): hasta 8 líneas + datos de la canción
function cleanLyric(l) {
  if (!l || typeof l !== 'object') return null;
  const lines = (Array.isArray(l.lines) ? l.lines : []).map((x) => str(x, 200).trim()).filter(Boolean).slice(0, 8);
  const title = str(l.title, 200);
  if (!lines.length || !title) return null;
  return { lines, title, artist: str(l.artist, 200), album: str(l.album, 200), src: SRC_RE.test(l.src || '') ? l.src : '', color: /^#[0-9a-f]{6}$/i.test(l.color || '') ? l.color : '' };
}
const lyricText = (ly) => `“${ly.lines.join(' / ')}”\n— ${ly.title}${ly.artist ? ' · ' + ly.artist : ''}`;

export function createSocial({ getConfig, getSession, setSession, onEvent }) {
  let me = '';
  let myHash = '';
  let running = false;
  let offline = false;
  let failStreak = 0;           // fallos de red seguidos: «sin conexión» solo se muestra tras varios
  let lastError = '';
  let skew = 0;                 // diferencia entre el reloj de este teléfono y el del servidor
  let beats = 0;
  let timers = [];
  let people = { friends: [], requests: [], outgoing: [], presence: {} };
  let sharing = true;
  let now = { track: null, playing: false };
  let nowTimer = null;
  let lastSig = '';
  let infoAll = {};            // profileInfo de mí y mis amigos
  const imgCache = new Map();  // nombre → { v, data }  (foto de perfil)
  const bannerCache = new Map();
  let lastPlSig = '';
  let piRaw = null;            // último «profileInfo» bajado del servidor
  let peopleRuns = 0;
  let pcache = {};             // perfiles ya vistos (se guardan en el teléfono para mostrarlos al instante y sin internet)
  let pcTimer = null;

  // ---------- Datos locales (chats) ----------
  let store = { users: {} };
  let saveTimer = null;
  async function init() {
    const s = await kvGet('social', null);
    store = s && typeof s.users === 'object' ? s : { users: {} };
    const pc = await kvGet('socialProfiles', {});
    pcache = pc && typeof pc === 'object' ? pc : {};
  }
  function savePcSoon() { clearTimeout(pcTimer); pcTimer = setTimeout(() => kvSet('socialProfiles', pcache), 1500); }
  function remember(name, patch) { pcache[name] = Object.assign({}, pcache[name], patch); savePcSoon(); }
  const loadStore = () => store;
  const mine = () => {
    const s = loadStore();
    if (!s.users[me]) s.users[me] = { chats: {}, lastRead: {} };
    return s.users[me];
  };
  function saveSoon() { clearTimeout(saveTimer); saveTimer = setTimeout(flush, 600); }
  function flush() {
    clearTimeout(saveTimer); saveTimer = null;
    kvSet('social', store);
  }

  // ---------- Base de datos (REST) ----------
  function baseUrl() {
    const u = String((getConfig() || {}).databaseURL || '').trim().replace(/\/+$/, '');
    return /^https?:\/\/[^\s/]+/.test(u) ? u : '';
  }
  const configured = () => !!baseUrl();
  async function db(method, p, body) {
    const b = baseUrl();
    if (!b) throw new Error('Falta el enlace de la base de datos (ver Ajustes de Amigos).');
    const send = (m, extraHeaders) => http({
      url: `${b}/${p}.json`, method: m,
      headers: Object.assign(body === undefined ? {} : { 'Content-Type': 'text/plain' }, extraHeaders || {}),
      body: body === undefined ? undefined : JSON.stringify(body), as: 'json', timeout: 15000
    });
    const attempt = async () => {
      try {
        return await send(method);
      } catch (e) {
        // Algunos Android rechazan el método PATCH: Firebase acepta el mismo cambio enviado como POST + cabecera especial
        if (method === 'PATCH' && /patch|invalid http method|protocol/i.test(String((e && e.message) || e))) return send('POST', { 'X-HTTP-Method-Override': 'PATCH' });
        throw e;
      }
    };
    let res;
    try {
      try { res = await attempt(); }
      catch { await sleep(700); res = await attempt(); }      // un reintento: la red del teléfono falla a ratos
    } catch (e) {
      // «Sin conexión» solo se marca tras 2 fallos seguidos (antes un solo tropiezo ya lo mostraba)
      if (++failStreak >= 2) offline = true;
      const why = String((e && e.message) || e || '').replace(/\s+/g, ' ').slice(0, 90);
      throw new Error('Sin conexión con el servidor de amigos. Revisa tu internet.' + (why ? ' (' + why + ')' : ''));
    }
    failStreak = 0;
    offline = false;
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) throw new Error('El servidor rechazó la conexión: las reglas de Firebase deben permitir lectura y escritura (mira la nota NOTAS_AMIGOS.txt).');
      if (res.status === 404) throw new Error('No se encontró la base de datos. Revisa el enlace.');
      throw new Error('Error del servidor de amigos (' + res.status + ').');
    }
    return res.json === undefined ? null : res.json;
  }

  // ---------- Cuenta ----------
  function checkCreds(name, pass) {
    if (!NAME_RE.test(name)) throw new Error('El nombre debe tener de 3 a 20 letras, números, guion o guion bajo (sin espacios ni acentos).');
    if (String(pass || '').length < 4) throw new Error('La contraseña debe tener al menos 4 caracteres.');
  }
  const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  function makeCode() {
    const b = randBytes(16); let c = '';
    for (let i = 0; i < 16; i++) c += CODE_CHARS[b[i] % CODE_CHARS.length];
    return c.match(/.{4}/g).join('-');
  }
  const normCode = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  async function codeFields(code) {
    const rsalt = randHex(16);
    return { rsalt, rhash: await scrypt(normCode(code), rsalt) };
  }
  async function verifyPass(pass) {
    const rec = await db('GET', `users/${me}`);
    if (!rec || !rec.salt || !rec.hash) throw new Error('No existe esa cuenta.');
    if (!tsEq(await scrypt(pass, rec.salt), rec.hash)) throw new Error('La contraseña actual no es correcta.');
    return rec;
  }
  function checkNewPass(pass) { if (String(pass || '').length < 4) throw new Error('La contraseña nueva debe tener al menos 4 caracteres.'); }
  let recoverFails = 0, recoverBlockedUntil = 0;
  async function register(nameIn, pass) {
    const name = cleanName(nameIn);
    checkCreds(name, pass);
    if (await db('GET', `users/${name}/created`) != null) throw new Error('Ese nombre ya está en uso. Prueba con otro.');
    const salt = randHex(16);
    const hash = await scrypt(pass, salt);
    const code = makeCode();
    await db('PUT', `users/${name}`, { salt, hash, created: Date.now(), ...(await codeFields(code)) });
    begin(name, hash);
    return { ...snapshot(), recoveryCode: code };
  }
  async function login(nameIn, pass) {
    const name = cleanName(nameIn);
    checkCreds(name, pass);
    const rec = await db('GET', `users/${name}`);
    if (!rec || !rec.salt || !rec.hash) throw new Error('No existe esa cuenta.');
    const hash = await scrypt(pass, rec.salt);
    if (!tsEq(hash, String(rec.hash))) throw new Error('Contraseña incorrecta.');
    begin(name, hash);
    return snapshot();
  }
  // Recuperar la cuenta con el código que se mostró al crearla (o al generar uno nuevo)
  async function recover(nameIn, codeIn, newPass) {
    const name = cleanName(nameIn);
    if (!NAME_RE.test(name)) throw new Error('Escribe tu nombre de usuario.');
    checkNewPass(newPass);
    if (Date.now() < recoverBlockedUntil) throw new Error('Demasiados intentos. Espera un minuto y vuelve a probar.');
    const rec = await db('GET', `users/${name}`);
    if (!rec || !rec.salt) throw new Error('No existe esa cuenta.');
    if (!rec.rsalt || !rec.rhash) throw new Error('Esa cuenta no tiene código de recuperación. Entra con tu contraseña y genera uno en el engranaje de Amigos.');
    if (!tsEq(await scrypt(normCode(codeIn), rec.rsalt), rec.rhash)) {
      if (++recoverFails >= 5) { recoverFails = 0; recoverBlockedUntil = Date.now() + 60000; }
      throw new Error('El código no es correcto.');
    }
    recoverFails = 0;
    const salt = randHex(16);
    const hash = await scrypt(newPass, salt);
    const code = makeCode();                      // el código se usa una sola vez: se entrega uno nuevo
    await db('PATCH', `users/${name}`, { salt, hash, ...(await codeFields(code)) });
    begin(name, hash);
    return { ...snapshot(), recoveryCode: code };
  }
  async function changePassword(oldPass, newPass) {
    if (!me) throw new Error('Inicia sesión primero.');
    checkNewPass(newPass);
    await verifyPass(oldPass);
    const salt = randHex(16);
    const hash = await scrypt(newPass, salt);
    await db('PATCH', `users/${me}`, { salt, hash });
    myHash = hash;
    setSession({ ...(getSession() || {}), user: me, hash, share: sharing });
    return true;
  }
  async function newRecoveryCode(pass) {
    if (!me) throw new Error('Inicia sesión primero.');
    await verifyPass(pass);
    const code = makeCode();
    await db('PATCH', `users/${me}`, await codeFields(code));
    return code;
  }
  async function deleteAccount(pass) {
    if (!me) throw new Error('Inicia sesión primero.');
    await verifyPass(pass);
    const name = me;
    stopLoops();
    try {
      const [fr, out] = await Promise.all([db('GET', `friends/${name}`), db('GET', `outgoing/${name}`)]);
      for (const f of Object.keys(fr || {})) await db('DELETE', `friends/${f}/${name}`);
      for (const t of Object.keys(out || {})) await db('DELETE', `requests/${t}/${name}`);
      for (const node of ['friends', 'requests', 'inbox', 'presence', 'outgoing', 'profileInfo', 'profileImg', 'profilePl', 'wrapped', 'usersync', 'weekStats', 'wrappedPub']) await db('DELETE', `${node}/${name}`);
      await db('DELETE', `users/${name}`);
    } catch (e) { startLoops(); throw e; }
    if (store && store.users) { delete store.users[name]; saveSoon(); }
    me = ''; myHash = '';
    setSession(null);
    people = { friends: [], requests: [], outgoing: [], presence: {} };
    infoAll = {}; piRaw = null; imgCache.clear(); bannerCache.clear(); lastPlSig = ''; lastSig = '';
    emit('status');
    return snapshot();
  }
  function begin(name, hash) {
    stopLoops();
    me = name; myHash = hash;
    setSession({ user: name, hash });
    people = { friends: [], requests: [], outgoing: [], presence: {} };
    infoAll = {}; piRaw = null; imgCache.clear(); bannerCache.clear(); lastPlSig = '';
    mine();
    startLoops();
    refreshPeople().catch(() => {});
  }
  async function logout() {
    try { if (me && configured()) await db('DELETE', `presence/${me}`); } catch { /* da igual */ }
    stopLoops();
    me = ''; myHash = '';
    setSession(null);
    people = { friends: [], requests: [], outgoing: [], presence: {} };
    infoAll = {}; piRaw = null; imgCache.clear(); bannerCache.clear(); lastPlSig = '';
    lastSig = '';
    emit('status');
    return snapshot();
  }

  // ---------- Amigos ----------
  async function addFriend(nameIn) {
    const name = cleanName(nameIn);
    if (!NAME_RE.test(name)) throw new Error('Escribe el nombre de usuario de tu amigo.');
    if (name === me) throw new Error('Ese eres tú 🙂');
    if (people.friends.includes(name)) throw new Error('Ya son amigos.');
    if (people.outgoing.includes(name)) throw new Error('Ya le enviaste una solicitud. Espera a que la acepte.');
    if (await db('GET', `users/${name}/created`) == null) throw new Error('No existe ninguna cuenta con ese nombre.');
    if (await db('GET', `requests/${me}/${name}`) != null) {      // él ya me había pedido ser amigos
      await respond(name, true);
      return { status: 'accepted' };
    }
    await db('PUT', `requests/${name}/${me}`, { ts: Date.now() });
    await db('PUT', `outgoing/${me}/${name}`, { ts: Date.now() });
    await refreshPeople();
    return { status: 'sent' };
  }
  async function respond(nameIn, accept) {
    const name = cleanName(nameIn);
    if (!NAME_RE.test(name)) return snapshot();
    if (accept) {
      await db('PUT', `friends/${me}/${name}`, true);
      await db('PUT', `friends/${name}/${me}`, true);
    }
    await db('DELETE', `requests/${me}/${name}`);
    await db('DELETE', `outgoing/${name}/${me}`);
    await refreshPeople();
    return snapshot();
  }
  async function cancelRequest(nameIn) {
    const name = cleanName(nameIn);
    if (!NAME_RE.test(name)) return snapshot();
    await db('DELETE', `requests/${name}/${me}`);
    await db('DELETE', `outgoing/${me}/${name}`);
    await refreshPeople();
    return snapshot();
  }
  async function removeFriend(nameIn) {
    const name = cleanName(nameIn);
    if (!NAME_RE.test(name)) return snapshot();
    await db('DELETE', `friends/${me}/${name}`);
    await db('DELETE', `friends/${name}/${me}`);
    await refreshPeople();
    return snapshot();
  }

  // ---------- Mensajes ----------
  const chatOf = (friend) => { const m = mine(); return m.chats[friend] || (m.chats[friend] = []); };
  function pushLocal(friend, msg) {
    const list = chatOf(friend);
    if (list.some((x) => x.id === msg.id)) return false;
    list.push(msg);
    if (list.length > MAX_HISTORY) list.splice(0, list.length - MAX_HISTORY);
    saveSoon();
    return true;
  }
  async function send(toIn, { type, text, track, lyric }) {
    const to = cleanName(toIn);
    if (!people.friends.includes(to)) throw new Error('Solo puedes escribirle a tus amigos.');
    const msg = { from: me, type: type === 'track' ? 'track' : type === 'lyric' ? 'lyric' : 'text', ts: Date.now() };
    if (msg.type === 'lyric') {
      const ly = cleanLyric(lyric);
      if (!ly) throw new Error('No hay letra para enviar.');
      msg.lyric = ly;
      msg.text = lyricText(ly);          // los LocalFy viejos (sin tarjetas) lo ven como texto normal
    } else if (msg.type === 'track') {
      const t = cleanTrack(track);
      if (!t || !t.src) throw new Error('Solo se pueden mandar canciones que estén en Tigris (las del PC no las pueden escuchar tus amigos).');
      msg.track = t;
      msg.text = str(text, 200);
    } else {
      msg.text = str(text, MAX_TEXT).trim();
      if (!msg.text) throw new Error('El mensaje está vacío.');
    }
    const id = Date.now().toString(36) + randHex(3);
    await db('PUT', `inbox/${to}/${id}`, msg);
    pushLocal(to, { id, from: me, to, type: msg.type, text: msg.text, track: msg.track || null, lyric: msg.lyric || null, at: Date.now() });
    emit('message', { friend: to, out: true });
    return history(to);
  }
  function history(friend) { return chatOf(cleanName(friend)).slice(); }
  function markRead(friend) {
    const f = cleanName(friend);
    mine().lastRead[f] = Date.now();
    saveSoon();
    emit('status');
  }
  const unread = (friend) => { const lr = mine().lastRead[friend] || 0; return chatOf(friend).filter((m) => m.from !== me && m.at > lr).length; };

  async function pollInbox() {
    if (!me) return;
    const box = await db('GET', `inbox/${me}`);
    if (!box || typeof box !== 'object') return;
    const keys = Object.keys(box).sort();
    const gone = {};
    for (const k of keys) {
      gone[k] = null;
      const m = box[k];
      if (!m || typeof m !== 'object' || !NAME_RE.test(m.from || '') || !people.friends.includes(m.from)) continue;   // solo mensajes de amigos
      let type = m.type === 'track' ? 'track' : m.type === 'lyric' ? 'lyric' : 'text';
      const track = type === 'track' ? cleanTrack(m.track) : null;
      const lyric = type === 'lyric' ? cleanLyric(m.lyric) : null;
      let text = str(m.text, MAX_TEXT);
      if (type === 'lyric' && !lyric) type = 'text';
      if (type === 'track' && !track) continue;
      if (type === 'lyric') text = lyricText(lyric);
      if (type === 'text' && !text.trim()) continue;
      if (pushLocal(m.from, { id: k, from: m.from, to: me, type, text, track, lyric, at: Date.now() })) emit('message', { id: k, friend: m.from, out: false, type, text, title: track && track.title });
    }
    await db('PATCH', `inbox/${me}`, gone);       // ya recibidos: se borran del servidor
  }

  // ---------- Presencia (qué escucha cada quien) ----------
  const serverNow = () => Date.now() + skew;
  async function beat() {
    if (!me) return;
    const body = { ts: { '.sv': 'timestamp' }, playing: false, track: null };
    if (sharing && now.track) { body.playing = !!now.playing; body.track = now.track; }
    await db('PUT', `presence/${me}`, body);
    if (beats++ % 10 === 0) {
      const ts = await db('GET', `presence/${me}/ts`);
      if (typeof ts === 'number') skew = ts - Date.now();
    }
  }
  function setNowPlaying(track, playing) {
    now = { track: cleanTrack(track), playing: !!playing };
    clearTimeout(nowTimer);
    nowTimer = setTimeout(() => { beat().catch(() => {}); }, 500);
  }
  function setSharing(on) {
    sharing = !!on;
    const s = getSession() || {};
    setSession({ ...s, user: me, hash: myHash, share: sharing });
    clearTimeout(nowTimer);
    nowTimer = setTimeout(() => { beat().catch(() => {}); }, 100);
    emit('status');
    return snapshot();
  }

  async function refreshPeople() {
    if (!me) return;
    // Perfiles (nombre, foto…) cambian poco: se bajan cada INFO_EVERY vueltas, no en todas
    const needInfo = piRaw === null || peopleRuns++ % INFO_EVERY === 0;
    const [fr, rq, pr, pi, og] = await Promise.all([db('GET', `friends/${me}`), db('GET', `requests/${me}`), db('GET', 'presence'), needInfo ? db('GET', 'profileInfo') : piRaw, db('GET', `outgoing/${me}`)]);
    if (needInfo) piRaw = pi && typeof pi === 'object' ? pi : {};
    people = {
      friends: Object.keys(fr || {}).filter((n) => NAME_RE.test(n)).sort(),
      requests: Object.keys(rq || {}).filter((n) => NAME_RE.test(n)).sort(),
      outgoing: Object.keys(og || {}).filter((n) => NAME_RE.test(n) && !(fr && fr[n])).sort(),
      presence: pr && typeof pr === 'object' ? pr : {}
    };
    const next = {};
    for (const n of [me, ...people.friends]) { const i = cleanInfo(pi && pi[n]); if (i) next[n] = i; }
    infoAll = next;
    for (const n of Object.keys(next)) if (next[n].display) remember(n, { display: next[n].display, accent: next[n].accent });
    emitIfChanged();
    await syncAvatars();
  }

  // ---------- Perfil ----------
  // Los datos del servidor no son de fiar (la base es abierta): todo se limpia al leerlo.
  const URL_RE = /^https?:\/\/[^\s<>"']{3,200}$/i;
  function cleanLinks(raw) {
    const arr = Array.isArray(raw) ? raw : (raw && typeof raw === 'object' ? Object.values(raw) : []);
    return arr.slice(0, 3).map((l) => (l && typeof l === 'object' ? { label: str(l.label, 30).trim(), url: str(l.url, 200).trim() } : null))
      .filter((l) => l && URL_RE.test(l.url)).map((l) => ({ label: l.label || l.url.replace(/^https?:\/\/(www\.)?/i, '').slice(0, 30), url: l.url }));
  }
  function cleanInfo(i) {
    if (!i || typeof i !== 'object') return null;
    return {
      display: str(i.display, 30).trim(), bio: str(i.bio, 200).trim(), status: str(i.status, 60).trim(),
      fav: (() => { const t = cleanTrack(i.fav); return t && t.src ? t : null; })(), links: cleanLinks(i.links),
      accent: ACCENT_RE.test(i.accent || '') ? i.accent.toLowerCase() : '',
      av: Number(i.av) > 0 ? Number(i.av) : 0, bn: Number(i.bn) > 0 ? Number(i.bn) : 0,
      updated: Number(i.updated) > 0 ? Number(i.updated) : 0
    };
  }
  function infoOf(name) {
    const i = infoAll[name] || {};
    const c = imgCache.get(name);
    const pc = pcache[name] || {};
    // Mientras no llega el perfil del servidor (arranque, sin internet) se usa lo último que se guardó en el teléfono
    const live = infoAll[name];
    return { display: i.display || (live ? '' : pc.display || ''), accent: i.accent || (live ? '' : pc.accent || ''),
      avatar: c && i.av && c.v === i.av ? c.data : (live ? '' : pc.avatar || '') };
  }
  async function syncAvatars() {
    let changed = false;
    for (const n of [me, ...people.friends]) {
      const i = infoAll[n];
      if (!i || !i.av) { if (imgCache.delete(n)) changed = true; continue; }
      const c = imgCache.get(n);
      if (c && c.v === i.av) continue;
      try {
        const d = await db('GET', `profileImg/${n}/avatar`);
        if (typeof d === 'string' && d.length <= IMG_MAX.avatar && IMG_RE.test(d)) { imgCache.set(n, { v: i.av, data: d }); remember(n, { avatar: d }); changed = true; }
      } catch { /* se intenta en la próxima vuelta */ }
    }
    if (changed) emitIfChanged();
  }
  function cleanPlaylists(raw) {
    const arr = Array.isArray(raw) ? raw : (raw && typeof raw === 'object' ? Object.values(raw) : []);
    const out = [];
    for (const p of arr.slice(0, MAX_PLAYLISTS)) {
      if (!p || typeof p !== 'object') continue;
      const name = str(p.name, 80).trim();
      const list = Array.isArray(p.tracks) ? p.tracks : (p.tracks && typeof p.tracks === 'object' ? Object.values(p.tracks) : []);
      const tracks = list.slice(0, MAX_PL_TRACKS).map(cleanTrack).filter((t) => t && t.src);
      if (name) out.push({ id: str(p.id, 40), name, tracks });
    }
    return out;
  }
  async function getProfile(nameIn) {
    if (!me) throw new Error('Inicia sesión para ver perfiles.');
    const name = cleanName(nameIn || me);
    if (!NAME_RE.test(name)) throw new Error('Nombre de usuario no válido.');
    if (name !== me && !people.friends.includes(name)) throw new Error('Solo puedes ver el perfil de tus amigos.');
    try {
      const [rawInfo, created, plRec] = await Promise.all([db('GET', `profileInfo/${name}`), db('GET', `users/${name}/created`), db('GET', `profilePl/${name}`)]);
      const info = cleanInfo(rawInfo) || { display: '', bio: '', status: '', fav: null, links: [], accent: '', av: 0, bn: 0, updated: 0 };
      let banner = '', avatar = infoOf(name).avatar;
      if (info.av && !avatar) {
        const d = await db('GET', `profileImg/${name}/avatar`);
        if (typeof d === 'string' && d.length <= IMG_MAX.avatar && IMG_RE.test(d)) { avatar = d; imgCache.set(name, { v: info.av, data: d }); }
      }
      if (info.bn) {
        const c = bannerCache.get(name);
        if (c && c.v === info.bn) banner = c.data;
        else {
          const d = await db('GET', `profileImg/${name}/banner`);
          if (typeof d === 'string' && d.length <= IMG_MAX.banner && IMG_RE.test(d)) { banner = d; bannerCache.set(name, { v: info.bn, data: d }); }
        }
      }
      const p = people.presence[name] || {};
      const online = name === me || (typeof p.ts === 'number' && serverNow() - p.ts < ONLINE_MS);
      const track = online && p.track && name !== me ? cleanTrack(p.track) : null;
      const out = {
        name, me: name === me, display: info.display, bio: info.bio, status: info.status, fav: info.fav, links: info.links, accent: info.accent, avatar, banner,
        created: typeof created === 'number' ? created : 0, online, playing: !!track && !!p.playing, track,
        playlists: cleanPlaylists(plRec && plRec.list)
      };
      remember(name, { profile: out, display: out.display, accent: out.accent, avatar: out.avatar });
      return out;
    } catch (e) {
      // Sin internet o servidor lento: se muestra el último perfil guardado en vez de una pantalla de error
      const old = pcache[name] && pcache[name].profile;
      if (old) return Object.assign({}, old, { stale: true, online: false, playing: false, track: null });
      throw e;
    }
  }
  async function saveProfile(f) {
    if (!me) throw new Error('Inicia sesión primero.');
    const cur = infoAll[me] || {};
    const info = {
      display: str(f && f.display, 30).trim(), bio: str(f && f.bio, 200).trim(), status: str(f && f.status, 60).trim(),
      accent: ACCENT_RE.test((f && f.accent) || '') ? f.accent.toLowerCase() : '',
      av: cur.av || 0, bn: cur.bn || 0, updated: Date.now()
    };
    const fav = cleanTrack(f && f.fav);
    info.fav = fav && fav.src ? fav : null;
    info.links = cleanLinks(f && f.links);
    await db('PUT', `profileInfo/${me}`, info);
    infoAll[me] = info; if (piRaw) piRaw[me] = info;
    remember(me, { display: info.display, accent: info.accent });
    emitIfChanged();
    return snapshot();
  }
  async function setImage(kind, data) {
    if (!me) throw new Error('Inicia sesión primero.');
    if (kind !== 'avatar' && kind !== 'banner') throw new Error('Tipo de imagen no válido.');
    const key = kind === 'avatar' ? 'av' : 'bn';
    const v = Date.now();
    if (data === null) {                                   // quitar la imagen
      await db('DELETE', `profileImg/${me}/${kind}`);
      await db('PATCH', `profileInfo/${me}`, { [key]: 0, updated: v });
      if (kind === 'avatar') imgCache.delete(me); else bannerCache.delete(me);
    } else {
      if (typeof data !== 'string' || !IMG_RE.test(data)) throw new Error('La imagen no es válida (usa JPG, PNG o WebP).');
      if (data.length > IMG_MAX[kind]) throw new Error('La imagen pesa demasiado. Prueba con otra más pequeña.');
      await db('PUT', `profileImg/${me}/${kind}`, data);
      await db('PATCH', `profileInfo/${me}`, { [key]: v, updated: v });
      if (kind === 'avatar') imgCache.set(me, { v, data }); else bannerCache.set(me, { v, data });
    }
    infoAll[me] = Object.assign({ display: '', bio: '', status: '', fav: null, links: [], accent: '', av: 0, bn: 0 }, infoAll[me], { [key]: data === null ? 0 : v, updated: v });
    if (piRaw) piRaw[me] = infoAll[me];
    if (kind === 'avatar') remember(me, { avatar: data || '' });
    emitIfChanged();
    return snapshot();
  }
  // Publica las playlists que el usuario quiere mostrar (solo canciones de Tigris, para que los amigos puedan oírlas)
  async function publishPlaylists(list) {
    if (!me) return false;
    const clean = cleanPlaylists(list).filter((p) => p.tracks.length);
    const sig = JSON.stringify(clean);
    if (sig === lastPlSig) return false;
    await db('PUT', `profilePl/${me}`, { updated: Date.now(), list: clean });
    lastPlSig = sig;
    return true;
  }

  // ---------- Estado para la interfaz ----------
  function snapshot() {
    const base = { configured: configured(), me, offline, error: lastError, sharing };
    if (!me) return { ...base, friends: [], requests: [] };
    base.profile = { name: me, ...infoOf(me) };
    const friends = people.friends.map((name) => {
      const p = people.presence[name] || {};
      const online = typeof p.ts === 'number' && serverNow() - p.ts < ONLINE_MS;
      const track = online && p.track ? cleanTrack(p.track) : null;
      const list = chatOf(name);
      const last = list.length ? list[list.length - 1] : null;
      return {
        name, ...infoOf(name), online, playing: online && !!p.playing && !!track, track, unread: unread(name),
        last: last ? { from: last.from, type: last.type, text: last.text, title: last.track && last.track.title, at: last.at } : null
      };
    }).sort((a, b) => (b.online - a.online) || ((b.last ? b.last.at : 0) - (a.last ? a.last.at : 0)) || a.name.localeCompare(b.name));
    return { ...base, friends, requests: people.requests.slice(), outgoing: people.outgoing.slice() };
  }
  function emit(kind, extra) { try { onEvent(Object.assign({ kind }, extra || {})); } catch { /* ventana cerrada */ } }
  function emitIfChanged() {
    const sig = JSON.stringify(snapshot());
    if (sig !== lastSig) { lastSig = sig; emit('status'); }
  }

  // ---------- Bucles de actualización ----------
  // ms puede ser un número o una función (para espaciar más cuando la pantalla no se está usando)
  function loop(fn, ms) {
    let stopped = false;
    const run = async () => {
      if (stopped) return;
      try { await fn(); lastError = ''; } catch (e) { lastError = String(e && e.message || e); emitIfChanged(); }
      if (!stopped) t.id = setTimeout(run, typeof ms === 'function' ? ms() : ms);
    };
    const t = { id: setTimeout(run, 400), stop: () => { stopped = true; clearTimeout(t.id); } };
    timers.push(t);
  }
  function startLoops() {
    if (running || !me || !configured()) return;
    running = true;
    const hidden = () => typeof document !== 'undefined' && document.hidden;
    loop(pollInbox, () => (hidden() ? INBOX_MS * 3 : INBOX_MS));
    loop(refreshPeople, () => (hidden() ? PEOPLE_MS * 4 : PEOPLE_MS));
    loop(beat, BEAT_MS);
  }
  function stopLoops() { running = false; timers.forEach((t) => t.stop()); timers = []; }

  // Al abrir el programa: retoma la sesión guardada
  async function resume() {
    const s = getSession();
    sharing = !(s && s.share === false);
    if (!s || !s.user || !s.hash || !configured()) return;
    me = s.user; myHash = s.hash;
    mine();
    startLoops();
    // comprueba en segundo plano que la cuenta siga existiendo con la misma contraseña
    try {
      const rec = await db('GET', `users/${me}`);
      if (rec === null) await logout();
      else if (rec && rec.hash !== myHash) await logout();
    } catch { /* sin internet: se queda la sesión */ }
  }
  function configChanged() {
    stopLoops();
    if (me) startLoops();
    emit('status');
  }

  // ---------- Estadísticas semanales (top 5 canciones y artistas de cada semana) ----------
  // weekStats/<usuario>/<lunes AAAA-MM-DD> = { u: actualizado, m: minutos, p: reproducciones, t: [[título, artista, álbum, reproducciones, src]...], a: [[artista, minutos, reproducciones]...] }
  // Cada semana es su propia clave: al empezar una nueva no se borra la anterior, así el historial queda siempre.
  const WEEK_RE = /^\d{4}-\d{2}-\d{2}$/;
  const arr = (v) => (Array.isArray(v) ? v : (v && typeof v === 'object' ? Object.values(v) : []));
  const num = (v, max) => Math.max(0, Math.min(max, Math.round(Number(v) || 0)));
  function cleanWeek(w) {
    if (!w || typeof w !== 'object') return null;
    const t = arr(w.t).slice(0, 5).map((r) => {
      r = arr(r); const title = str(r[0], 200); if (!title) return null;
      return [title, str(r[1], 200), str(r[2], 200), num(r[3], 99999), SRC_RE.test(r[4] || '') ? r[4] : ''];
    }).filter(Boolean);
    const a = arr(w.a).slice(0, 5).map((r) => {
      r = arr(r); const name = str(r[0], 200); if (!name) return null;
      return [name, num(r[1], 999999), num(r[2], 99999)];
    }).filter(Boolean);
    return { u: num(w.u, 9e15), m: num(w.m, 999999), p: num(w.p, 999999), t, a };
  }
  async function weekStatsGet(nameIn) {
    if (!me) throw new Error('Inicia sesión para ver estadísticas.');
    const name = cleanName(nameIn || me);
    if (!NAME_RE.test(name)) throw new Error('Nombre de usuario no válido.');
    if (name !== me && !people.friends.includes(name)) throw new Error('Solo puedes ver las estadísticas de tus amigos.');
    const raw = (await db('GET', `weekStats/${name}`)) || {};
    const out = [];
    for (const k of Object.keys(raw)) { if (!WEEK_RE.test(k)) continue; const w = cleanWeek(raw[k]); if (w) out.push(Object.assign({ key: k }, w)); }
    out.sort((x, y) => (x.key < y.key ? -1 : 1));
    return out.slice(-110);          // unos 2 años de semanas
  }
  async function weekStatsPublish(map) {
    if (!me) return false;
    const body = {};
    for (const k of Object.keys(map || {}).slice(0, 60)) {
      if (!WEEK_RE.test(k)) continue;
      const w = cleanWeek(map[k]);
      if (w && (w.t.length || w.a.length)) body[k] = w;
    }
    if (!Object.keys(body).length) return false;
    await db('PATCH', `weekStats/${me}`, body);
    return true;
  }


  // ---------- Resumen del Wrapped para comparar con amigos ----------
  // wrappedPub/<usuario>/<periodo: AAAA-Q1|Q2|Q3|Y> = { u, m: minutos, p: reproducciones, h: hora pico, s: racha, ts: [[título, artista, veces]...], ta: [[artista, min]...], g: [[género, %]...] }
  // Se publica al abrir tu Wrapped de ese periodo; solo tus amigos pueden leerlo.
  const PUB_RE = /^\d{4}-(Q[1-3]|Y)$/;
  function cleanPub(w) {
    if (!w || typeof w !== 'object') return null;
    const ts = arr(w.ts).slice(0, 5).map((r) => { r = arr(r); const t = str(r[0], 200); return t ? [t, str(r[1], 200), num(r[2], 99999)] : null; }).filter(Boolean);
    const ta = arr(w.ta).slice(0, 5).map((r) => { r = arr(r); const n = str(r[0], 200); return n ? [n, num(r[1], 999999)] : null; }).filter(Boolean);
    const g = arr(w.g).slice(0, 5).map((r) => { r = arr(r); const n = str(r[0], 80); return n ? [n, num(r[1], 100)] : null; }).filter(Boolean);
    return { u: num(w.u, 9e15), m: num(w.m, 9999999), p: num(w.p, 9999999), h: num(w.h, 23), s: num(w.s, 9999), ts, ta, g };
  }
  async function wrappedPubPut(key, data) {
    if (!me) return false;
    if (!PUB_RE.test(String(key || ''))) throw new Error('Periodo no válido.');
    const w = cleanPub(data); if (!w || !w.m) return false;
    await db('PUT', `wrappedPub/${me}/${key}`, w);
    return true;
  }
  async function wrappedPubGet(nameIn, key) {
    if (!me) throw new Error('Inicia sesión primero.');
    const name = cleanName(nameIn);
    if (!NAME_RE.test(name)) throw new Error('Nombre de usuario no válido.');
    if (!PUB_RE.test(String(key || ''))) throw new Error('Periodo no válido.');
    if (name !== me && !people.friends.includes(name)) throw new Error('Solo puedes comparar con tus amigos.');
    return cleanPub(await db('GET', `wrappedPub/${name}/${key}`));
  }

  // ---------- Wrapped en la nube (historial de escucha de cada cuenta) ----------
  // wrapped/<usuario>/{log/<AAAA-MM>, meta, first, seen, start}. El cálculo del Wrapped se hace en el aparato con este historial.
  const WRAP_SUB = /^(meta|first|seen|start|log\/\d{4}-\d{2})$/;
  async function wrappedGet() {
    if (!me) throw new Error('Inicia sesión primero.');
    return (await db('GET', `wrapped/${me}`)) || {};
  }
  async function wrappedPut(sub, data) {
    if (!me) throw new Error('Inicia sesión primero.');
    if (typeof sub !== 'string' || !WRAP_SUB.test(sub)) throw new Error('Dato de Wrapped no válido.');
    if (data == null) { await db('DELETE', `wrapped/${me}/${sub}`); return true; }
    if (JSON.stringify(data).length > 3 * 1024 * 1024) throw new Error('Demasiados datos para guardar en la nube.');
    await db('PUT', `wrapped/${me}/${sub}`, data);
    return true;
  }

  // ---------- Sincronización de la cuenta entre dispositivos ----------
  // usersync/<usuario>/{likes,playlists,recents,plays,canvasTrack,canvasAlbum,coverTrack,coverAlbum}/<clave> = { v: valor, t: hora }  (t negativa = borrado)
  // usersync/<usuario>/ts = hora del servidor del último cambio (los demás aparatos lo consultan para saber si deben bajar datos)
  // Solo cuenta quien tiene la sesión iniciada con esa cuenta; el nombre de usuario sale siempre de la sesión, nunca del mensaje.
  const SYNC_COLS = new Set(['likes', 'playlists', 'recents', 'plays', 'canvasTrack', 'canvasAlbum', 'coverTrack', 'coverAlbum', 'coverArtist', 'colorAlbum']);
  const SYNC_KEY = /^[^.$#\[\]\/\u0000-\u001f]{1,400}$/;
  async function syncTs() {
    if (!me) throw new Error('Inicia sesión primero.');
    const v = await db('GET', `usersync/${me}/ts`);
    return typeof v === 'number' ? v : 0;
  }
  async function syncAll() {
    if (!me) throw new Error('Inicia sesión primero.');
    const v = await db('GET', `usersync/${me}`);
    return v && typeof v === 'object' ? v : {};
  }
  async function syncPush(batch) {
    if (!me) throw new Error('Inicia sesión primero.');
    const name = me;
    const upd = {};
    if (batch && typeof batch === 'object') {
      for (const col of Object.keys(batch)) {
        const m = batch[col];
        if (!SYNC_COLS.has(col) || !m || typeof m !== 'object') continue;
        for (const k of Object.keys(m)) {
          const e = m[k];
          if (!SYNC_KEY.test(k) || !e || typeof e !== 'object' || !Number.isFinite(Number(e.t))) continue;
          upd[`${col}/${k}`] = e.v === undefined ? { t: Number(e.t) } : { v: e.v, t: Number(e.t) };
        }
      }
    }
    if (!Object.keys(upd).length) return syncTs();
    if (JSON.stringify(upd).length > 3 * 1024 * 1024) throw new Error('Demasiados datos para guardar en la nube.');
    upd.ts = { '.sv': 'timestamp' };
    await db('PATCH', `usersync/${name}`, upd);
    return syncTs();
  }

  function stop() { stopLoops(); flush(); }

  return {
    init, resume, stop, flush, configChanged, snapshot,
    register, login, logout, addFriend, respond, removeFriend, send, history, markRead, setNowPlaying, setSharing,
    getProfile, saveProfile, setImage, publishPlaylists, weekStatsGet, weekStatsPublish, wrappedPubPut, wrappedPubGet, wrappedGet, wrappedPut, syncTs, syncAll, syncPush, recover, changePassword, newRecoveryCode, deleteAccount, cancelRequest,
    isLogged: () => !!me
  };
}
