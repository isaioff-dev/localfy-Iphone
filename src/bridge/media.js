// Música fuera de la app (Android): notificación con controles, pantalla bloqueada, audífonos,
// llamadas y segundo plano. El audio lo sigue reproduciendo la interfaz; el servicio nativo (MediaService.java)
// refleja su estado y le manda las órdenes (play, pausa, siguiente, anterior, adelantar).
import { registerPlugin } from '@capacitor/core';
import { kvGet, kvSet } from './store.js';
import { coverFileUri, saveCover, hasCover, coverRef } from './covers.js';
import { sha1hex } from './util.js';

const Media = (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.LocalFyMedia) || registerPlugin('LocalFyMedia');
const noop = () => {};

export const bgStatus = () => Media.batteryStatus().catch(() => ({ ignoring: false, brand: '' }));
export const bgRequest = () => Media.requestIgnoreBattery().catch(noop);
// Abre WhatsApp (o WhatsApp Business) con el texto listo para elegir el chat. { ok:false } si no está instalado
export const shareWhatsApp = (text) => Media.shareWhatsApp({ text: String(text || '') }).catch(() => ({ ok: false }));

// Mantiene la pantalla encendida mientras LocalFy está abierta
export const keepAwake = (on) => Media.keepAwake({ on: !!on }).catch(noop);
// Comparte una imagen (JPEG en base64). pkg = 'whatsapp' abre WhatsApp directo; vacío = menú de Android
export const shareImage = (data, text, pkg) => Media.shareImage({ data: String(data || ''), text: String(text || ''), pkg: pkg || '' }).catch(() => ({ ok: false }));

// ----- Mensajes de amigos: notificaciones del teléfono -----
export const notifyMessage = (m) => Media.notifyMessage({ id: String(m.id || ''), friend: String(m.friend || ''), display: String(m.display || ''), text: String(m.text || '') }).catch(noop);
export const clearMsgNotif = (friend) => Media.clearMessages({ friend: String(friend || '') }).catch(noop);
let watchSig = '';
// Enciende/apaga el servicio que avisa con la app cerrada (solo habla con Android si algo cambió)
export async function messageWatch({ on, url, user }) {
  const sig = [!!on, url || '', user || ''].join('|');
  if (sig === watchSig) return;
  watchSig = sig;
  if (on) await Media.requestNotifications().catch(noop);   // Android 13+: pide el permiso de notificaciones (solo pregunta si aún no se decidió)
  return Media.messageWatch({ on: !!on, url: String(url || ''), user: String(user || '') }).catch(noop);
}
// Tocar la notificación de un mensaje abre el chat de ese amigo (también si la app estaba cerrada)
export function onOpenChat(cb) {
  const go = () => Media.takeOpenChat().then((r) => { if (r && r.friend) cb(r.friend); }).catch(noop);
  Media.addListener('openChat', go);
  go();
}

export function initMedia() {
  let cur = null;               // { title, artist, album, cover } de la canción actual
  let audio = null;
  let timer = 0, endTimer = 0;
  let duckPrev = null;
  let asked = false;

  const player = () => window.__lfPlayer || null;

  function push() {
    timer = 0;
    if (!audio || !cur) return;
    const ended = audio.ended;
    // Entre una canción y la siguiente se mantiene «reproduciendo» para no soltar el servicio ni el bloqueo de pantalla
    const playing = !audio.paused || ended;
    const buffering = playing && (ended || audio.readyState < 3);
    Media.update({
      ...cur,
      playing, buffering,
      position: ended ? 0 : (audio.currentTime || 0),
      duration: Number.isFinite(audio.duration) ? audio.duration : 0
    }).catch(noop);
  }
  const schedule = (ms = 120) => { if (!timer) timer = setTimeout(push, ms); };

  function hook(a) {
    audio = a;
    for (const ev of ['play', 'pause', 'seeked', 'loadedmetadata', 'durationchange', 'waiting', 'playing', 'emptied', 'ratechange']) a.addEventListener(ev, () => schedule());
    a.addEventListener('ended', () => {
      schedule();
      clearTimeout(endTimer);
      // Si tras unos segundos no empezó otra canción (fin de la lista), se refleja la pausa
      endTimer = setTimeout(() => { if (audio.paused) push(); }, 4000);
    });
    a.addEventListener('play', async () => {
      if (asked) return;
      asked = true;
      if (await kvGet('notifAsked', false)) return;
      kvSet('notifAsked', true);
      Media.requestNotifications().catch(noop);   // Android 13+: permiso para mostrar la notificación
    });
  }
  if (window.__lfAudio) hook(window.__lfAudio);
  else document.addEventListener('lf-audio', () => hook(window.__lfAudio), { once: true });

  // La interfaz avisa cuando cambia la canción
  // Las portadas personalizadas llegan como data URL: se guardan como archivo para que la notificación y la pantalla bloqueada las muestren
  async function customCover(dataUrl) {
    const m = /^data:image\/[a-z]+;base64,(.+)$/i.exec(dataUrl);
    if (!m) return '';
    const name = 'cust_' + sha1hex(dataUrl).slice(0, 16) + '.jpg';
    if (!hasCover(coverRef(name))) {
      const bin = atob(m[1]); const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      if (!(await saveCover(name, bytes))) return '';
    }
    return coverFileUri(name);
  }
  window.__lfNativeTrack = (t) => {
    if (!t) return;
    const c = String(t.cover || '');
    const mine = { title: t.title || '', artist: t.artist || '', album: t.album || '', cover: c.startsWith('lfcov:') ? coverFileUri(c.slice(6)) : '' };
    cur = mine;
    schedule(60);
    if (c.startsWith('data:image/')) customCover(c).then((u) => { if (u && cur === mine) { mine.cover = u; schedule(60); } }).catch(() => {});
  };

  // Órdenes que llegan de la notificación, la pantalla bloqueada, los audífonos y el sistema
  Media.addListener('action', (e) => {
    const p = player();
    if (!p || !e) return;
    switch (e.action) {
      case 'play': p.play(); break;
      case 'pause': case 'stop':
        // Una pausa por «foco de audio» justo después de darle play es un choque con el audio del WebView, no una orden real
        if (e.source === 'focus' && p.recentPlay && p.recentPlay(3000)) break;
        p.pause(); break;
      case 'next': p.next(); break;
      case 'previous': p.prev(); break;
      case 'seek': if (typeof e.position === 'number') p.seek(e.position); break;
      default: break;
    }
  });

  // Aviso corto de otra app (navegación, mensaje): baja el volumen y lo devuelve después
  Media.addListener('duck', (e) => {
    if (!audio) return;
    if (e && e.on) { if (duckPrev === null) { duckPrev = audio.volume; audio.volume = duckPrev * 0.3; } }
    else if (duckPrev !== null) { audio.volume = duckPrev; duckPrev = null; }
  });
}
