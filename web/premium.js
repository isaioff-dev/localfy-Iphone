// LocalFy · Toques premium: vibración suave al tocar controles (solo Android; en iPhone no existe y no hace nada).
(function () {
  const SEL = '.play-btn,.big-play,.mini-play,.tile,.row,.nav-item,.lib-item,.chip,.quick-item,.btn,.like,.like-big,.act-btn,#tabbar button,#mchips button,#btnPlay,#btnNext,#btnPrev,#btnShuffle,#btnRepeat';
  let last = 0;
  document.addEventListener('pointerdown', (e) => {
    try {
      if (e.pointerType === 'mouse' || !navigator.vibrate) return;
      if (document.body.classList.contains('fx-off')) return;
      const t = e.target && e.target.closest && e.target.closest(SEL);
      const now = Date.now();
      if (t && now - last > 80) { last = now; navigator.vibrate(/play|like/.test(t.className + t.id) ? 12 : 6); }
    } catch (err) { /* ignorar */ }
  }, { passive: true, capture: true });
})();
