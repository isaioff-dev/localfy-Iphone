// LocalFy · Compartir letra estilo Spotify.
// Eliges hasta 6 líneas de la letra, ves la tarjeta (portada, colores de la canción) y la mandas por WhatsApp,
// por otra app, o a un amigo dentro de LocalFy (llega como tarjeta en el chat).
(() => {
  const MAXL = 6;
  const PAL = [
    { k: 'auto', n: 'Canción' },
    { k: 'g', n: 'Verde', c: ['#1ed760', '#0a5c2a'], fg: '#04140a' },
    { k: 'p', n: 'Morado', c: ['#a06bff', '#3a1a8c'], fg: '#ffffff' },
    { k: 'o', n: 'Naranja', c: ['#ff9a3d', '#b3361a'], fg: '#1a0a02' },
    { k: 'r', n: 'Rosa', c: ['#ff5fa2', '#7a0f4a'], fg: '#ffffff' },
    { k: 'b', n: 'Azul', c: ['#3da5ff', '#0d2f8a'], fg: '#ffffff' },
    { k: 'd', n: 'Negro', c: ['#2b2b2b', '#000000'], fg: '#ffffff' }
  ];
  const hex2rgb = (h) => { const m = /^#?([0-9a-f]{6})$/i.exec(h || ''); if (!m) return null; const n = parseInt(m[1], 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
  const rgb2hex = (r, g, b) => '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
  const mix = (a, b, t) => rgb2hex(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
  const lum = (c) => (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;

  // Colores finales de la tarjeta: { c1, c2, fg }
  function colors(t, key) {
    const p = PAL.find((x) => x.k === key);
    if (p && p.c) return { c1: p.c[0], c2: p.c[1], fg: p.fg };
    const base = hex2rgb(t && t.color) || [30, 215, 96];
    const c1 = lum(base) < 0.25 ? mix(base, [255, 255, 255], 0.25) : mix(base, [0, 0, 0], 0.12);   // muy oscuros: se aclaran un poco
    return { c1, c2: mix(base, [0, 0, 0], 0.55), fg: lum(hex2rgb(c1)) > 0.62 ? '#0b0b0b' : '#ffffff' };
  }

  function lyricItems() {
    const out = [];
    if (L.synced) L.synced.forEach((ln, i) => { const s = String(ln.text || '').trim(); if (s) out.push({ i, text: s }); });
    else if (L.plain) L.plain.split(/\r?\n/).forEach((ln, i) => { const s = ln.trim(); if (s) out.push({ i, text: s }); });
    return out;
  }

  const loadImg = (url) => new Promise((res) => {
    if (!url) { res(null); return; }
    const im = new Image();
    const to = setTimeout(() => res(null), 3500);
    im.onload = () => { clearTimeout(to); res(im); };
    im.onerror = () => { clearTimeout(to); res(null); };
    im.src = url;
  });

  const rr = (g, x, y, w, h, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };

  function wrap(g, text, maxW) {
    const words = text.split(/\s+/); const lines = []; let cur = '';
    for (const w of words) {
      const test = cur ? cur + ' ' + w : w;
      if (g.measureText(test).width <= maxW || !cur) cur = test; else { lines.push(cur); cur = w; }
    }
    if (cur) lines.push(cur);
    return lines;
  }

  // Dibuja la tarjeta (1080×1350) y devuelve true si usó la portada
  function draw(canvas, t, texts, col, img) {
    const W = 1080, H = 1350;
    canvas.width = W; canvas.height = H;
    const g = canvas.getContext('2d');
    const bg = g.createLinearGradient(0, 0, W * 0.8, H);
    bg.addColorStop(0, col.c1); bg.addColorStop(1, col.c2);
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    // brillo suave arriba a la derecha y sombra abajo
    const gl = g.createRadialGradient(W * 0.85, H * 0.08, 20, W * 0.85, H * 0.08, W * 0.7);
    gl.addColorStop(0, 'rgba(255,255,255,.22)'); gl.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gl; g.fillRect(0, 0, W, H);
    const sh = g.createLinearGradient(0, H * 0.6, 0, H);
    sh.addColorStop(0, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,0,.28)');
    g.fillStyle = sh; g.fillRect(0, H * 0.6, W, H * 0.4);

    const FONT = '"Plus Jakarta Sans","Space Grotesk",system-ui,sans-serif';
    // portada + título + artista
    const cs = 150, cx = 80, cy = 84;
    if (img) {
      g.save(); g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = 30; g.shadowOffsetY = 10;
      rr(g, cx, cy, cs, cs, 18); g.fillStyle = '#000'; g.fill(); g.restore();
      g.save(); rr(g, cx, cy, cs, cs, 18); g.clip(); g.drawImage(img, cx, cy, cs, cs); g.restore();
    }
    const tx = img ? cx + cs + 28 : cx;
    g.fillStyle = col.fg; g.textBaseline = 'alphabetic';
    g.font = `800 40px ${FONT}`;
    const tl = wrap(g, t.title || '', W - tx - 80).slice(0, 2);
    let ty = cy + 62 - (tl.length - 1) * 22;
    tl.forEach((s, i) => g.fillText(s + (i === 1 && tl.length === 2 && wrap(g, t.title, W - tx - 80).length > 2 ? '…' : ''), tx, ty + i * 48));
    g.globalAlpha = 0.78; g.font = `600 32px ${FONT}`;
    g.fillText(String(t.artist || '').slice(0, 40), tx, ty + tl.length * 48 + 4);
    g.globalAlpha = 1;

    // letra: se busca el tamaño de letra más grande que quepa
    const areaTop = 330, areaBot = H - 170, maxW = W - 160;
    let size = 78, laid = [];
    for (; size >= 38; size -= 4) {
      g.font = `800 ${size}px ${FONT}`;
      laid = texts.map((s) => wrap(g, s, maxW));
      const total = laid.reduce((n, a) => n + a.length, 0) * size * 1.22 + (texts.length - 1) * size * 0.22;
      if (total <= areaBot - areaTop) break;
    }
    const lh = size * 1.22, gap = size * 0.22;
    const total = laid.reduce((n, a) => n + a.length, 0) * lh + (texts.length - 1) * gap;
    let y = areaTop + Math.max(0, (areaBot - areaTop - total) / 2) + size * 0.9;
    g.fillStyle = col.fg;
    g.font = `800 ${size}px ${FONT}`;
    laid.forEach((arr) => { arr.forEach((s) => { g.fillText(s, 80, y); y += lh; }); y += gap; });

    // pie: marca
    g.globalAlpha = 0.85; g.font = `800 34px ${FONT}`; g.fillStyle = col.fg;
    g.fillText('♪ LocalFy', 80, H - 80);
    g.globalAlpha = 1;
  }

  async function open() {
    const t = getTrack(currentId());
    if (!t) { toast('Reproduce una canción primero'); return; }
    const items = lyricItems();
    if (!items.length) { toast('Esta canción no tiene letra para compartir'); return; }

    let pal = 'auto';
    const sel = new Set();
    const start = L.synced && L.idx >= 0 ? items.findIndex((x) => x.i >= L.idx) : 0;
    const s0 = start >= 0 ? start : 0;
    sel.add(s0); if (items[s0 + 1]) sel.add(s0 + 1);

    const canvas = h('canvas', { class: 'ls-canvas' });
    const list = h('div', { class: 'ls-list' });
    const pals = h('div', { class: 'ls-pals' });
    const note = h('div', { class: 'ls-note' }, '');
    let img = null, imgLoaded = false, noCover = false, token = 0;

    const texts = () => items.map((x, k) => (sel.has(k) ? x.text : null)).filter(Boolean);
    async function paint() {
      const my = ++token;
      if (!imgLoaded) { try { await document.fonts.load('800 40px "Plus Jakarta Sans"'); } catch { /* sigue con otra fuente */ } img = noCover ? null : await loadImg(t.cover ? fileUrl(t.cover) : ''); imgLoaded = true; }
      if (my !== token) return;
      const tx = texts();
      if (!tx.length) { canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height); return; }
      draw(canvas, t, tx, colors(t, pal), noCover ? null : img);
    }
    function paintList() {
      list.innerHTML = '';
      items.forEach((x, k) => {
        list.append(h('button', { class: 'ls-line' + (sel.has(k) ? ' on' : ''), onClick: () => {
          if (sel.has(k)) sel.delete(k);
          else { if (sel.size >= MAXL) { toast(`Máximo ${MAXL} líneas`); return; } sel.add(k); }
          paintList(); paint();
        } }, x.text));
      });
      note.textContent = sel.size ? `${sel.size} de ${MAXL} líneas elegidas` : 'Toca las líneas que quieras compartir';
    }
    function paintPals() {
      pals.innerHTML = '';
      PAL.forEach((p) => {
        const c = colors(t, p.k);
        pals.append(h('button', { class: 'ls-pal' + (pal === p.k ? ' on' : ''), title: p.n, style: { background: `linear-gradient(135deg, ${c.c1}, ${c.c2})` }, onClick: () => { pal = p.k; paintPals(); paint(); } }));
      });
    }

    // Convierte la tarjeta en JPEG (base64). Si la portada «ensucia» el lienzo, se reintenta sin ella.
    async function jpeg() {
      await paint();
      try { return canvas.toDataURL('image/jpeg', 0.92).split(',')[1]; }
      catch { noCover = true; imgLoaded = false; await paint(); return canvas.toDataURL('image/jpeg', 0.92).split(',')[1]; }
    }
    const caption = () => `${t.title} — ${t.artist}`;
    async function shareImg(pkg) {
      if (!sel.size) { toast('Elige al menos una línea'); return; }
      let b64 = '';
      try { b64 = await jpeg(); } catch { toast('No se pudo crear la imagen'); return; }
      if (api.shareImage) {
        let r = await api.shareImage(b64, '', pkg);
        if (!(r && r.ok) && pkg) { toast('No se encontró WhatsApp: se abre el menú para compartir'); r = await api.shareImage(b64, '', ''); }
        if (r && r.ok) return;
      }
      try {   // navegador / sin plugin
        const bin = atob(b64); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
        const f = new File([u8], 'letra.jpg', { type: 'image/jpeg' });
        if (navigator.canShare && navigator.canShare({ files: [f] })) { await navigator.share({ files: [f], text: caption() }); return; }
      } catch { /* cancelado */ }
      toast('Compartir imágenes solo funciona en la app de Android');
    }
    function toFriend() {
      const sn = window.Social && window.Social.snap && window.Social.snap();
      if (!sel.size) { toast('Elige al menos una línea'); return; }
      if (!sn || !sn.me) { toast('Entra a tu cuenta en Amigos para enviar dentro de LocalFy'); return; }
      if (!sn.friends || !sn.friends.length) { toast('Aún no tienes amigos agregados'); return; }
      const c = colors(t, pal);
      const payload = { lines: texts(), title: t.title, artist: t.artist, album: t.album, src: t.remote ? t.path : '', color: c.c1 };
      const body = h('div', { class: 'ls-friends' }, sn.friends.map((f) => h('button', { class: 'sc-pickrow', onClick: async () => {
        closeFr();
        if (window.Social && window.Social.sendLyric) await window.Social.sendLyric(f.name, payload);
      } }, h('div', { class: 'meta' }, h('div', { class: 't' }, f.name)))));
      const closeFr = openModal({ title: 'Enviar la letra a…', body, actions: [{ label: 'Cancelar' }] });
    }

    const body = h('div', { class: 'ls' },
      h('div', { class: 'ls-prev' }, canvas),
      pals, note, list,
      h('div', { class: 'ls-acts' },
        h('button', { class: 'btn green sm', onClick: () => shareImg('whatsapp') }, h('span', null, 'WhatsApp')),
        h('button', { class: 'btn green sm', onClick: toFriend }, h('span', null, 'Amigo en LocalFy')),
        h('button', { class: 'btn ghost sm', onClick: () => shareImg('') }, h('span', null, 'Otras apps'))));
    openModal({ title: 'Compartir letra', body, actions: [{ label: 'Cerrar' }] });
    paintPals(); paintList(); paint();
  }

  window.LyricShare = { open };
})();
