'use strict';
/* ============================================================
   LocalFy · Ambientación por temporada
   Cada mes cambia el color de la app, aparece una cinta decorativa arriba y caen detalles de la época.
   Se enciende/apaga en Ajustes → «Ambientación de temporada» (S.season) y se puede probar otra época (S.seasonPick).
   Las figuras de corazón, estrella y nota musical salen del paquete «Flat Color Icons» (icons8, licencia MIT / Good Boy);
   el resto (copos, pétalos, hojas, calabazas…) están dibujadas aquí mismo. Todo se mueve con transform/opacity (GPU).
   ============================================================ */
(function () {
  // ---------- Figuras (SVG 48×48 de un solo trazo, con el color que pida cada temporada) ----------
  const SHAPES = {
    snow: (c) => `<g stroke="${c}" stroke-width="3.4" stroke-linecap="round" fill="none"><path d="M24 4v40M7 14l34 20M7 34l34-20"/><path d="M24 10l-5-4M24 10l5-4M24 38l-5 4M24 38l5 4"/></g>`,
    heart: (c) => `<path fill="${c}" d="M34,9c-4.2,0-7.9,2.1-10,5.4C21.9,11.1,18.2,9,14,9C7.4,9,2,14.4,2,21c0,11.9,22,24,22,24s22-12,22-24C46,14.4,40.6,9,34,9z"/>`,
    star: (c) => `<polygon fill="${c}" transform="translate(24 24) scale(1.75) translate(-24 -23)" points="24,11 27.9,18.9 36.6,20.2 30.3,26.3 31.8,35 24,30.9 16.2,35 17.7,26.3 11.4,20.2 20.1,18.9"/>`,
    note: (c) => `<g fill="${c}"><circle cx="19" cy="33" r="9"/><polygon points="24,6 24,33 28,33 28,14 39,17 39,10"/></g>`,
    petal: (c) => `<ellipse cx="24" cy="24" rx="9" ry="17" fill="${c}" transform="rotate(35 24 24)"/><ellipse cx="21" cy="19" rx="2.6" ry="8" fill="#fff" opacity=".35" transform="rotate(35 24 24)"/>`,
    flower: (c, c2) => {
      let p = '';
      for (let i = 0; i < 5; i++) { const a = (i * 72 - 90) * Math.PI / 180; p += `<circle cx="${(24 + 11 * Math.cos(a)).toFixed(1)}" cy="${(24 + 11 * Math.sin(a)).toFixed(1)}" r="8.5" fill="${c}"/>`; }
      return p + `<circle cx="24" cy="24" r="6" fill="${c2 || '#ffd54f'}"/>`;
    },
    leaf: (c) => `<path d="M8 40C8 18 20 8 42 6c-1 22-10 34-30 34z" fill="${c}"/><path d="M10 38L32 16" stroke="#000" stroke-opacity=".25" stroke-width="2.5" fill="none"/>`,
    pumpkin: () => `<rect x="22" y="4" width="5" height="9" rx="2" fill="#4caf50"/><ellipse cx="24" cy="29" rx="19" ry="15" fill="#e66a00"/><ellipse cx="15" cy="29" rx="8" ry="14.5" fill="#ff9a2e"/><ellipse cx="33" cy="29" rx="8" ry="14.5" fill="#ff9a2e"/><ellipse cx="24" cy="29" rx="6" ry="15" fill="#ff8a1c"/><path d="M14 27l5-5 3 6zM34 27l-5-5-3 6z" fill="#2b1500"/><path d="M15 35q9 6 18 0l-3-3-3 2-3-2-3 2-3-2z" fill="#2b1500"/>`,
    bat: (c) => `<path fill="${c}" d="M24 14c-1.5 0-2.5 1.5-3 3C17 14 10 13 3 17c3 2 4 5 4 8 3-2 6-1 8 2 1.5-2 3.5-2.5 5-1l4 6 4-6c1.5-1.5 3.5-1 5 1 2-3 5-4 8-2 0-3 1-6 4-8-7-4-14-3-18 0-.5-1.5-1.5-3-3-3z"/>`,
    confetti: (c) => `<rect x="15" y="6" width="18" height="36" rx="3" fill="${c}"/>`,
    orb: (c) => `<defs><radialGradient id="g"><stop offset="0" stop-color="${c}"/><stop offset=".4" stop-color="${c}" stop-opacity=".45"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient></defs><circle cx="24" cy="24" r="24" fill="url(#g)"/>`,
    bubble: (c) => `<circle cx="24" cy="24" r="20" fill="${c}" fill-opacity=".12" stroke="${c}" stroke-width="2.5"/><path d="M13 19a12 12 0 0 1 8-8" stroke="#fff" stroke-width="3" stroke-linecap="round" fill="none" opacity=".8"/>`,
    spark: (c) => `<g stroke="${c}" stroke-width="3.4" stroke-linecap="round"><path d="M24 4v10M24 34v10M4 24h10M34 24h10M10 10l7 7M31 31l7 7M38 10l-7 7M17 31l-7 7"/></g><circle cx="24" cy="24" r="3.5" fill="#fff"/>`,
    sun: (c) => `<circle cx="24" cy="24" r="10" fill="${c}"/><g stroke="${c}" stroke-width="3.4" stroke-linecap="round"><path d="M24 4v6M24 38v6M4 24h6M38 24h6M10 10l4 4M34 34l4 4M38 10l-4 4M14 34l-4 4"/></g>`,
    flame: () => `<path d="M24 4c6 8 10 13 10 20a10 10 0 0 1-20 0c0-4 2-7 4-9 0 3 2 5 4 5 0-6-1-10 2-16z" fill="#ffb300"/><path d="M24 26c3 3 5 5 5 8a5 5 0 0 1-10 0c0-3 3-5 5-8z" fill="#ff7043"/>`
  };
  const RAINBOW = ['#ff4d4d', '#ff9f1c', '#ffe14d', '#3ddc84', '#4d9dff', '#b26bff'];

  // mode: fall (cae) · rise (sube) · twinkle (aparece y brilla en su sitio)
  // parts: [figura, colores, modo, tamaño mín, tamaño máx]
  const SEASONS = {
    verano: {
      name: 'Verano', month: 'Enero', emoji: '☀️', accent: '#ffb300', accent2: '#ffd54f', rgb: '255,179,0', greet: '☀️ ¡Llegó el verano!',
      strip: 'linear-gradient(90deg,#ff7a00,#ffb300,#ffe14d,#2ec4e6,#2ec4e6)', tint: 'radial-gradient(60% 38% at 100% 0%,rgba(255,179,0,.16),transparent 70%),radial-gradient(70% 30% at 0 100%,rgba(46,196,230,.10),transparent 70%)',
      parts: [['bubble', ['#7fe3ff', '#ffffff'], 'rise', 14, 30], ['sun', ['#ffd54f'], 'twinkle', 16, 26], ['orb', ['#ffd54f', '#ffb300'], 'twinkle', 26, 46]]
    },
    amor: {
      name: 'Mes del amor', month: 'Febrero', emoji: '💖', accent: '#ff5c8a', accent2: '#ff85a8', rgb: '255,92,138', greet: '💖 Febrero, mes del amor',
      strip: 'linear-gradient(90deg,#ff5c8a,#ff2d55,#ff5c8a)', tint: 'radial-gradient(60% 38% at 0 0,rgba(255,92,138,.18),transparent 70%),radial-gradient(60% 38% at 100% 100%,rgba(255,45,85,.12),transparent 70%)',
      parts: [['heart', ['#ff5c8a', '#ff2d55', '#ff8fb1', '#f44336'], 'rise', 14, 30], ['orb', ['#ff8fb1'], 'twinkle', 24, 40]]
    },
    primavera: {
      name: 'Primavera', month: 'Marzo y abril', emoji: '🌸', accent: '#8be04e', accent2: '#aef07a', rgb: '139,224,78', greet: '🌸 ¡Bienvenida, primavera!',
      strip: 'linear-gradient(90deg,#8be04e,#ffb3d1,#ffd54f,#8be04e)', tint: 'radial-gradient(60% 38% at 100% 0%,rgba(255,179,209,.14),transparent 70%),radial-gradient(60% 38% at 0 100%,rgba(139,224,78,.12),transparent 70%)',
      parts: [['petal', ['#ffb3d1', '#ffc9de', '#ff9ec4'], 'fall', 14, 26], ['flower', ['#ffb3d1', '#fff2a8', '#ffffff'], 'fall', 16, 26], ['leaf', ['#8be04e', '#6cc23a'], 'fall', 14, 22]]
    },
    madre: {
      name: 'Mes de la madre', month: 'Mayo', emoji: '🌷', accent: '#ff8fc7', accent2: '#ffb0d8', rgb: '255,143,199', greet: '🌷 Mayo, mes de la madre',
      strip: 'linear-gradient(90deg,#ff8fc7,#ffb0d8,#d6a8ff,#ff8fc7)', tint: 'radial-gradient(60% 38% at 0 0,rgba(255,143,199,.17),transparent 70%),radial-gradient(60% 38% at 100% 100%,rgba(214,168,255,.12),transparent 70%)',
      parts: [['flower', ['#ff8fc7', '#ffb0d8', '#d6a8ff', '#ffffff'], 'fall', 16, 28], ['petal', ['#ffb0d8', '#ff8fc7'], 'fall', 14, 24], ['heart', ['#ff8fc7', '#ff5c8a'], 'rise', 12, 22]]
    },
    orgullo: {
      name: 'Mes del orgullo', month: 'Junio', emoji: '🏳️‍🌈', accent: '#c77dff', accent2: '#dca6ff', rgb: '199,125,255', greet: '🏳️‍🌈 Junio, mes del orgullo',
      strip: 'linear-gradient(90deg,#ff4d4d 0 16.6%,#ff9f1c 16.6% 33.3%,#ffe14d 33.3% 50%,#3ddc84 50% 66.6%,#4d9dff 66.6% 83.3%,#b26bff 83.3%)', tint: 'radial-gradient(60% 36% at 0 0,rgba(255,77,77,.10),transparent 70%),radial-gradient(60% 36% at 100% 0,rgba(77,157,255,.12),transparent 70%),radial-gradient(60% 36% at 50% 100%,rgba(61,220,132,.08),transparent 70%)',
      parts: [['heart', RAINBOW, 'rise', 14, 28], ['star', RAINBOW, 'twinkle', 14, 24], ['confetti', RAINBOW, 'fall', 8, 14]]
    },
    amistad: {
      name: 'Mes de la amistad', month: 'Julio', emoji: '🤝', accent: '#2ec4b6', accent2: '#5eddd0', rgb: '46,196,182', greet: '🤝 Julio, mes de la amistad',
      strip: 'linear-gradient(90deg,#2ec4b6,#ffd23f,#ff8fab,#2ec4b6)', tint: 'radial-gradient(60% 38% at 100% 0%,rgba(46,196,182,.15),transparent 70%),radial-gradient(60% 38% at 0 100%,rgba(255,210,63,.10),transparent 70%)',
      parts: [['star', ['#ffd23f', '#ffe680'], 'twinkle', 14, 24], ['heart', ['#ff8fab', '#2ec4b6'], 'rise', 12, 22], ['note', ['#2ec4b6', '#ffd23f', '#ff8fab'], 'rise', 14, 24]]
    },
    agostinas: {
      name: 'Fiestas Agostinas', month: 'Agosto', emoji: '🎆', accent: '#ff6b35', accent2: '#ff9466', rgb: '255,107,53', greet: '🎆 ¡Fiestas Agostinas!',
      strip: 'linear-gradient(90deg,#ff6b35,#ffd23f,#2ec4e6,#ff4d8d,#ff6b35)', tint: 'radial-gradient(60% 36% at 50% 0,rgba(255,107,53,.16),transparent 70%),radial-gradient(60% 36% at 0 100%,rgba(255,77,141,.10),transparent 70%)',
      parts: [['confetti', ['#ff6b35', '#ffd23f', '#2ec4e6', '#ff4d8d', '#ffffff'], 'fall', 8, 14], ['spark', ['#ffd23f', '#ff6b35', '#ff4d8d', '#2ec4e6'], 'twinkle', 22, 40], ['star', ['#ffd23f'], 'twinkle', 12, 20]]
    },
    independencia: {
      name: 'Independencia de El Salvador', month: 'Septiembre', emoji: '🇸🇻', accent: '#4d8dff', accent2: '#7fadff', rgb: '77,141,255', greet: '🇸🇻 ¡Viva El Salvador! Mes de la independencia',
      strip: 'linear-gradient(#0f47af 0 33%,#ffffff 33% 66%,#0f47af 66%)', stripH: 6, tint: 'radial-gradient(60% 36% at 0 0,rgba(77,141,255,.16),transparent 70%),radial-gradient(60% 36% at 100% 100%,rgba(255,255,255,.07),transparent 70%)',
      parts: [['confetti', ['#4d8dff', '#ffffff', '#0f47af'], 'fall', 8, 14], ['star', ['#ffffff', '#7fadff'], 'twinkle', 12, 22], ['spark', ['#ffffff', '#4d8dff'], 'twinkle', 20, 34]]
    },
    halloween: {
      name: 'Halloween', month: 'Octubre', emoji: '🎃', accent: '#ff7a1a', accent2: '#ff9d4d', rgb: '255,122,26', greet: '🎃 ¡Feliz Halloween!',
      strip: 'linear-gradient(90deg,#ff7a1a,#7b2cbf,#ff7a1a,#7b2cbf)', tint: 'radial-gradient(60% 38% at 0 0,rgba(123,44,191,.20),transparent 70%),radial-gradient(60% 38% at 100% 100%,rgba(255,122,26,.12),transparent 70%)',
      parts: [['bat', ['#8a5cd6', '#6a3fb5'], 'fall', 22, 36], ['pumpkin', ['#ff7a1a'], 'fall', 18, 30], ['leaf', ['#ff7a1a', '#c0561b', '#ffb347'], 'fall', 14, 24], ['orb', ['#ff7a1a'], 'twinkle', 22, 38]]
    },
    difuntos: {
      name: 'Mes de los difuntos', month: 'Noviembre', emoji: '🕯️', accent: '#ffa63d', accent2: '#ffc070', rgb: '255,166,61', greet: '🕯️ Noviembre, mes de los difuntos',
      strip: 'linear-gradient(90deg,#ffa63d,#ffd54f,#9b6bd6,#ffa63d)', tint: 'radial-gradient(60% 38% at 50% 100%,rgba(255,166,61,.16),transparent 70%),radial-gradient(60% 38% at 100% 0,rgba(155,107,214,.12),transparent 70%)',
      parts: [['flower', ['#ffa63d', '#ffb74d', '#ffcc66'], 'fall', 16, 26], ['petal', ['#ffa63d', '#ffcc66'], 'fall', 12, 22], ['orb', ['#ffd54f', '#ffa63d'], 'twinkle', 24, 42], ['flame', ['#ffb300'], 'twinkle', 14, 20]]
    },
    navidad: {
      name: 'Navidad', month: 'Diciembre', emoji: '🎄', accent: '#ff4d5a', accent2: '#ff7a84', rgb: '255,77,90', greet: '🎄 ¡Feliz Navidad!', lights: true,
      strip: '', tint: 'radial-gradient(60% 38% at 0 0,rgba(255,77,90,.15),transparent 70%),radial-gradient(60% 38% at 100% 100%,rgba(46,232,114,.09),transparent 70%)',
      parts: [['snow', ['#ffffff', '#dbeeff'], 'fall', 12, 26], ['star', ['#ffd54f'], 'twinkle', 12, 20], ['orb', ['#ffffff'], 'twinkle', 18, 30]]
    }
  };
  const ORDER = ['verano', 'amor', 'primavera', 'madre', 'orgullo', 'amistad', 'agostinas', 'independencia', 'halloween', 'difuntos', 'navidad'];
  const BY_MONTH = ['verano', 'amor', 'primavera', 'primavera', 'madre', 'orgullo', 'amistad', 'agostinas', 'independencia', 'halloween', 'difuntos', 'navidad'];

  const cache = new Map();
  const svgUrl = (inner) => 'url("data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">' + inner + '</svg>') + '")';
  function shapeUrl(shape, color, color2) {
    const k = shape + color + (color2 || '');
    if (!cache.has(k)) cache.set(k, svgUrl(SHAPES[shape](color, color2)));
    return cache.get(k);
  }
  // Foco de colores para la cinta de Navidad: dos juegos que se alternan
  function lightsTile(offset) {
    const cols = ['#ff4d5a', '#2ee872', '#ffd54f', '#4d9dff'];
    let b = '';
    for (let i = 0; i < 4; i++) {
      const x = 18 + i * 36 + (offset ? 18 : 0);
      if (x > 144) continue;
      b += `<circle cx="${x}" cy="12" r="5" fill="${cols[(i + (offset ? 2 : 0)) % 4]}"/><rect x="${x - 2}" y="4" width="4" height="4" fill="#2b2b2b"/>`;
    }
    return 'url("data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="144" height="20" viewBox="0 0 144 20">' + (offset ? '' : '<path d="M0 3Q18 9 36 3T72 3T108 3T144 3" fill="none" stroke="#2b2b2b" stroke-width="2"/>') + b + '</svg>') + '")';
  }

  const rnd = (a, b) => a + Math.random() * (b - a);
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const hex = (s) => (s || '').toLowerCase();

  let layer = null, strip = null, activeKey = '', activeSig = '';

  function ensureDom() {
    if (!layer) { layer = document.createElement('div'); layer.id = 'season-fx'; layer.setAttribute('aria-hidden', 'true'); document.body.appendChild(layer); }
    if (!strip) { strip = document.createElement('div'); strip.id = 'season-strip'; strip.setAttribute('aria-hidden', 'true'); document.body.appendChild(strip); }
  }

  function currentKey() {
    const S_ = (typeof S !== 'undefined') ? S : {};
    if (S_.season === false) return '';
    const p = S_.seasonPick;
    if (p && SEASONS[p]) return p;
    return BY_MONTH[new Date().getMonth()];
  }

  function build(key) {
    const s = SEASONS[key];
    ensureDom();
    layer.textContent = '';
    layer.style.background = s.tint;
    const small = window.matchMedia && window.matchMedia('(max-width:700px)').matches;
    let n = small ? 20 : 30;
    if (window.__lfLite) n = Math.ceil(n / 2);
    const total = s.parts.length;
    const frag = document.createDocumentFragment();
    for (let i = 0; i < n; i++) {
      const [shape, colors, mode, smin, smax] = s.parts[i % total];
      const color = pick(colors);
      const el = document.createElement('i');
      el.className = 'sp ' + mode;
      el.style.backgroundImage = shapeUrl(shape, color, shape === 'flower' ? pick(['#ffd54f', '#fff', '#ff8a3d']) : undefined);
      const size = rnd(smin, smax);
      el.style.setProperty('--s', size.toFixed(1) + 'px');
      el.style.setProperty('--x', rnd(0, 96).toFixed(1) + '%');
      el.style.setProperty('--y', rnd(6, 88).toFixed(1) + '%');
      el.style.setProperty('--d', (mode === 'twinkle' ? rnd(3.2, 7) : rnd(11, 22)).toFixed(1) + 's');
      el.style.setProperty('--dl', (-rnd(0, 20)).toFixed(1) + 's');          // retraso negativo: ya están repartidos desde el primer segundo
      el.style.setProperty('--sw', rnd(-70, 70).toFixed(0) + 'px');
      el.style.setProperty('--r', rnd(-300, 300).toFixed(0) + 'deg');
      el.style.setProperty('--o', (mode === 'twinkle' ? rnd(.55, .95) : rnd(.6, .92)).toFixed(2));
      frag.appendChild(el);
    }
    layer.appendChild(frag);

    strip.className = s.lights ? 'lights' : '';
    strip.style.background = s.lights ? '' : s.strip;
    strip.style.height = s.lights ? '' : (s.stripH || 3) + 'px';
    strip.style.setProperty('--la', s.lights ? lightsTile(false) : 'none');
    strip.style.setProperty('--lb', s.lights ? lightsTile(true) : 'none');
  }

  function clear() {
    const b = document.body;
    b.classList.remove('season-on');
    b.removeAttribute('data-season');
    ['--green', '--green2', '--s-rgb', '--s-emoji'].forEach((v) => b.style.removeProperty(v));
    if (layer) layer.textContent = '';
    if (strip) { strip.className = ''; strip.style.background = 'none'; }
    activeKey = ''; activeSig = '';
  }

  function greetOnce(key, force) {
    try {
      const day = new Date().toISOString().slice(0, 10);
      const k = 'lf-season-greet';
      if (!force && localStorage.getItem(k) === day + key) return;
      localStorage.setItem(k, day + key);
      if (typeof toast === 'function') toast(SEASONS[key].greet);
    } catch { /* sin almacenamiento */ }
  }

  // opts.toast: mostrar el saludo al cambiar de época desde Ajustes
  function apply(opts) {
    if (!document.body) return;
    const key = currentKey();
    if (!key) { clear(); return; }
    const s = SEASONS[key];
    const sig = key + '|' + (window.__lfLite ? 1 : 0);
    const b = document.body;
    if (sig !== activeSig) {
      b.classList.add('season-on');
      b.setAttribute('data-season', key);
      b.style.setProperty('--green', s.accent);
      b.style.setProperty('--green2', s.accent2);
      b.style.setProperty('--s-rgb', s.rgb);
      b.style.setProperty('--s-emoji', '"' + s.emoji + '"');
      build(key);
      const first = !activeSig;
      activeKey = key; activeSig = sig;
      if (opts && opts.toast) greetOnce(key, true);
      else if (first) setTimeout(() => { if (activeKey === key) greetOnce(key, false); }, 4800);   // después de la pantalla de inicio
    } else if (opts && opts.toast) greetOnce(key, true);
  }

  // Si la app se queda abierta y cambia el mes, se actualiza sola
  const recheck = () => { try { apply(); } catch { /* ignorar */ } };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) recheck(); });
  setInterval(recheck, 30 * 60 * 1000);

  window.Seasons = {
    apply,
    current: () => activeKey,
    list: () => ORDER.map((k) => ({ key: k, name: SEASONS[k].name, month: SEASONS[k].month, emoji: SEASONS[k].emoji })),
    autoKey: () => BY_MONTH[new Date().getMonth()],
    name: (k) => (SEASONS[k] ? SEASONS[k].name : '')
  };
  void hex;
})();
