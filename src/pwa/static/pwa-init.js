// Ajustes solo de la PWA (se carga justo después del puente y antes de app.js).
(function () {
  var doc = document.documentElement;
  doc.classList.add('pwa');
  // iOS: el audio sigue sonando con la pantalla bloqueada
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) { /* no soportado */ }
  // El <audio> del reproductor es el primero que crea app.js: se guarda para pwa-audio.js
  var NA = window.Audio;
  function LfAudio(src) { var el = new NA(src); if (!window.__lfAudio) window.__lfAudio = el; return el; }
  LfAudio.prototype = NA.prototype; window.Audio = LfAudio;
  // Controles de Media Session: app.js los pide al arrancar, pero se aplican solo cuando el audio ya está sonando (pwa-audio.js)
  try {
    var ms = navigator.mediaSession;
    if (ms && ms.setActionHandler) {
      var orig = ms.setActionHandler.bind(ms), pend = {}, live = false;
      ms.setActionHandler = function (a, f) { if (live) { try { orig(a, f); } catch (e) { /* no soportado */ } } else pend[a] = f; };
      window.__lfMsFlush = function () { if (live) return; live = true; for (var k in pend) { try { orig(k, pend[k]); } catch (e) { /* no soportado */ } } };
    }
  } catch (e) { /* sin Media Session */ }
  var api = window.localfy;
  if (api) {
    delete api.localAddSongs; delete api.localRemoveSong;   // sin canciones locales: app.js oculta esos botones
    api.pickCanvas = async function () { var t = document.getElementById('toast'); if (t) { t.textContent = 'Los canvas del teléfono no están disponibles en la PWA'; t.classList.add('show'); setTimeout(function () { t.classList.remove('show'); }, 2600); } return null; };
  }
  // Oculta lo que no aplica en iPhone (botones y filas de Ajustes / menú)
  var HIDE_BTN = /agregar carpeta|canciones del tel[eé]fono/i, HIDE_ROW = /mantener la pantalla encendida/i, HIDE_ITEM = /canvas del tel[eé]fono/i, queued = false;
  function sweep() {
    queued = false;
    var i, l = document.querySelectorAll('button');
    for (i = 0; i < l.length; i++) if (l[i].style.display !== 'none' && HIDE_BTN.test(l[i].textContent || '')) l[i].style.display = 'none';
    l = document.querySelectorAll('.swrow');
    for (i = 0; i < l.length; i++) if (l[i].style.display !== 'none' && HIDE_ROW.test(l[i].textContent || '')) l[i].style.display = 'none';
    l = document.querySelectorAll('#menuRoot button, #menuRoot li, #menuRoot div');
    for (i = 0; i < l.length; i++) { var t = (l[i].textContent || '').trim(); if (t.length < 60 && l[i].style.display !== 'none' && HIDE_ITEM.test(t) && !l[i].querySelector('button, li')) l[i].style.display = 'none'; }
  }
  new MutationObserver(function () { if (!queued) { queued = true; requestAnimationFrame(sweep); } }).observe(doc, { childList: true, subtree: true });
  // Aviso de instalación: solo iPhone/iPad + Safari + app sin instalar
  function banner() {
    var ua = navigator.userAgent || '';
    var ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    var safari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|GSA/.test(ua);
    var installed = navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
    if (!ios || !safari || installed) return;
    try { if (Date.now() - Number(localStorage.getItem('lf_a2hs') || 0) < 7 * 864e5) return; } catch (e) { /* sin almacenamiento */ }
    var d = document.createElement('div'); d.id = 'a2hs';
    var s = document.createElement('span'); s.textContent = 'Toca Compartir → Añadir a pantalla de inicio';
    var b = document.createElement('button'); b.type = 'button'; b.setAttribute('aria-label', 'Cerrar'); b.textContent = '✕';
    b.onclick = function () { try { localStorage.setItem('lf_a2hs', String(Date.now())); } catch (e) { /* ignorar */ } d.remove(); };
    d.appendChild(s); d.appendChild(b); document.body.appendChild(d);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', banner); else banner();
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    // Actualización: cuando una versión nueva toma el control, la app se recarga sola (si suena música, espera a la próxima apertura)
    var hadCtl = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (!hadCtl) { hadCtl = true; return; }
      var a = window.__lfAudio;
      if (a && !a.paused) return;
      location.reload();
    });
    addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').then(function (reg) {
        // La app instalada casi nunca se cierra del todo: se busca versión nueva cada vez que vuelve a primer plano (máx. 1 vez por hora)
        var last = Date.now();
        document.addEventListener('visibilitychange', function () {
          if (document.hidden || navigator.onLine === false || Date.now() - last < 36e5) return;
          last = Date.now(); try { reg.update(); } catch (e) { /* sin red */ }
        });
      }).catch(function () {});
    });
  }
})();
