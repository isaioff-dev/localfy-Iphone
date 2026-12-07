// LocalFy · ritmo adaptable. En teléfonos con poca RAM / procesador lento (o si se detectan tirones) los temporizadores
// internos (progreso, sincronización) van más espaciados. NO quita ningún efecto ni animación: el aspecto es el mismo en todos.
(() => {
  let lite = false;
  try {
    const v = localStorage.getItem('lf-lite');            // '1' fuerza el ritmo ligero, '0' lo desactiva
    if (v === '1') lite = true;
    else if (v !== '0') lite = (navigator.deviceMemory || 4) <= 3 || (navigator.hardwareConcurrency || 4) <= 4;
  } catch (_) {}
  window.__lfLite = lite;
})();
