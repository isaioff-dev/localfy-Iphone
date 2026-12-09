// LocalFy · toques estilo Spotify (sin gestos)
// 1) Botón «atrás» de Android: vuelve a la pantalla anterior (window.__lfBack)
// 2) Buscar: «Explorar todo» con baldosas de colores (géneros o artistas de TU biblioteca)
// 3) Álbum / playlist / artista: al bajar, aparece una barra fija con el título y un botón verde de reproducir
(() => {
  const $ = (s) => document.querySelector(s), body = document.body, main = $('#main');
  if (!main) return;
  const R = () => { try { return route.name; } catch (_) { return ''; } };

  // ---------- 1) Atrás ----------
  // Devuelve true si pudo volver a algo; false si ya estás en Inicio sin historial (ahí la app pregunta si quieres salir).
  window.__lfBack = () => {
    try {
      if (R() === 'social' && document.querySelector('.sc-chead') && window.Social) { window.Social.closeChat(); return true; }
      if (typeof hi === 'number' && hi > 0) { go(-1); return true; }
    } catch (_) { /* nada */ }
    return false;
  };

  // ---------- 2) Explorar todo ----------
  const hue = (s) => { let x = 7; for (const c of String(s)) x = (x * 31 + c.charCodeAt(0)) % 360; return x; };
  const tile = (name, t, onClick) => {
    const b = document.createElement('button'); b.className = 'sp-tile';
    b.style.setProperty('--sh', hue(name));
    const n = document.createElement('span'); n.className = 'n'; n.textContent = name; b.append(n);
    if (t && t.cover) { try { const c = coverEl(t.cover, '', t.album); c.classList.add('cv'); b.append(c); } catch (_) { /* sin portada */ } }
    b.onclick = onClick; return b;
  };
  const buildExplore = () => {
    const wrap = document.createElement('section'); wrap.className = 'sp-explore';
    const h2 = document.createElement('h2'); h2.textContent = 'Explorar todo'; wrap.append(h2);
    const grid = document.createElement('div'); grid.className = 'sp-grid'; wrap.append(grid);
    const g = new Map();
    for (const t of S.tracks) for (const name of genresOf(t)) { const k = norm(name), e = g.get(k); if (e) { e.n++; if (!e.t.cover && t.cover) e.t = t; } else g.set(k, { name, n: 1, t }); }
    let items = [...g.values()].sort((a, b) => b.n - a.n).slice(0, 24);
    if (items.length >= 4) {
      items.forEach((e) => grid.append(tile(e.name, e.t, () => { SF.genre = e.name; $('#search').value = ''; navigate('search', ''); })));
    } else {
      // sin géneros en la biblioteca: se muestran artistas
      const a = new Map();
      for (const t of S.tracks) { const e = a.get(t.artistKey); if (e) { e.n++; if (!e.t.cover && t.cover) e.t = t; } else a.set(t.artistKey, { key: t.artistKey, name: primaryArtist(t.artist), n: 1, t }); }
      items = [...a.values()].sort((x, y) => y.n - x.n).slice(0, 24);
      if (!items.length) return null;
      h2.textContent = 'Tus artistas';
      items.forEach((e) => grid.append(tile(e.name, e.t, () => openArtist(e.key))));
    }
    return wrap;
  };
  const explore = () => {
    try {
      if (R() !== 'search' || main.querySelector('.sp-explore')) return;
      const h = main.querySelector('.nores h3');
      if (!h || h.textContent !== 'Busca en tu música') return;
      const w = buildExplore(); if (w) h.parentElement.replaceWith(w);
    } catch (_) { /* si algo falla se queda el mensaje de siempre */ }
  };
  new MutationObserver(explore).observe(main, { childList: true, subtree: true });

  // ---------- 3) Barra fija con título ----------
  const bar = document.createElement('div'); bar.id = 'sp-bar';
  const title = document.createElement('span'); title.className = 't';
  const play = document.createElement('button'); play.className = 'p'; play.title = 'Reproducir';
  play.innerHTML = (typeof ICON !== 'undefined' && ICON.play) || '▶';
  play.onclick = () => { const b = main.querySelector('.actions .big-play'); if (b) b.click(); };
  bar.append(title, play); ($('#body') || body).append(bar);
  let raf = 0;
  const upd = () => {
    raf = 0;
    const hero = main.querySelector('.hero');
    if (!hero || body.classList.contains('pnow')) { bar.style.setProperty('--k', 0); bar.classList.remove('on'); return; }
    const t = hero.querySelector('.hero-title'); if (t && title.textContent !== t.textContent) title.textContent = t.textContent;
    bar.style.setProperty('--hc', hero.style.getPropertyValue('--hc') || '#535353');
    const k = Math.max(0, Math.min(1, (main.scrollTop - (hero.offsetHeight - 110)) / 70));
    bar.style.setProperty('--k', k); bar.classList.toggle('on', k > 0.6);
  };
  main.addEventListener('scroll', () => { if (!raf) raf = requestAnimationFrame(upd); }, { passive: true });
  new MutationObserver(() => { if (!raf) raf = requestAnimationFrame(upd); }).observe(main, { childList: true });
})();
