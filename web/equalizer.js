'use strict';
/* LocalFy · Ecualizador de 5 bandas + refuerzo de graves.
   Android: usa el ecualizador nativo del sistema sobre ExoPlayer (MediaService.java, cmd «eq»).
   iPhone / navegador: usa Web Audio (filtros biquad) sobre el <audio>; el grafo se crea solo la primera vez que lo activas. */
(function () {
  const DOC = document;
  const KEY = 'lf_eq';
  const BANDS = [['60 Hz', 60], ['230 Hz', 230], ['910 Hz', 910], ['3,6 kHz', 3600], ['14 kHz', 14000]];
  const PRESETS = {
    'Plano': [0, 0, 0, 0, 0], 'Graves': [7, 5, 1, 0, 0], 'Agudos': [0, 0, 1, 5, 7], 'Rock': [5, 3, -2, 3, 5],
    'Pop': [-1, 3, 5, 3, -1], 'Electrónica': [6, 4, 0, 3, 5], 'Hip-hop': [6, 5, 1, 2, 3], 'Vocal': [-3, 0, 5, 4, 1],
    'Clásica': [4, 2, -1, 2, 4], 'Acústico': [3, 2, 2, 3, 2]
  };
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  let st = { on: false, g: [0, 0, 0, 0, 0], bass: 0, preset: 'Plano' };
  try { const o = JSON.parse(localStorage.getItem(KEY) || 'null'); if (o && Array.isArray(o.g) && o.g.length === 5) st = Object.assign(st, o); } catch { /* sin datos */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { /* ignorar */ } };
  const toast = (m) => { try { typeof window.toast === 'function' ? window.toast(m) : (typeof toast0 === 'function' && toast0(m)); } catch { /* ignorar */ } };

  // ---------- Motor nativo (Android) ----------
  let Media = null;
  try {
    const cap = window.Capacitor;
    if (cap && cap.getPlatform && cap.getPlatform() === 'android') Media = (cap.Plugins && cap.Plugins.LocalFyMedia) || (cap.registerPlugin && cap.registerPlugin('LocalFyMedia'));
  } catch { Media = null; }
  const cfgStr = () => `${st.on ? 1 : 0};${st.g.map((v) => Math.round(v * 10) / 10).join(',')};${Math.round(st.bass)}`;
  function pushNative() { if (Media) { try { Media.engine({ cmd: 'eq', eq: cfgStr() }).catch(() => {}); } catch { /* ignorar */ } } }

  // ---------- Motor web (iPhone / navegador) ----------
  const W = { ctx: null, src: null, f: [], bass: null, pre: null, ok: false, failed: false };
  function buildWeb() {
    if (W.ok) return true; if (W.failed) return false;
    try {
      const a = window.audio || (typeof audio !== 'undefined' ? audio : null); if (!a || a.__native) { W.failed = true; return false; }
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) { W.failed = true; return false; }
      const s = String(a.currentSrc || a.src || '');
      if (/^https?:/i.test(s) && !a.crossOrigin) {   // sin CORS el sonido saldría mudo: se recarga la canción con CORS
        const t = a.currentTime, was = !a.paused; a.crossOrigin = 'anonymous'; a.src = s;
        a.addEventListener('loadedmetadata', () => { try { a.currentTime = t; } catch { /* ignorar */ } if (was) a.play().catch(() => {}); }, { once: true });
      }
      W.ctx = new AC(); W.src = W.ctx.createMediaElementSource(a);
      W.f = BANDS.map((b, i) => { const f = W.ctx.createBiquadFilter(); f.type = i === 0 ? 'lowshelf' : i === 4 ? 'highshelf' : 'peaking'; f.frequency.value = b[1]; f.Q.value = 1.1; f.gain.value = 0; return f; });
      W.bass = W.ctx.createBiquadFilter(); W.bass.type = 'lowshelf'; W.bass.frequency.value = 90; W.bass.gain.value = 0;
      W.pre = W.ctx.createGain();
      let n = W.src; [...W.f, W.bass, W.pre].forEach((x) => { n.connect(x); n = x; }); n.connect(W.ctx.destination);
      W.ok = true; return true;
    } catch (e) { console.error('EQ web', e); W.failed = true; return false; }
  }
  function applyWeb() {
    if (!st.on && !W.ok) return;
    if (!buildWeb()) { if (st.on) toast('Este navegador no permite el ecualizador'); return; }
    try {
      if (W.ctx.state === 'suspended') W.ctx.resume();
      const on = st.on, peak = Math.max(0, ...st.g, st.bass / 100 * 8);
      W.f.forEach((f, i) => { f.gain.value = on ? st.g[i] : 0; });
      W.bass.gain.value = on ? st.bass / 100 * 8 : 0;
      W.pre.gain.value = on ? Math.pow(10, -peak / 20) : 1;   // evita saturar cuando subes bandas
    } catch (e) { console.error('EQ web', e); }
  }
  function apply() { if (Media) pushNative(); else applyWeb(); }

  // ---------- Interfaz ----------
  let ui = null;
  function close() { if (ui) { ui.remove(); ui = null; } }
  function matchPreset() { st.preset = Object.keys(PRESETS).find((k) => PRESETS[k].every((v, i) => v === st.g[i]) && st.bass === 0) || 'Personalizado'; }
  function open() {
    close();
    ui = DOC.createElement('div'); ui.className = 'lfeq';
    ui.innerHTML = `<div class="lfeq-card" role="dialog" aria-label="Ecualizador">
      <div class="lfeq-h"><b>Ecualizador</b><label class="lfeq-sw"><input type="checkbox" id="lfeq-on"><i></i></label></div>
      <div class="lfeq-pre" id="lfeq-pre"></div>
      <div class="lfeq-bands" id="lfeq-bands"></div>
      <div class="lfeq-bass"><span>Refuerzo de graves</span><input type="range" id="lfeq-bass" min="0" max="100" step="1"><em id="lfeq-bv"></em></div>
      <p class="lfeq-note">${Media ? 'Usa el ecualizador del sistema Android: suena también con la pantalla apagada.' : 'Se aplica con el navegador. Si no oyes cambios, pausa y vuelve a reproducir la canción.'}</p>
      <div class="lfeq-acts"><button id="lfeq-rs">Restablecer</button><button id="lfeq-ok" class="p">Listo</button></div></div>`;
    DOC.body.appendChild(ui);
    ui.addEventListener('click', (e) => { if (e.target === ui) close(); });
    const $ = (s) => ui.querySelector(s);
    const on = $('#lfeq-on'), pre = $('#lfeq-pre'), bands = $('#lfeq-bands'), bass = $('#lfeq-bass'), bv = $('#lfeq-bv');
    const paint = () => {
      on.checked = st.on; ui.classList.toggle('off', !st.on);
      pre.innerHTML = Object.keys(PRESETS).concat(st.preset === 'Personalizado' ? ['Personalizado'] : []).map((k) => `<button data-p="${k}" class="${k === st.preset ? 'on' : ''}">${k}</button>`).join('');
      bands.querySelectorAll('input').forEach((r, i) => { r.value = st.g[i]; bands.querySelectorAll('em')[i].textContent = (st.g[i] > 0 ? '+' : '') + st.g[i]; });
      bass.value = st.bass; bv.textContent = Math.round(st.bass) + '%';
    };
    bands.innerHTML = BANDS.map((b, i) => `<div class="lfeq-b"><em></em><div class="lfeq-s"><input type="range" min="-12" max="12" step="1" data-i="${i}" aria-label="${b[0]}"></div><span>${b[0]}</span></div>`).join('');
    paint();
    on.onchange = () => { st.on = on.checked; save(); apply(); paint(); };
    pre.onclick = (e) => { const b = e.target.closest('[data-p]'); if (!b) return; const k = b.dataset.p; if (PRESETS[k]) { st.g = PRESETS[k].slice(); st.bass = 0; st.preset = k; if (!st.on) st.on = true; save(); apply(); paint(); } };
    bands.oninput = (e) => { const r = e.target.closest('input'); if (!r) return; st.g[Number(r.dataset.i)] = Number(r.value); if (!st.on) st.on = true; matchPreset(); save(); apply(); paint(); };
    bass.oninput = () => { st.bass = Number(bass.value); if (!st.on) st.on = true; matchPreset(); save(); apply(); paint(); };
    $('#lfeq-rs').onclick = () => { st.g = [0, 0, 0, 0, 0]; st.bass = 0; st.preset = 'Plano'; save(); apply(); paint(); };
    $('#lfeq-ok').onclick = close;
  }

  // Botón en el reproductor (escritorio) y reenvío de la configuración al motor nativo
  function addBtn() {
    const q = DOC.getElementById('btnQueue'); if (!q || DOC.getElementById('btnEq')) return;
    const b = DOC.createElement('button'); b.className = 'icon-btn'; b.id = 'btnEq'; b.title = 'Ecualizador';
    b.innerHTML = '<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor"><path d="M3 1h1.4v6H3zm0 8h1.4v6H3zM1.5 7h4.4v2H1.5zM7.3 1h1.4v2.5H7.3zm0 4.5h1.4V15H7.3zM5.8 3.5h4.4v2H5.8zM11.6 1H13v7.5h-1.4zm0 9.5H13V15h-1.4zM10.1 8.5h4.4v2h-4.4z"/></svg>';
    b.onclick = open; q.parentNode.insertBefore(b, q);
  }
  function boot() {
    addBtn(); if (Media && st.on) pushNative();
    try { const a = window.audio || (typeof audio !== 'undefined' ? audio : null); if (a) a.addEventListener('loadedmetadata', () => { if (Media && st.on) pushNative(); else if (!Media && W.ok) applyWeb(); }); } catch { /* ignorar */ }
    if (!Media && st.on) {   // en navegador, el contexto de audio solo arranca con un toque
      const once = () => { applyWeb(); removeEventListener('pointerdown', once, true); };
      addEventListener('pointerdown', once, true);
    }
  }
  if (DOC.readyState === 'loading') DOC.addEventListener('DOMContentLoaded', () => setTimeout(boot, 800)); else setTimeout(boot, 800);
  window.LFEQ = { open, close, apply, state: () => st };
})();
