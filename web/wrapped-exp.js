'use strict';
/* ============================================================
   LocalFy – Wrapped EXPERIENCIA (pantalla completa, mini-juegos)
   Se engancha en Wrapped.open (wrapped.js) y usa tus mismos datos.
   Todo lo que se ve son tus fotos reales: portadas de álbum y fotos de artista.
   Si algo falla, wrapped.js vuelve solo al Wrapped clásico.
   ============================================================ */
(function () {
  const DOC = document;
  const $ = (s, e) => (e || DOC).querySelector(s);
  const mk = (tag, cls, parent, html) => { const e = DOC.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; if (parent) parent.appendChild(e); return e; };
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nf = (n) => Number(n || 0).toLocaleString('es');
  const hash = (s) => { let h = 2166136261; s = String(s); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
  const rng = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  const shuffle = (arr, r) => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const pick = (arr, r) => arr[Math.floor(r() * arr.length)];
  const vib = (p) => { try { navigator.vibrate && navigator.vibrate(p); } catch { /* sin vibración */ } };
  const reduce = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };

  // ---------- Color ----------
  const hex2 = (h) => { h = String(h || '').trim(); if (/^#[0-9a-f]{3}$/i.test(h)) h = '#' + h.slice(1).split('').map((c) => c + c).join(''); const m = /^#([0-9a-f]{6})$/i.exec(h); return m ? [0, 2, 4].map((i) => parseInt(m[1].substr(i, 2), 16)) : null; };
  const rgb2hsl = ([r, g, b]) => { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b); let h = 0, s = 0; const l = (mx + mn) / 2; if (mx !== mn) { const d = mx - mn; s = l > .5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; } return [h, s, l]; };
  const hsl2rgb = ([h, s, l]) => { h = ((h % 360) + 360) % 360; const f = (n) => { const k = (n + h / 30) % 12, a = s * Math.min(l, 1 - l); return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); }; return [f(0), f(8), f(4)].map((v) => Math.round(v * 255)); };
  const vivid = (c) => { const [h, s, l] = rgb2hsl(c); return hsl2rgb([h, clamp(s, .45, .95), clamp(l, .34, .56)]); };
  const css = (c, a) => (a == null ? `rgb(${c[0]},${c[1]},${c[2]})` : `rgba(${c[0]},${c[1]},${c[2]},${a})`);
  const fallbackRgb = (seed) => hsl2rgb([hash(seed) % 360, .55, .42]);
  const colCache = new Map();
  function domColor(url) {
    if (!url) return Promise.resolve(null);
    if (colCache.has(url)) return Promise.resolve(colCache.get(url));
    return new Promise((res) => {
      const im = new Image(); im.crossOrigin = 'anonymous';
      const done = (v) => { colCache.set(url, v); res(v); };
      im.onload = () => {
        try {
          const c = DOC.createElement('canvas'); c.width = c.height = 24; const x = c.getContext('2d', { willReadFrequently: true });
          x.drawImage(im, 0, 0, 24, 24); const d = x.getImageData(0, 0, 24, 24).data; let R = 0, G = 0, B = 0, W = 0;
          for (let i = 0; i + 3 < d.length; i += 4) { const r = d[i], g = d[i + 1], b = d[i + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b), sat = mx ? (mx - mn) / mx : 0, lum = (r + g + b) / 3, w = .15 + sat * sat * 2.2 * (lum > 35 && lum < 215 ? 1 : .3); R += r * w; G += g * w; B += b * w; W += w; }
          done(W ? [R / W, G / W, B / W].map(Math.round) : null);
        } catch { done(null); }
      };
      im.onerror = () => done(null);
      im.src = url;
    });
  }

  // ---------- Estado ----------
  let X = null;
  const P = { a: null, bg: null };   // reproductores: fragmento al tocar + música de fondo suave
  const MU = { on: true };
  try { MU.on = localStorage.getItem('lf_wr_music') !== '0'; } catch { /* sin almacenamiento */ }

  // ---------- Audio: fragmentos ----------
  function makeFrag() {
    const o = { a: new Audio(), fade: 0, tok: 0, timer: 0, tid: '', secs: 12, loop: false, vol: .9, onStop: null };
    o.a.preload = 'auto'; try { o.a.playsInline = true; } catch { /* ignorar */ }
    o.ramp = (to, ms, done) => {
      clearInterval(o.fade); const a = o.a, from = a.volume, t0 = performance.now();
      o.fade = setInterval(() => { const k = clamp((performance.now() - t0) / ms, 0, 1); try { a.volume = clamp(from + (to - from) * k, 0, 1); } catch { /* ignorar */ } if (k >= 1) { clearInterval(o.fade); if (done) done(); } }, 50);
    };
    o.stop = (quick) => {
      o.tok++; clearTimeout(o.timer); const a = o.a, was = o.tid; o.tid = '';
      const end = () => { try { a.pause(); } catch { /* ignorar */ } };
      if (quick) { clearInterval(o.fade); end(); } else o.ramp(0, 280, end);
      if (was && o.onStop) o.onStop(was);
    };
    o.play = (tid, opt) => {
      const c = X && X.ctx; if (!c) return false;
      const t = c.findTrack(tid, '', ''); if (!t || !t.path) return false;
      try { if (!t.remote && !t.local && typeof NEEDS_CONVERT !== 'undefined' && typeof extOf === 'function' && NEEDS_CONVERT.has(extOf(t.path))) return false; } catch { /* ignorar */ }
      opt = opt || {}; o.secs = opt.secs || 12; o.vol = opt.vol == null ? .9 : opt.vol; o.loop = !!opt.loop;
      if (o.tid) { const was = o.tid; o.tid = ''; if (o.onStop) o.onStop(was); }
      const tok = ++o.tok; clearTimeout(o.timer); clearInterval(o.fade); o.tid = tid;
      const a = o.a, urls = [fileUrl(t.path), fileUrl(t.path, true)].filter((u, i, A) => u && A.indexOf(u) === i);
      let k = 0, fs = -1;
      const load = () => { const u = urls[k]; if (!u) { o.stop(true); return; } try { a.volume = 0; a.src = u; a.load(); } catch { /* ignorar */ } };
      const seek = () => { if (o.tok !== tok || fs >= 0) return; try { const D = a.duration; if (isFinite(D) && D > 0) { fs = D > 75 ? Math.max(0, Math.min(D * .33, D - 45)) : 0; a.currentTime = fs; } } catch { /* ignorar */ } };
      a.onloadedmetadata = seek; a.oncanplay = seek;
      a.onerror = () => { if (o.tok !== tok) return; k++; load(); go(); };
      a.ontimeupdate = () => { if (o.tok !== tok || fs < 0) return; if (a.currentTime > fs + o.secs + 1.5) { if (o.loop) { try { a.currentTime = fs; } catch { /* ignorar */ } } else o.stop(); } };
      a.onended = () => { if (o.tok !== tok) return; if (o.loop) { try { a.currentTime = Math.max(0, fs); a.play(); } catch { /* ignorar */ } } else o.stop(); };
      const go = () => { try { const pr = a.play(); if (pr && pr.then) pr.then(() => { if (o.tok === tok) o.ramp(o.vol, 500); }).catch(() => { /* bloqueado: se reintenta con el siguiente toque */ }); } catch { /* ignorar */ } };
      load(); go();
      if (!o.loop) o.timer = setTimeout(() => { if (o.tok === tok) o.stop(); }, (o.secs + 1) * 1000);
      return true;
    };
    return o;
  }
  function stopSnip() { if (P.a) P.a.stop(); }
  function duck(on) { if (P.bg && P.bg.tid) P.bg.ramp(on ? .05 : .3, 400); }
  function snip(tid) { try { return snip0(tid); } catch (e) { console.error(e); try { duck(false); } catch { /* ignorar */ } return false; } }
  function snip0(tid) {
    if (!P.a) return false;
    try { if (typeof audio !== 'undefined' && audio && audio.paused === false) { audio.pause(); X.resume = true; } } catch { /* ignorar */ }
    duck(true);
    const ok = P.a.play(tid, { secs: 12, vol: .95 });
    if (!ok) { try { X.ctx.toast('No pude reproducir ese fragmento'); } catch { /* ignorar */ } duck(false); }
    return ok;
  }

  // ---------- Fondo vivo ----------
  function setBg(img, color, seed) {
    if (!X) return;
    const n = X.bgi = 1 - (X.bgi || 0), L = X.layers[n], O = X.layers[1 - n];
    const apply = (c) => {
      if (!X) return; c = vivid(c || fallbackRgb(seed || img || 'x'));
      const h = rgb2hsl(c), c2 = hsl2rgb([h[0] + 38, clamp(h[1], .4, .9), .38]), c3 = hsl2rgb([h[0] - 30, clamp(h[1], .4, .9), .3]);
      L.style.setProperty('--c1', css(c)); L.style.setProperty('--c2', css(c2)); L.style.setProperty('--c3', css(c3));
      X.root.style.setProperty('--ac', `${c[0]},${c[1]},${c[2]}`);
      X.rgb = c;
    };
    const im = $('img', L);
    if (img) { im.src = img; im.style.display = ''; } else im.style.display = 'none';
    const hc = color && hex2(color);
    if (hc) apply(hc); else { apply(null); if (img) domColor(img).then((c) => { if (c && X) apply(c); }); }
    L.classList.add('on'); O.classList.remove('on');
  }

  // ---------- Piezas de UI ----------
  const initials = (s) => { const m = String(s || '').match(/[\p{L}\p{N}]/u); return m ? m[0].toUpperCase() : '♪'; };
  function pic(url, name, cls) {
    if (url) return `<img class="${cls || ''}" src="${esc(url)}" alt="" draggable="false" loading="eager" onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'wx-ph ${cls || ''}',textContent:'${esc(initials(name))}',style:'--h:${hash(name) % 360}'}))">`;
    return `<div class="wx-ph ${cls || ''}" style="--h:${hash(name) % 360}">${esc(initials(name))}</div>`;
  }
  function cta(label, fn, ghost) {
    const b = X.cta;
    if (!label) { b.classList.remove('show'); b.onclick = null; return; }
    b.textContent = label; b.classList.toggle('ghost', !!ghost); b.classList.remove('show'); void b.offsetWidth; b.classList.add('show');
    b.onclick = () => { vib(8); try { fn && fn(); } catch (e) { console.error(e); } };
  }
  function countTo(el, to, ms, fmt, done) {
    const t0 = performance.now(); fmt = fmt || ((v) => nf(Math.round(v)));
    let fin = false;
    const end = () => { if (fin) return; fin = true; if (!X) return; try { el.textContent = fmt(to); } catch { /* ignorar */ } if (done) { try { done(); } catch (e) { console.error(e); } } };
    const step = (now) => {
      if (fin) return;
      if (!X || !el.isConnected) return;
      const k = clamp((now - t0) / ms, 0, 1), e = k === 1 ? 1 : 1 - Math.pow(2, -10 * k);
      el.textContent = fmt(to * e);
      if (k < 1) requestAnimationFrame(step); else end();
    };
    requestAnimationFrame(step);
    setTimeout(end, ms + 700);   // si el aparato frena la animación, igual se sigue
  }
  function burst(urls) {
    const L = X.burst; if (!L) return;
    const n = 22, pool = urls && urls.length ? urls : [''];
    for (let i = 0; i < n; i++) {
      const u = pool[i % pool.length], e = mk('div', 'wx-bp', L);
      if (u) e.innerHTML = `<img src="${esc(u)}" alt="" draggable="false">`; else e.style.background = css(X.rgb || [255, 255, 255]);
      const ang = Math.random() * Math.PI * 2, d = 90 + Math.random() * 190, dx = Math.cos(ang) * d, dy = Math.sin(ang) * d - 60, rot = (Math.random() - .5) * 540, sz = 34 + Math.random() * 30;
      e.style.width = e.style.height = sz + 'px';
      const an = e.animate([{ transform: 'translate(-50%,-50%) scale(.2) rotate(0deg)', opacity: 0 }, { opacity: 1, offset: .15 }, { transform: `translate(calc(-50% + ${dx}px),calc(-50% + ${dy}px)) scale(1) rotate(${rot}deg)`, opacity: 1, offset: .6 }, { transform: `translate(calc(-50% + ${dx * 1.1}px),calc(-50% + ${dy + 120}px)) scale(.8) rotate(${rot * 1.3}deg)`, opacity: 0 }], { duration: 1300 + Math.random() * 700, easing: 'cubic-bezier(.12,.8,.3,1)', fill: 'forwards' });
      an.onfinish = () => e.remove();
    }
  }
  function verdict(ok, big, small, covers) {
    const v = X.vd; v.className = 'wx-vd ' + (ok ? 'ok' : 'no'); v.innerHTML = `<b>${esc(big)}</b><span>${esc(small || '')}</span>`;
    void v.offsetWidth; v.classList.add('show');
    if (ok) { burst(covers); X.root.classList.remove('flash'); void X.root.offsetWidth; X.root.classList.add('flash'); vib([18, 40, 18, 40, 30]); }
    else { X.cur && X.cur.classList.remove('shake'); void (X.cur && X.cur.offsetWidth); X.cur && X.cur.classList.add('shake'); vib([70]); }
    X.root.classList.add('vdon'); clearTimeout(X.vdT); X.vdT = setTimeout(() => { v.classList.remove('show'); X.root.classList.remove('vdon'); }, 1700);
  }
  const OKS = ['¡Acertaste!', '¡Lo sabías!', '¡Directo al clavo!', '¡Qué oído!'];
  const NOS = ['Mmm… casi', 'Uy, casi, casi', 'No era esa…', 'Cerquita, pero no'];
  function score(ok) { X.score.n++; if (ok) X.score.ok++; X.hud.textContent = `${X.score.ok}/${X.score.n}`; X.hud.classList.add('show'); X.hud.classList.remove('pop'); void X.hud.offsetWidth; X.hud.classList.add('pop'); }

  // ---------- Datos ----------
  const T = (id) => (id && X.ctx.getTrack(id)) || null;
  const coverOf = (id) => X.ctx.trackUrl(T(id));
  const artPic = (name, tid) => {
    const c = X.ctx, g = (t) => (t && t.apic ? (typeof fileUrl === 'function' ? fileUrl(t.apic) : t.apic) : '');
    let u = g(T(tid)); if (u) return u;
    const t = (c.S.tracks || []).find((x) => x.apic && c.primaryArtist(x.artist) === name); u = g(t);
    return u || coverOf(tid) || '';
  };
  const libTracks = () => (X.ctx.S.tracks || []).filter((t) => t && t.id && t.title);
  function coverPool() {
    const r = X.ctx.raw, ids = [].concat(r.topSong && r.topSong.id ? [r.topSong.id] : [], r.coverIds || [], (r.top5Songs || []).map((x) => x.id), (r.artistRank || []).map((x) => x.tid));
    const seen = new Set(), out = [];
    for (const id of ids) { const u = coverOf(id); if (u && !seen.has(u)) { seen.add(u); out.push(u); } }
    if (out.length < 6) for (const t of libTracks()) { const u = X.ctx.trackUrl(t); if (u && !seen.has(u)) { seen.add(u); out.push(u); if (out.length >= 12) break; } }
    return out;
  }
  const nice = (n) => { const st = n < 30 ? 5 : n < 100 ? 10 : n < 500 ? 25 : 50; return { st, v: Math.max(st, Math.round(n / st) * st) }; };

  // ---------- Etapas ----------
  function stageShell(el, k, q, cls) {
    el.classList.add(cls || 'wx-col');
    if (k) mk('div', 'wx-k', el, esc(k)).dataset.a = 1;
    if (q) mk('h2', 'wx-h', el, q).dataset.a = 1;
  }
  const hasA = (el) => { let i = 0; el.querySelectorAll('[data-a]').forEach((n) => { n.style.setProperty('--i', i++); }); };

  function stIntro(el) {
    const c = X.ctx, r = c.raw, pool = X.pool, top = pool[0] || '';
    el.classList.add('wx-intro');
    const base = pool.length ? pool : [''];
    const cols = [0, 1, 2].map((ci) => {
      const list = []; for (let i = 0; i < 8; i++) list.push(base[(i * 3 + ci) % base.length]);
      const tiles = list.concat(list).map((u, i) => `<div class="wx-tile">${pic(u, 'L' + i + ci)}</div>`).join('');
      return `<div class="wx-mcol c${ci}"><div class="wx-mtrack">${tiles}</div></div>`;
    }).join('');
    el.innerHTML = `<div class="wx-wall" aria-hidden="true">${cols}</div><div class="wx-wallshade"></div>
      <div class="wx-introtxt"><div class="wx-k" data-a>LOCALFY WRAPPED</div><h1 class="wx-title" data-a>${esc(r.isAnnual ? r.year : 'Q' + r.q + ' ' + r.year)}</h1>
      <p class="wx-lead" data-a>Esto no es una presentación.<br>Aquí juegas, adivinas y escuchas tu año.</p></div>`;
    hasA(el); setBg(top, r.topSong && r.topSong.color, r.topSong && r.topSong.title);
    cta('Empezar', () => {
      try { if (!P.bg && MU.on) { P.bg = makeFrag(); P.bg.play(r.topSong.id, { secs: 26, vol: .3, loop: true }); } } catch (e) { console.error(e); }
      next();
    });
  }

  function hilo(el, o) {
    const cov = (o.covers || []).slice(0, 3);
    stageShell(el, o.k, o.q);
    mk('div', 'wx-trio wx-par', el, cov.map((u, i) => `<div class="wx-tc t${i}">${pic(u, o.k + i)}</div>`).join('')).dataset.a = 1;
    const duo = mk('div', 'wx-duo', el, `<button data-v="more"><i>↑</i><b>Más de</b><em>${esc(o.fmt(o.thresh))}</em></button><button data-v="less"><i>↓</i><b>Menos de</b><em>${esc(o.fmt(o.thresh))}</em></button>`); duo.dataset.a = 1;
    const res = mk('div', 'wx-res', el); hasA(el);
    let locked = false;
    duo.onclick = (e) => {
      const b = e.target.closest('button'); if (!b || locked) return; locked = true; vib(10);
      const ok = (b.dataset.v === 'more') === (o.actual > o.thresh);
      duo.classList.add('gone'); setTimeout(() => duo.remove(), 380);
      res.innerHTML = `<div class="wx-num"><span id="wx-n">0</span><small>${esc(o.unit)}</small></div><div class="wx-wait">${esc(o.wait || 'Contando…')}</div>`;
      res.classList.add('show');
      const n = $('#wx-n', res);
      countTo(n, o.actual, 1900, o.numFmt, () => {
        try {
          score(ok); $('.wx-wait', res).innerHTML = o.sub(ok);
          verdict(ok, pick(ok ? OKS : NOS, Math.random), ok ? '' : o.missTxt, cov);
        } catch (e) { console.error(e); }
        setTimeout(() => cta('Seguir', next), 700);
      });
    };
  }

  function stMinutes(el) {
    const r = X.ctx.raw, mins = r.minutes, useH = mins >= 180, actual = useH ? Math.round(mins / 60) : mins, rd = rng(hash(r.key + 'min'));
    let { st, v } = nice(actual * (rd() < .5 ? 1.2 : .8)); if (v === actual) v += st;
    const prev = X.prevMin;
    const days = (mins / 1440).toFixed(1);
    hilo(el, {
      k: 'JUEGO 1 · TU TIEMPO', q: `¿Escuchaste más de <em>${nf(v)} ${useH ? 'horas' : 'minutos'}</em>?`, thresh: v, actual, unit: useH ? 'horas' : 'minutos', fmt: (n) => `${nf(n)} ${useH ? 'h' : 'min'}`,
      covers: X.pool.slice(0, 3), wait: 'Sumando cada canción…',
      sub: () => { let s = `Son <b>${nf(mins)} minutos</b> · ${days} días con música sonando.`; if (prev > 0) { const pc = Math.round(((mins - prev) / prev) * 100); s += `<br>${pc === 0 ? 'Igual que el periodo anterior.' : (pc > 0 ? '▲ ' + pc + '% más' : '▼ ' + Math.abs(pc) + '% menos') + ' que el periodo anterior.'}`; } return s; },
      missTxt: 'Era más tiempo del que pensabas'
    });
    setBg(X.pool[0], r.topSong.color, 'min');
  }

  function pickGame(el, o) {
    stageShell(el, o.k, o.q);
    const rd = rng(hash(X.ctx.raw.key + o.k)), opts = shuffle(o.opts, rd);
    const grid = mk('div', 'wx-grid ' + (o.round ? 'round' : ''), el, opts.map((x, i) => `<button class="wx-opt" data-i="${i}" style="--i:${i + 2}"><div class="wx-oc">${pic(x.img, x.title)}<div class="wx-eq"><s></s><s></s><s></s><s></s></div></div><b>${esc(x.title)}</b><span>${esc(x.sub)}</span></button>`).join('')); grid.dataset.a = 1;
    const hint = mk('div', 'wx-hint', el, 'Toca una para escuchar un fragmento'); hint.dataset.a = 1;
    const res = mk('div', 'wx-res', el); hasA(el);
    let sel = -1, locked = false;
    P.a.onStop = () => grid.querySelectorAll('.wx-opt.play').forEach((b) => b.classList.remove('play'));
    grid.onclick = (e) => {
      const b = e.target.closest('.wx-opt'); if (!b || locked) return; const i = Number(b.dataset.i); vib(8);
      grid.querySelectorAll('.wx-opt').forEach((n) => n.classList.remove('sel', 'play')); b.classList.add('sel'); sel = i;
      if (snip(opts[i].tid)) b.classList.add('play');
      hint.textContent = o.pickHint(opts[i]);
      cta(o.btn, lock);
    };
    function lock() {
      if (sel < 0 || locked) return; locked = true; cta(null);
      const ok = opts[sel].correct, ci = opts.findIndex((x) => x.correct), win = opts[ci];
      try {
        grid.classList.add('done');
        grid.querySelectorAll('.wx-opt').forEach((b, i) => { b.classList.toggle('win', i === ci); b.classList.toggle('bad', i === sel && !ok); b.classList.remove('sel'); });
        hint.remove();
        setBg(win.img, win.color, win.title);
        score(ok);
        verdict(ok, pick(ok ? OKS : NOS, Math.random), ok ? '' : o.missTxt, [win.img]);
        if (snip(win.tid)) grid.querySelectorAll('.wx-opt')[ci].classList.add('play');
        res.innerHTML = `<div class="wx-rt"><b>${esc(win.title)}</b><span>${esc(win.sub)}</span></div><div class="wx-num sm"><span id="wx-n">0</span><small>${esc(o.unit)}</small></div>`;
        res.classList.add('show'); countTo($('#wx-n', res), o.value, 1400);
      } catch (e) { console.error(e); }
      setTimeout(() => cta('Seguir', next), 900);
    }
  }

  function stSong(el) {
    const c = X.ctx, r = c.raw, rd = rng(hash(r.key + 'songdec'));
    const top = r.topSong, have = new Set([top.id]);
    const mkO = (id, title, artist, plays, correct) => { const t = T(id); return { tid: id, title: c.cut(title, 26), sub: c.cut(artist, 26), img: c.trackUrl(t), color: t && t.color, correct, plays }; };
    const opts = [mkO(top.id, top.title, top.artist, top.plays, true)];
    for (const x of (r.top5Songs || [])) { if (opts.length >= 4) break; if (have.has(x.id) || !T(x.id)) continue; have.add(x.id); opts.push(mkO(x.id, x.title, x.artist, x.plays, false)); }
    if (opts.length < 4) for (const t of shuffle(libTracks().filter((t) => !have.has(t.id) && t.path), rd)) { if (opts.length >= 4) break; have.add(t.id); opts.push(mkO(t.id, t.title, c.primaryArtist(t.artist), 0, false)); }
    if (opts.length < 2) return false;
    const T0 = T(top.id); opts[0].img = opts[0].img || X.pool[0] || '';
    pickGame(el, { k: 'JUEGO 2 · TU CANCIÓN', q: `¿Cuál fue la canción que <em>más escuchaste</em>?`, opts, value: top.plays, unit: top.plays === 1 ? 'reproducción' : 'reproducciones', btn: 'Es esta', pickHint: (x) => `Sonando: ${x.title}. ¿Es tu #1?`, missTxt: 'Esta era tu canción #1' });
    setBg(opts[0].img, T0 && T0.color, 'song'); return true;
  }

  function stArtist(el) {
    const c = X.ctx, r = c.raw, rd = rng(hash(r.key + 'artdec')), top = r.topArtist;
    const ranks = r.artistRank || [], tidOf = (n) => { const x = ranks.find((y) => y.name === n); return x ? x.tid : ''; };
    const mkO = (name, tid, correct) => { const t = T(tid); return { tid, title: c.cut(name, 22), sub: '', img: artPic(name, tid), color: t && (t.apicc || t.color), correct }; };
    const opts = [mkO(top.name, top.topTrackId || tidOf(top.name), true)], have = new Set([top.name]);
    for (const x of ranks) { if (opts.length >= 4) break; if (have.has(x.name) || !x.tid) continue; have.add(x.name); opts.push(mkO(x.name, x.tid, false)); }
    if (opts.length < 4) { const seen = new Set(have); for (const t of shuffle(libTracks().filter((t) => t.path), rd)) { if (opts.length >= 4) break; const n = c.primaryArtist(t.artist); if (seen.has(n)) continue; seen.add(n); opts.push(mkO(n, t.id, false)); } }
    if (opts.length < 2 || !opts[0].tid) return false;
    pickGame(el, { k: 'JUEGO 3 · TU ARTISTA', q: `¿Quién fue tu <em>artista #1</em>?`, opts, round: true, value: top.minutes, unit: 'minutos escuchados', btn: 'Es él / ella', pickHint: (x) => `Sonando algo de ${x.title}. ¿Es tu #1?`, missTxt: 'Tu artista #1 era otro' });
    setBg(opts[0].img, opts[0].color, 'artist'); return true;
  }

  function stTop5(el) {
    const r = X.ctx.raw, list = (r.top5Songs || []).slice(0, 5); if (list.length < 3) return false;
    stageShell(el, 'TU TOP', `Tus <em>${list.length} canciones</em> del periodo`);
    const box = mk('div', 'wx-rows', el); box.dataset.a = 1;
    // de la última a la primera: se revelan de abajo hacia arriba
    list.forEach((x, i) => {
      const u = coverOf(x.id), row = mk('button', 'wx-row hid', box, `<span class="wx-rk">${i + 1}</span><div class="wx-rc">${pic(u, x.title)}<div class="wx-eq"><s></s><s></s><s></s><s></s></div></div><div class="wx-rm"><b>${esc(X.ctx.cut(x.title, 30))}</b><span>${esc(X.ctx.cut(x.artist, 28))} · ${nf(x.plays)} ${x.plays === 1 ? 'vez' : 'veces'}</span></div>`);
      row.dataset.i = i;
    });
    hasA(el);
    let shown = list.length;
    P.a.onStop = () => box.querySelectorAll('.wx-row.play').forEach((b) => b.classList.remove('play'));
    box.onclick = (e) => {
      const b = e.target.closest('.wx-row'); if (!b || b.classList.contains('hid')) return; const i = Number(b.dataset.i);
      box.querySelectorAll('.wx-row').forEach((n) => n.classList.remove('play')); if (snip(list[i].id)) b.classList.add('play'); setBg(coverOf(list[i].id), (T(list[i].id) || {}).color, list[i].title); vib(8);
    };
    const reveal = () => {
      shown--; const row = box.children[shown]; row.classList.remove('hid'); row.classList.add('pop'); vib(14);
      try { setBg(coverOf(list[shown].id), (T(list[shown].id) || {}).color, list[shown].title); } catch (e) { console.error(e); }
      if (shown > 0) cta(`Revelar el #${shown}`, reveal); else { try { burst(list.map((x) => coverOf(x.id)).filter(Boolean)); if (snip(list[0].id)) row.classList.add('play'); } catch (e) { console.error(e); } cta('Seguir', next); }
    };
    cta(`Revelar el #${list.length}`, reveal);
    setBg(coverOf(list[0].id), (T(list[0].id) || {}).color, 'top5');
    return true;
  }

  function stAge(el) {
    const r = X.ctx.raw, yr = r.avgYear, per = r.year; if (!yr || !per) return false;
    const age = clamp(per - yr + 16, 12, 99), rd = rng(hash(r.key + 'age'));
    let v = Math.round(age / 5) * 5; if (Math.abs(v - age) < 2) v += (rd() < .5 ? 5 : -5); v = clamp(v, 15, 95); if (v === age) v += 5;
    const al = r.albumTop, cov = [al ? coverOf(al.tid) : '', ...X.pool].filter(Boolean);
    hilo(el, {
      k: 'JUEGO · TU EDAD MUSICAL', q: `Tu <em>edad musical</em>: ¿tiene más de ${v} años?`, thresh: v, actual: age, unit: 'años', fmt: (n) => `${n} años`,
      covers: cov, wait: 'Calculando la época de tus canciones…',
      sub: () => `El año promedio de lo que escuchas es <b>${yr}</b>.<br>Tu música suena a esa época.`,
      missTxt: age > v ? 'Tu música es más veterana' : 'Tu música es más joven'
    });
    setBg(cov[0], null, 'age'); return true;
  }

  function stHour(el) {
    const c = X.ctx, r = c.raw, ph = r.peakHour, B = [['Madrugada', '00–06 h', 'fa-moon', 0, 5], ['Mañana', '06–12 h', 'fa-mug-saucer', 6, 11], ['Tarde', '12–18 h', 'fa-sun', 12, 17], ['Noche', '18–24 h', 'fa-bolt', 18, 23]];
    const ci = B.findIndex((b) => ph >= b[3] && ph <= b[4]);
    stageShell(el, 'JUEGO · TU HORA', `¿A qué hora suena <em>más tu música</em>?`);
    const trio = mk('div', 'wx-trio wx-par', el, X.pool.slice(0, 3).map((u, i) => `<div class="wx-tc t${i}">${pic(u, 'h' + i)}</div>`).join('')); trio.dataset.a = 1;
    const opts = mk('div', 'wx-time', el, B.map((b, i) => `<button data-i="${i}"><i class="fa-solid ${b[2]}"></i><b>${b[0]}</b><span>${b[1]}</span></button>`).join('')); opts.dataset.a = 1;
    const res = mk('div', 'wx-res', el); hasA(el); let locked = false;
    opts.onclick = (e) => {
      const b = e.target.closest('button'); if (!b || locked) return; locked = true; vib(10);
      const i = Number(b.dataset.i), ok = i === ci;
      opts.querySelectorAll('button').forEach((n, k) => { n.classList.toggle('win', k === ci); n.classList.toggle('bad', k === i && !ok); n.classList.toggle('dim', k !== ci && k !== i); });
      trio.style.display = 'none';
      const bars = (r.hourDist || []).map((v, h) => `<s class="${h === ph ? 'pk' : ''}" style="--h:${Math.max(.04, v)};--d:${h}"></s>`).join('');
      res.innerHTML = `<div class="wx-num sm"><span>${esc(c.hourStr(ph))}</span></div><div class="wx-bars">${bars}</div><div class="wx-wait">${esc((c.ev && c.ev.timeOfDayMode) || '')}</div>`;
      res.classList.add('show'); score(ok);
      verdict(ok, pick(ok ? OKS : NOS, Math.random), ok ? '' : `Tu hora pico: ${c.hourStr(ph)}`, X.pool);
      setTimeout(() => cta('Seguir', next), 800);
    };
    setBg(X.pool[1] || X.pool[0], null, 'hour');
  }

  function stState(el) {
    const c = X.ctx, r = c.raw, s = c.soundState, topA = artPic(r.topArtist.name, r.topArtist.topTrackId) || X.pool[0];
    stageShell(el, 'TU ESTADO SONORO', 'Mantén pulsado para <em>descubrirlo</em>');
    const hold = mk('div', 'wx-hold', el, `<svg viewBox="0 0 100 100"><circle class="bg" cx="50" cy="50" r="47"/><circle class="fg" cx="50" cy="50" r="47" pathLength="100"/></svg><div class="wx-hp">${pic(topA, r.topArtist.name)}</div><span class="wx-ht">Mantén</span>`); hold.dataset.a = 1;
    const res = mk('div', 'wx-res', el); hasA(el);
    const chips = [`${r.streakDays} ${r.streakDays === 1 ? 'día' : 'días'} de racha`, `${r.weekendSharePct}% en fin de semana`, `${r.newTracksPct}% música nueva`].map((t) => `<i>${esc(t)}</i>`).join('');
    let t0 = 0, raf = 0, done = false;
    const loop = (now) => { const k = clamp((now - t0) / 1300, 0, 1); hold.style.setProperty('--p', k * 100); if (k >= 1) return fin(); raf = requestAnimationFrame(loop); };
    const fin = () => {
      if (done) return; done = true; cancelAnimationFrame(raf); vib([30, 40, 60]);
      try {
        hold.classList.add('gone'); $('.wx-h', el).innerHTML = 'Tu estado sonoro es';
        res.innerHTML = `<div class="wx-state">${esc(s.name)}</div><p class="wx-lead">${esc(s.desc)}</p><div class="wx-chips">${chips}</div>`; res.classList.add('show');
        burst([topA]); X.root.classList.remove('flash'); void X.root.offsetWidth; X.root.classList.add('flash');
      } catch (e) { console.error(e); }
      setTimeout(() => cta('Ver mi resumen', next), 700);
    };
    const down = (e) => { if (done) return; e.preventDefault(); try { hold.setPointerCapture(e.pointerId); } catch { /* ignorar */ } t0 = performance.now(); hold.classList.add('hold'); cancelAnimationFrame(raf); raf = requestAnimationFrame(loop); vib(6); };
    const up = () => { if (done) return; cancelAnimationFrame(raf); hold.classList.remove('hold'); hold.style.setProperty('--p', 0); };
    hold.addEventListener('pointerdown', down); ['pointerup', 'pointercancel'].forEach((ev) => hold.addEventListener(ev, up));
    setTimeout(() => { if (X && X.cur === el && !done) cta('Descubrirlo', fin, true); }, 3500);   // respaldo si el dedo no logra mantener
    hold.addEventListener('contextmenu', (e) => e.preventDefault());
    setBg(topA, null, 'state');
  }

  function stFinal(el) {
    const c = X.ctx, r = c.raw, al = r.albumTop, pl1 = (r.playlistRank || [])[0], g1 = r.genreRank && r.genreRank[0] && r.genreRank[0].name !== 'Sin género' ? r.genreRank[0].name : '';
    const q = [
      { k: 'ARTISTA #1', n: r.topArtist.name, u: artPic(r.topArtist.name, r.topArtist.topTrackId), tid: r.topArtist.topTrackId },
      { k: 'CANCIÓN #1', n: r.topSong.title, u: coverOf(r.topSong.id), tid: r.topSong.id },
      { k: 'ÁLBUM #1', n: al ? al.name : '—', u: al ? coverOf(al.tid) : X.pool[1], tid: al ? al.tid : '' },
      pl1 ? { k: 'PLAYLIST #1', n: pl1.name, u: coverOf(pl1.tid), tid: pl1.tid } : { k: 'GÉNERO #1', n: g1 || '—', u: X.pool[2] || X.pool[0], tid: '' }
    ];
    X.quad = q;
    const sc = X.score, msg = sc.n === 0 ? 'Tu año en cuatro portadas' : sc.ok === sc.n ? '¡Pleno! Te conoces al detalle' : sc.ok >= sc.n / 2 ? 'Te conoces bastante bien' : 'Tu música aún te sorprende';
    el.classList.add('wx-col', 'wx-final');
    el.innerHTML = `<div class="wx-k" data-a>${esc(r.period)}</div><h2 class="wx-h" data-a>${esc(msg)}</h2>
      ${sc.n ? `<div class="wx-score" data-a><b>${sc.ok}</b><span>de ${sc.n} aciertos</span></div>` : ''}
      <div class="wx-quad" data-a>${q.map((x, i) => `<button class="wx-qc" data-i="${i}">${pic(x.u, x.n)}<div class="wx-eq"><s></s><s></s><s></s><s></s></div><div class="wx-ql"><span>${esc(x.k)}</span><b>${esc(c.cut(x.n, 20))}</b></div></button>`).join('')}</div>
      <div class="wx-acts" data-a><button data-x="png">Guardar tarjeta</button><button data-x="share">Compartir</button><button data-x="cmp">Comparar con amigos</button><button data-x="again">Jugar otra vez</button><button data-x="classic">Versión clásica</button></div>`;
    hasA(el);
    P.a.onStop = () => el.querySelectorAll('.wx-qc.play').forEach((b) => b.classList.remove('play'));
    el.onclick = (e) => {
      const qb = e.target.closest('.wx-qc');
      if (qb) { const x = q[Number(qb.dataset.i)]; el.querySelectorAll('.wx-qc').forEach((n) => n.classList.remove('play')); if (x.tid && snip(x.tid)) qb.classList.add('play'); setBg(x.u, null, x.n); return; }
      const b = e.target.closest('[data-x]'); if (!b) return; const a = b.dataset.x;
      if (a === 'png' || a === 'share') shareCard(b); else if (a === 'cmp') c.cmp(); else if (a === 'again') { X.score = { ok: 0, n: 0 }; X.hud.classList.remove('show'); go(0); } else if (a === 'classic') c.classic();
    };
    setBg(q[1].u, (T(r.topSong.id) || {}).color, 'final');
    cta('Cerrar', () => c.close(), false);
    if (P.bg) duck(false);
  }

  // ---------- Tarjeta para compartir (1080×1920, con tus fotos reales) ----------
  async function shareCard(btn) {
    if (X.sharing) return; X.sharing = true; const old = btn.textContent; btn.textContent = 'Creando…';
    try {
      const c = X.ctx, r = c.raw, W = 1080, H = 1920, cv = DOC.createElement('canvas'); cv.width = W; cv.height = H; const x = cv.getContext('2d');
      try { await Promise.all([DOC.fonts.load('800 80px "Bricolage Grotesque"'), DOC.fonts.load('700 30px "Figtree"')]); } catch { /* fuente por defecto */ }
      const col = X.rgb || [90, 60, 160], h = rgb2hsl(col), c2 = hsl2rgb([h[0] + 38, .6, .3]);
      x.fillStyle = '#09090c'; x.fillRect(0, 0, W, H);
      let g = x.createRadialGradient(W * .2, 300, 60, W * .2, 300, 1300); g.addColorStop(0, css(col, .95)); g.addColorStop(1, css(col, 0)); x.fillStyle = g; x.fillRect(0, 0, W, H);
      g = x.createRadialGradient(W * .9, H * .85, 40, W * .9, H * .85, 1200); g.addColorStop(0, css(c2, .9)); g.addColorStop(1, css(c2, 0)); x.fillStyle = g; x.fillRect(0, 0, W, H);
      const ims = await Promise.all(X.quad.map((q) => c.loadImg(q.u)));
      const rr = (a, b, w, hh, rad) => { x.beginPath(); x.moveTo(a + rad, b); x.arcTo(a + w, b, a + w, b + hh, rad); x.arcTo(a + w, b + hh, a, b + hh, rad); x.arcTo(a, b + hh, a, b, rad); x.arcTo(a, b, a + w, b, rad); x.closePath(); };
      x.fillStyle = '#fff'; x.font = '700 34px Figtree, sans-serif'; x.fillText('LOCALFY WRAPPED', 90, 150);
      x.font = '800 150px "Bricolage Grotesque", sans-serif'; x.fillText(r.isAnnual ? String(r.year) : `Q${r.q} ${r.year}`, 84, 320);
      x.font = '700 40px Figtree, sans-serif'; x.fillStyle = 'rgba(255,255,255,.8)'; x.fillText(`${nf(r.minutes)} minutos de música`, 90, 400);
      const S0 = 440, gap = 40, X0 = (W - (S0 * 2 + gap)) / 2, Y0 = 500;
      X.quad.forEach((q, i) => {
        const px = X0 + (i % 2) * (S0 + gap), py = Y0 + Math.floor(i / 2) * (S0 + gap + 90);
        x.save(); rr(px, py, S0, S0, i === 0 ? S0 / 2 : 36); x.clip(); c.drawCoverSq(x, ims[i], px, py, S0, S0); x.restore();
        x.fillStyle = 'rgba(255,255,255,.7)'; x.font = '700 26px Figtree, sans-serif'; x.fillText(q.k, px + 6, py + S0 + 42);
        x.fillStyle = '#fff'; x.font = '800 38px "Bricolage Grotesque", sans-serif'; x.fillText(c.cut(q.n, 18), px + 6, py + S0 + 88);
      });
      if (X.score.n) { x.fillStyle = '#fff'; x.font = '800 70px "Bricolage Grotesque", sans-serif'; x.fillText(`${X.score.ok}/${X.score.n} aciertos`, 90, 1740); }
      x.fillStyle = 'rgba(255,255,255,.6)'; x.font = '700 30px Figtree, sans-serif'; x.fillText('Hecho en LocalFy', 90, 1830);
      const blob = await new Promise((res, rej) => { try { cv.toBlob((b) => (b ? res(b) : rej(new Error('vacío'))), 'image/png'); } catch (e) { rej(e); } });
      await c.shareBlob(blob, `LocalFy_Wrapped_${r.key}.png`);
    } catch { try { X.ctx.toast('No se pudo crear la tarjeta'); } catch { /* ignorar */ } }
    finally { X.sharing = false; btn.textContent = old; }
  }

  // ---------- Flujo ----------
  function plan() {
    const S = [stIntro, stMinutes, stSong, stArtist, stTop5, stAge, stHour, stState, stFinal];
    X.stages = S; X.i = -1;
  }
  function next() { go(X.i + 1); }
  function go(i) {
    if (!X) return;
    if (X.busy) { const at = X.i; clearTimeout(X.qT); X.qT = setTimeout(() => { if (X && X.i === at) go(i); }, 250); return; }
    while (i < X.stages.length) {
      stopSnip(); const old = X.cur, el = mk('section', 'wx-st'); X.stage.appendChild(el); X.cur = el; cta(null);
      let ok = true; try { ok = X.stages[i](el) !== false; } catch (e) { console.error(e); ok = false; }
      if (ok) {
        X.i = i; X.busy = true; el.classList.add('in'); if (old) { old.classList.add('out'); setTimeout(() => old.remove(), 560); }
        X.seg.querySelectorAll('i').forEach((s, k) => s.classList.toggle('done', k < i)); X.seg.children[i] && X.seg.children[i].classList.add('cur');
        X.seg.querySelectorAll('i').forEach((s, k) => s.classList.toggle('cur', k === i));
        clearTimeout(X.bT); X.bT = setTimeout(() => { if (X) X.busy = false; }, 520); X.stage.scrollTop = 0; return;
      }
      el.remove(); X.cur = old; i++;
    }
  }

  function open(ctx) {
    cleanup();
    const root = mk('div', 'wx', DOC.body); root.id = 'wrapped';
    root.innerHTML = `<div class="wx-bg"></div><div class="wx-fx"><i class="wx-sheen"></i><i class="wx-grain"></i></div>
      <div class="wx-top"><div class="wx-seg" id="wx-seg"></div><div class="wx-hud" id="wx-hud"></div>
        <button class="wx-ib" data-x="mu" aria-label="Música"><svg viewBox="0 0 16 16"><path d="M6 2v8.2A2.8 2.8 0 1 0 7.5 13V5.5L13 4v5.2a2.8 2.8 0 1 0 1.5 2.5V1z"/></svg><u></u></button>
        <button class="wx-ib" data-x="skip" aria-label="Saltar"><svg viewBox="0 0 16 16"><path d="M5.2 1.8 11.4 8l-6.2 6.2-1.4-1.4L8.6 8 3.8 3.2z"/></svg></button>
        <button class="wx-ib" data-x="close" aria-label="Cerrar"><svg viewBox="0 0 16 16"><path d="M3.5 2.1 8 6.6l4.5-4.5 1.4 1.4L9.4 8l4.5 4.5-1.4 1.4L8 9.4l-4.5 4.5-1.4-1.4L6.6 8 2.1 3.5z"/></svg></button></div>
      <div class="wx-stage" id="wx-stage"></div><div class="wx-burst" id="wx-burst"></div>
      <div class="wx-vd" id="wx-vd"></div><div class="wx-foot"><button class="wx-cta" id="wx-cta"></button></div>`;
    X = { ctx, root, stage: $('#wx-stage', root), seg: $('#wx-seg', root), hud: $('#wx-hud', root), cta: $('#wx-cta', root), vd: $('#wx-vd', root), burst: $('#wx-burst', root), cur: null, busy: false, score: { ok: 0, n: 0 }, layers: [], bgi: 0, rgb: [90, 60, 160], resume: false, prevMin: ctx.prevMin || 0 };
    const bg = $('.wx-bg', root);
    for (let i = 0; i < 2; i++) { const L = mk('div', 'wx-layer', bg, '<img alt="" draggable="false"><i class="wx-wash"></i><i class="wx-blob b1"></i><i class="wx-blob b2"></i><i class="wx-blob b3"></i>'); X.layers.push(L); }
    P.a = makeFrag(); P.a.onStop = null; X.pool = coverPool(); X.pool = X.pool.length ? X.pool : [''];
    plan(); X.seg.innerHTML = X.stages.map(() => '<i></i>').join('');
    const mu = $('[data-x="mu"]', root); const syncMu = () => mu.classList.toggle('off', !MU.on); syncMu();
    root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-x]'); if (!b || b.closest('.wx-acts')) return;
      if (b.dataset.x === 'close') ctx.close();
      else if (b.dataset.x === 'skip') { X.busy = false; if (X.i < X.stages.length - 1) next(); }
      else if (b.dataset.x === 'mu') {
        MU.on = !MU.on; try { localStorage.setItem('lf_wr_music', MU.on ? '1' : '0'); } catch { /* ignorar */ } syncMu();
        if (!MU.on) { if (P.bg) { P.bg.stop(); P.bg = null; } stopSnip(); } else if (X.i > 0 && !P.bg) { P.bg = makeFrag(); P.bg.play(ctx.raw.topSong.id, { secs: 26, vol: .3, loop: true }); }
      }
    });
    root.addEventListener('pointermove', (e) => { const w = root.clientWidth || 1, h = root.clientHeight || 1; root.style.setProperty('--px', ((e.clientX / w) * 2 - 1).toFixed(3)); root.style.setProperty('--py', ((e.clientY / h) * 2 - 1).toFixed(3)); });
    let y0 = null; root.addEventListener('pointerdown', (e) => { y0 = e.clientY; }); root.addEventListener('pointerup', (e) => { if (y0 != null && y0 - e.clientY > 90 && X.cta.classList.contains('show') && X.cta.onclick && !e.target.closest('.wx-hold,.wx-opt,.wx-row')) X.cta.onclick(); y0 = null; });
    X.key = (e) => { if (!X) return; if (e.key === 'Escape') { ctx.close(); e.preventDefault(); e.stopImmediatePropagation(); } else if ((e.key === 'Enter' || e.key === 'ArrowRight') && X.cta.classList.contains('show') && X.cta.onclick) { X.cta.onclick(); e.preventDefault(); e.stopImmediatePropagation(); } };
    addEventListener('keydown', X.key, true);
    X.vis = () => { if (DOC.hidden) { stopSnip(); if (P.bg) P.bg.a.pause(); } else if (P.bg && P.bg.tid) { try { P.bg.a.play(); } catch { /* ignorar */ } } };
    DOC.addEventListener('visibilitychange', X.vis);
    go(0);
    setTimeout(() => { try { const n = X && X.cur && X.cur.querySelector('[data-a]'); if (n && getComputedStyle(n).animationName === 'none') X.root.classList.add('wx-static'); } catch { /* ignorar */ } }, 150);
    return true;
  }

  function cleanup() {
    if (!X) return;
    try { if (P.a) { P.a.stop(true); P.a.a.removeAttribute('src'); P.a = null; } } catch { /* ignorar */ }
    try { if (P.bg) { const b = P.bg; P.bg = null; b.ramp(0, 400, () => { try { b.a.pause(); b.a.removeAttribute('src'); } catch { /* ignorar */ } }); } } catch { /* ignorar */ }
    try { removeEventListener('keydown', X.key, true); DOC.removeEventListener('visibilitychange', X.vis); } catch { /* ignorar */ }
    try { if (X.resume && typeof audio !== 'undefined' && audio && audio.paused) audio.play(); } catch { /* ignorar */ }
    clearTimeout(X.vdT); clearTimeout(X.qT); clearTimeout(X.bT); X = null;
  }

  window.WrappedExp = { open, cleanup };
})();
