// PWA: las canciones locales del teléfono no se soportan (se ocultan).
export function createLocals() {
  return { init: async () => {}, tracks: () => [], url: () => '', addCanvas: async () => null, canvasGc: async () => 0, addSongs: async () => ({ added: 0 }), removeSong: async () => false };
}
