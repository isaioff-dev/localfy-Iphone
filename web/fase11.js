// LocalFy · Fase 11 — ayudas de fluidez (no cambian nada visible por sí solas).
(() => {
  const root = document.documentElement;
  if (window.__lfLite) root.classList.add('lf-lite');

  // 1) Mientras el dedo desliza: se pausan los brillos/animaciones infinitas (html.lf-scr) y se reanudan 160 ms después.
  let scr = false, tmr = 0;
  const off = () => { scr = false; root.classList.remove('lf-scr'); };
  document.addEventListener('scroll', () => {
    if (!scr) { scr = true; root.classList.add('lf-scr'); }
    clearTimeout(tmr); tmr = setTimeout(off, 160);
  }, { capture: true, passive: true });

  // 2) Las portadas se decodifican fuera del hilo principal (menos tirones al entrar una lista con muchas imágenes).
  const prep = (n) => {
    if (n.nodeType !== 1) return;
    if (n.tagName === 'IMG') { n.decoding = 'async'; return; }
    const l = n.getElementsByTagName ? n.getElementsByTagName('img') : [];
    for (let i = 0; i < l.length; i++) l[i].decoding = 'async';
  };
  let q = [], sched = false;
  const flush = () => { sched = false; const a = q; q = []; for (let i = 0; i < a.length; i++) prep(a[i]); };
  const start = () => {
    const mo = new MutationObserver((ms) => {
      for (const m of ms) for (const n of m.addedNodes) q.push(n);
      if (!sched && q.length) { sched = true; (window.requestIdleCallback || requestAnimationFrame)(flush); }
    });
    for (const sel of ['#main', '#player', '#rightpanel', '#libList']) {
      const el = document.querySelector(sel); if (el) mo.observe(el, { childList: true, subtree: true });
    }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
