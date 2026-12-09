(() => {
  const $ = (s) => document.querySelector(s), app = $('#app'), body = document.body;
  const icon = (k) => (typeof ICON !== 'undefined' && ICON[k]) || '';
  const R = () => { try { return route.name; } catch (_) { return ''; } };
  // barra inferior
  const tabs = [['home', 'Inicio', icon('home')], ['search', 'Buscar', $('#searchIcon').innerHTML], ['lib', 'Tu biblioteca', $('#libIcon').innerHTML], ['social', 'Amigos', icon('chat')]];
  const bar = document.createElement('nav'); bar.id = 'tabbar';
  bar.innerHTML = tabs.map(([k, l, i]) => `<button data-t="${k}">${i}<span>${l}</span></button>`).join(''); app.append(bar);
  // chips superiores (reemplazan la barra lateral)
  const chips = [['home', 'Todo'], ['songs', 'Canciones'], ['albums', 'Álbumes'], ['artists', 'Artistas'], ['wrapped', 'Wrapped']];
  const mc = document.createElement('div'); mc.id = 'mchips';
  mc.innerHTML = chips.map(([r, l]) => `<button data-r="${r}">${l}</button>`).join(''); $('#topbar').append(mc);
  const closeLib = () => body.classList.remove('lib');
  mc.onclick = (e) => { const r = e.target.dataset.r; if (r) { closeLib(); navigate(r); } };
  bar.onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return; const t = b.dataset.t;
    if (t === 'lib') { body.classList.toggle('lib'); return; }
    closeLib(); if (t === 'search') navigate('search', $('#search').value.trim()); else navigate(t);
  };
  $('#libList').addEventListener('click', () => setTimeout(closeLib, 0));
  // tocar el mini reproductor abre En reproducción
  $('#plLeft').addEventListener('click', (e) => { if (e.target.closest('.like,.like-btn,button')) return; e.stopPropagation(); e.preventDefault(); setPanel('now', true); }, true);
  // controles propios dentro de En reproducción
  const P_ = ['btnShuffle', 'btnPrev', 'btnPlay', 'btnNext', 'btnRepeat'];
  const ctl = () => {
    const d = document.createElement('div'); d.className = 'mctl';
    d.innerHTML = `<div class="mseek"><input class="slider" id="mseek" type="range" min="0" max="1000" value="0"><div class="mt"><span id="mtc">0:00</span><span id="mtd">0:00</span></div></div><div class="mrow">${P_.map((id) => `<button data-p="${id}" class="${id === 'btnPlay' ? 'mplay' : ''}"></button>`).join('')}</div>`;
    d.querySelector('.mrow').onclick = (e) => { const b = e.target.closest('button'); if (b) { document.getElementById(b.dataset.p).click(); requestAnimationFrame(() => sync()); setTimeout(() => sync(), 140); } };
    const ms = d.querySelector('#mseek'), s = $('#seek');
    ms.oninput = () => { s.value = ms.value; s.dispatchEvent(new Event('input', { bubbles: true })); };
    ms.onchange = () => { s.value = ms.value; s.dispatchEvent(new Event('change', { bubbles: true })); };
    return d;
  };
  const rp = $('#rightpanel');
  new MutationObserver(() => {
    const a = rp.querySelector('.rp-art');
    if (a && !rp.querySelector('.mctl')) a.after(ctl());
  }).observe(rp, { childList: true });
  let lastTrack = '';
  const sync = () => {
    const n = R(), pn = !rp.hidden && typeof S !== 'undefined' && S.panel === 'now';
    body.classList.toggle('pnow', pn);
    body.dataset.r = n; body.dataset.sub = ['home', 'search', 'social', 'songs', 'albums', 'artists', 'wrapped'].includes(n) ? '' : '1';
    if (!body.dataset.sub) delete body.dataset.sub;
    body.dataset.chat = n === 'social' && document.querySelector('.sc-chead') ? '1' : '';
    const cur = body.classList.contains('lib') ? 'lib' : ['home', 'search', 'social'].includes(n) ? n : '';
    bar.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.t === cur));
    mc.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.r === n));
    try {
      const id = currentId(), t = id && getTrack(id);
      body.classList.toggle('hasq', !!t);
      if (t && (id + '|' + (t.color || '')) !== lastTrack) { lastTrack = id + '|' + (t.color || ''); const mt = (t.color && vivid(t.color, 0.3)) || '#3a3a3a'; $('#player').style.setProperty('--mt', mt); document.documentElement.style.setProperty('--lf-accent', mt); }
    } catch (_) {}
    const c = rp.querySelector('.mctl'); if (!c) return;
    P_.forEach((id) => { const o = document.getElementById(id), m = c.querySelector(`[data-p="${id}"]`); if (m.innerHTML !== o.innerHTML) m.innerHTML = o.innerHTML; m.classList.toggle('on', o.classList.contains('on')); });
    const s = $('#seek'), ms = c.querySelector('#mseek');
    if (document.activeElement !== ms) { ms.value = s.value; ms.style.setProperty('--pct', s.style.getPropertyValue('--pct')); }
    c.querySelector('#mtc').textContent = $('#tCur').textContent; c.querySelector('#mtd').textContent = $('#tDur').textContent;
  };
  $('#btnBack').addEventListener('click', (e) => { if (R() === 'social' && document.querySelector('.sc-chead') && window.Social) { e.stopImmediatePropagation(); e.preventDefault(); window.Social.closeChat(); } }, true);
  // animación al entrar a una pantalla
  const main = $('#main'); let rk = '', tm;
  new MutationObserver(() => {
    let k = ''; try { k = JSON.stringify(route); } catch (_) {}
    if (k === rk) return; rk = k;
    main.classList.remove('vin'); void main.offsetWidth; main.classList.add('vin');
    clearTimeout(tm); tm = setTimeout(() => main.classList.remove('vin'), 1100);
  }).observe(main, { childList: true });
  // Reflejo inmediato (antes el icono de play/pausa tardaba hasta 350 ms en cambiar) y barra de progreso fluida
  const hookAudio = () => { const a = window.__lfAudio; if (!a || a.__lfm) return; a.__lfm = 1; ['play', 'pause', 'loadedmetadata', 'ended'].forEach((ev) => a.addEventListener(ev, () => requestAnimationFrame(() => sync()))); };
  hookAudio(); document.addEventListener('lf-audio', hookAudio);
  // Progreso de «En reproducción»: un temporizador corto que no hace nada si la pantalla no se ve (antes era un bucle por fotograma siempre activo)
  setInterval(() => {
    if (document.hidden || window.__lfScreenOff || !body.classList.contains('pnow')) return;
    const c = rp.querySelector('.mctl'); if (!c) return;
    const s = $('#seek'), ms = c.querySelector('#mseek');
    if (document.activeElement !== ms) { ms.value = s.value; ms.style.setProperty('--pct', s.style.getPropertyValue('--pct')); }
    c.querySelector('#mtc').textContent = $('#tCur').textContent; c.querySelector('#mtd').textContent = $('#tDur').textContent;
  }, window.__lfLite ? 220 : 110);
  setInterval(() => { if (!document.hidden && !window.__lfScreenOff) sync(); }, window.__lfLite ? 800 : 400); sync();
})();
