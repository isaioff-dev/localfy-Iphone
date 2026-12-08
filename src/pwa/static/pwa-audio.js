// Audio de la PWA en iPhone (se carga justo después de app.js).
// 1) Controles de pantalla bloqueada solo cuando ya suena. 2) Precarga de la siguiente canción y cambio de src en el mismo instante.
// 3) Un audio silencioso mantiene viva la sesión mientras la música está en pausa.
(function () {
  var a = window.__lfAudio; if (!a) return;
  var KEEP_MAX_MIN = 0;            // 0 = sin límite; pon p. ej. 30 para soltar la sesión tras 30 min en pausa
  var started = false, ms = navigator.mediaSession;
  a.preload = 'auto';

  // ----- 1) Media Session -----
  function state() { if (started && ms) { try { ms.playbackState = a.paused ? 'paused' : 'playing'; } catch (e) { /* ignorar */ } } }
  a.addEventListener('playing', function () { if (!started) { started = true; if (window.__lfMsFlush) window.__lfMsFlush(); } state(); });
  a.addEventListener('play', state); a.addEventListener('pause', state);
  var lastPos = 0;
  a.addEventListener('timeupdate', function () {
    var n = Date.now(); if (!started || !ms || !ms.setPositionState || n - lastPos < 1000) return; lastPos = n;
    var d = a.duration; if (!isFinite(d) || d <= 0) return;
    try { ms.setPositionState({ duration: d, playbackRate: a.playbackRate || 1, position: Math.min(a.currentTime || 0, d) }); } catch (e) { /* ignorar */ }
  });

  // ----- 2) Precarga de la siguiente canción -----
  var MAX = 60e6, MIME = { mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac', ogg: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav' };
  var c = { url: null, obj: null, ctl: null }, cur = null;
  function drop() { if (c.ctl) { try { c.ctl.abort(); } catch (e) { /* ignorar */ } } if (c.obj) URL.revokeObjectURL(c.obj); c.url = c.obj = c.ctl = null; }
  function preload() {
    var u = null; try { u = window.__lfNextUrl && window.__lfNextUrl(); } catch (e) { /* sin cola */ }
    if (!u || /^(blob|data):/i.test(u) || u === c.url) return;
    drop(); c.url = u; var ctl = c.ctl = new AbortController();
    fetch(u, { signal: ctl.signal }).then(function (r) {
      if (!r.ok || Number(r.headers.get('content-length') || 0) > MAX) throw new Error('no');
      return r.blob();
    }).then(function (b) {
      if (c.url !== u || b.size > MAX) return;
      var ext = ((/\.([a-z0-9]+)(?:\?|$)/i.exec(u.split('?')[0]) || [])[1] || '').toLowerCase();
      c.obj = URL.createObjectURL(new Blob([b], { type: b.type || MIME[ext] || 'audio/mpeg' }));
    }).catch(function () { if (c.url === u) c.url = null; });
  }
  // app.js asigna audio.src dentro del evento 'ended': si la siguiente ya está descargada, se entrega su blob al instante
  var d = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'src');
  Object.defineProperty(a, 'src', {
    configurable: true,
    get: function () { return d.get.call(a); },
    set: function (v) {
      var old = cur, use = v;
      if (c.obj && v === c.url) { use = c.obj; cur = c.obj; c.url = c.obj = c.ctl = null; } else cur = null;
      d.set.call(a, use);
      if (old && old !== cur) URL.revokeObjectURL(old);
    }
  });
  // La precarga baja la canción siguiente ENTERA: si empezaba mientras la actual aún se estaba descargando, las dos competían por la red
  // y la música se entrecortaba. Ahora solo arranca cuando la actual ya está completa en memoria o faltan menos de 40 s.
  function bufEnd() { try { var b = a.buffered; return b.length ? b.end(b.length - 1) : 0; } catch (e) { return 0; } }
  function maybePreload() {
    var d = a.duration; if (!isFinite(d) || d <= 0 || a.paused) return;
    if (bufEnd() >= d - 1 || d - a.currentTime < 40) preload();
  }
  var lastCheck = 0;
  a.addEventListener('progress', function () { var n = Date.now(); if (n - lastCheck < 2000) return; lastCheck = n; maybePreload(); });
  a.addEventListener('timeupdate', function () { var n = Date.now(); if (n - lastCheck < 2000) return; lastCheck = n; maybePreload(); });

  // ----- 2b) Recuperar cortes: si el audio se queda esperando datos más de 7 s (red que parpadea, pantalla bloqueada), se reengancha donde iba -----
  var stT = 0;
  function recover() {
    if (a.paused || a.ended || a.readyState >= 3 || navigator.onLine === false) return;
    var t = a.currentTime, s = d.get.call(a); if (!s) return;
    a.addEventListener('loadedmetadata', function () { try { a.currentTime = t; } catch (e) { /* ignorar */ } a.play().catch(function () { /* ignorar */ }); }, { once: true });
    d.set.call(a, s);
  }
  a.addEventListener('waiting', function () { clearTimeout(stT); stT = setTimeout(recover, 7000); });
  ['playing', 'canplay', 'pause', 'ended', 'emptied', 'seeking'].forEach(function (ev) { a.addEventListener(ev, function () { clearTimeout(stT); }); });

  // ----- 3) Mantener viva la sesión en pausa -----
  var sil = null, kt = 0;
  function silent() {
    if (sil) return sil;
    var SR = 44100, n = SR * 2, b = new Uint8Array(44 + n), v = new DataView(b.buffer), w = function (o, t) { for (var i = 0; i < t.length; i++) b[o + i] = t.charCodeAt(i); };
    w(0, 'RIFF'); v.setUint32(4, 36 + n, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, SR, true); v.setUint32(28, SR * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n, true);   // 1 s de silencio 16 bits (ceros)
    sil = new Audio(); sil.loop = true; sil.setAttribute('playsinline', ''); sil.src = URL.createObjectURL(new Blob([b], { type: 'audio/wav' }));
    return sil;
  }
  a.addEventListener('pause', function () {
    if (!started || a.ended) return;
    silent().play().catch(function () { /* sin permiso: se reintenta en el siguiente gesto */ });
    clearTimeout(kt); if (KEEP_MAX_MIN > 0) kt = setTimeout(function () { if (sil) sil.pause(); }, KEEP_MAX_MIN * 60e3);
  });
  function stopSil() { clearTimeout(kt); if (sil && !sil.paused) sil.pause(); }
  a.addEventListener('play', stopSil); a.addEventListener('playing', stopSil);
})();
