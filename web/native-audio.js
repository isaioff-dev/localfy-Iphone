// Motor de audio nativo (Android): imita la parte de HTMLAudioElement que usa la interfaz,
// pero el sonido lo reproduce Media3 ExoPlayer dentro del servicio en primer plano (MediaService.java).
// Así el audio ya no depende del WebView, que Android frena al apagar la pantalla.
// Fuera de Android (o si falta el plugin) app.js usa el <audio> normal.
(function () {
  const cap = window.Capacitor;
  let Media = null;
  try {
    if (cap && cap.getPlatform && cap.getPlatform() === 'android') {
      Media = (cap.Plugins && cap.Plugins.LocalFyMedia) || (cap.registerPlugin && cap.registerPlugin('LocalFyMedia'));
    }
  } catch (e) { Media = null; }
  if (!Media) return;

  // Los archivos del teléfono llegan como https://localhost/_capacitor_file_/... (solo los entiende el WebView)
  const toNativeUrl = (u) => {
    u = String(u || '');
    const m = /^https?:\/\/localhost\/_capacitor_(file|content)_(\/.*)$/i.exec(u);
    if (!m) return u;
    return m[1] === 'file' ? 'file://' + m[2] : 'content:/' + m[2];
  };

  class NativeAudio extends EventTarget {
    constructor() {
      super();
      this.__native = true;
      this.preload = 'auto';
      this._src = '';          // lo que pidió la interfaz
      this._url = '';          // lo que está cargado en ExoPlayer
      this._loaded = false;    // ExoPlayer tiene una canción cargada
      this._pw = false;        // «play» pedido (como el estado de reproducción de un <audio>)
      this._ended = false;
      this._error = null;
      this._state = 'idle';    // idle | buffering | ready | ended
      this._pos = 0; this._posAt = 0; this._dur = 0;
      this._vol = 1;
      this._pendingLoad = false;
      this._startPos = 0;
      this._adoptable = false; // ExoPlayer pasó solo a la canción precargada: la siguiente orden de «src» igual no recarga
      this._ignoreZeroUntil = 0;
      this._preUrl = '';
      Media.addListener('engine', (e) => this._onEngine(e || {}));
    }

    // ----- Propiedades como un <audio> -----
    get src() { return this._src; }
    set src(v) {
      v = String(v || '');
      const url = toNativeUrl(v);
      this._src = v;
      this._error = null;
      if (this._adoptable && this._loaded && url === this._url) {
        // La canción ya está sonando por la precarga nativa: solo se sincroniza el estado
        this._adoptable = false;
        this._ended = false;
        this._ignoreZeroUntil = performance.now() + 400;
        this._emit('emptied'); this._emit('loadedmetadata'); this._emit('durationchange');
        return;
      }
      this._adoptable = false;
      this._preUrl = '';
      this._ended = false;
      this._pos = 0; this._posAt = performance.now(); this._dur = 0; this._state = 'buffering';
      this._startPos = 0;
      this._emit('emptied');
      this._scheduleLoad();
    }
    get currentSrc() { return this._src; }
    get paused() { return !this._pw; }
    get ended() { return this._ended; }
    get error() { return this._error; }
    get duration() { return this._dur > 0 ? this._dur : NaN; }
    get readyState() { return this._state === 'ready' ? 4 : this._state === 'buffering' ? 1 : this._state === 'ended' ? 4 : 0; }
    get volume() { return this._vol; }
    set volume(v) {
      v = Math.max(0, Math.min(1, Number(v)));
      if (!Number.isFinite(v)) return;
      this._vol = v;
      if (this._loaded) Media.engine({ cmd: 'volume', value: v }).catch(() => {});
    }
    get currentTime() {
      if (this._pw && this._state === 'ready' && !this._ended) {
        const t = this._pos + (performance.now() - this._posAt) / 1000;
        return this._dur > 0 ? Math.min(t, this._dur) : t;
      }
      return this._pos;
    }
    set currentTime(v) {
      v = Number(v);
      if (!Number.isFinite(v) || v < 0) return;
      if (v === 0 && performance.now() < this._ignoreZeroUntil) return;   // la interfaz «reinicia» la canción recién adoptada
      this._pos = v; this._posAt = performance.now();
      if (this._pendingLoad || !this._loaded) { this._startPos = v; return; }
      this._ended = false;
      Media.engine({ cmd: 'seek', value: v }).catch(() => {});
      this._emit('seeking'); this._emit('seeked'); this._emit('timeupdate');
    }

    // ----- Métodos como un <audio> -----
    play() {
      if (!this._src) return Promise.resolve();
      const was = this._pw;
      this._pw = true;
      if (!was) this._emit('play');
      if (this._pendingLoad) return Promise.resolve();      // la carga pendiente ya sale con «reproducir»
      if (!this._loaded) { this._startPos = this._ended ? 0 : this._pos; this._scheduleLoad(); return Promise.resolve(); }
      if (this._ended) { this._ended = false; this._pos = 0; this._posAt = performance.now(); Media.engine({ cmd: 'seek', value: 0 }).catch(() => {}); }
      Media.engine({ cmd: 'play' }).catch(() => {});
      return Promise.resolve();
    }
    pause() {
      const was = this._pw;
      this._pw = false;
      this._pos = this.currentTime; this._posAt = performance.now();
      if (this._loaded && !this._pendingLoad) Media.engine({ cmd: 'pause' }).catch(() => {});
      if (was) this._emit('pause');
    }
    load() { if (this._src) this._scheduleLoad(); }
    removeAttribute() { }

    // Siguiente canción: ExoPlayer la deja lista y pasa a ella sin depender de la interfaz (sin hueco, con la pantalla apagada)
    preloadNext(url) {
      url = toNativeUrl(url);
      if (url === this._preUrl) return;
      this._preUrl = url;
      if (this._loaded && !this._pendingLoad) Media.engine({ cmd: 'preload', url }).catch(() => {});
    }

    // ----- Internos -----
    _emit(name) { try { this.dispatchEvent(new Event(name)); } catch (e) { /* ignorar */ } }

    // Junta «src» + «play» + «currentTime» de un mismo momento en una sola orden al servicio
    _scheduleLoad() {
      if (this._pendingLoad) return;
      this._pendingLoad = true;
      Promise.resolve().then(() => {
        this._pendingLoad = false;
        const url = toNativeUrl(this._src);
        if (!url) return;
        this._url = url; this._loaded = true;
        this._pos = this._startPos || 0; this._posAt = performance.now();
        Media.engine({ cmd: 'load', url, position: this._startPos || 0, autoplay: this._pw, volume: this._vol })
          .catch(() => {
            this._loaded = false;
            this._error = { code: 4, message: 'No se pudo iniciar el reproductor nativo' };
            this._emit('error');
          });
      });
    }

    _onEngine(e) {
      switch (e.type) {
        case 'state': this._onState(e); break;
        case 'time': this._onTime(e); break;
        case 'transition': {
          // ExoPlayer ya pasó a la canción precargada: la interfaz hace su cambio normal y la reconoce
          this._url = String(e.url || '');
          this._src = this._src && toNativeUrl(this._src) === this._url ? this._src : this._url;
          this._adoptable = true;
          this._pos = 0; this._posAt = performance.now(); this._dur = 0;
          this._preUrl = '';
          this._finishTrack();
          break;
        }
        case 'error': {
          this._error = { code: Number(e.code) || 4, message: String(e.message || 'Error de reproducción') };
          this._state = 'idle';
          this._emit('error');
          break;
        }
        case 'screen': {
          // Pantalla apagada/encendida (lo manda el servicio nativo): la interfaz ahorra CPU mientras está apagada
          window.__lfScreenOff = !e.on;
          try { document.dispatchEvent(new CustomEvent('lf-screen', { detail: { on: !!e.on } })); } catch (err) { /* ignorar */ }
          break;
        }
        case 'released': {
          this._loaded = false; this._adoptable = false; this._preUrl = '';
          this._pos = this.currentTime; this._posAt = performance.now();
          if (this._pw) { this._pw = false; this._emit('pause'); }
          break;
        }
        default: break;
      }
    }

    _finishTrack() {
      // Igual que un <audio>: al terminar pasa a «pausado» y avisa que terminó
      this._ended = true;
      const was = this._pw;
      this._pw = false;
      if (was) this._emit('pause');
      this._emit('ended');
    }

    _onTime(e) {
      if (typeof e.pos === 'number') { this._pos = e.pos; this._posAt = performance.now(); }
      if (typeof e.dur === 'number' && e.dur > 0) this._dur = e.dur;
      this._emit('timeupdate');
    }

    _onState(e) {
      const prevState = this._state;
      if (typeof e.pos === 'number') { this._pos = e.pos; this._posAt = performance.now(); }
      if (typeof e.dur === 'number' && e.dur > 0 && e.dur !== this._dur) { this._dur = e.dur; this._emit('durationchange'); if (!prevState || prevState === 'buffering' || prevState === 'idle') this._emit('loadedmetadata'); }
      this._state = e.state || 'idle';
      if (this._state === 'ended') {
        if (!this._ended) this._finishTrack();
        return;
      }
      if (this._ended) return;                  // eventos viejos mientras la interfaz cambia de canción
      if (this._pendingLoad) return;
      const pw = !!e.pw;
      if (pw !== this._pw) { this._pw = pw; this._emit(pw ? 'play' : 'pause'); }
      if (this._state === 'buffering' && prevState !== 'buffering') this._emit('waiting');
      if (this._state === 'ready' && pw) this._emit('playing');
      this._emit('timeupdate');
    }
  }

  window.__lfNativeAudioClass = NativeAudio;
})();
