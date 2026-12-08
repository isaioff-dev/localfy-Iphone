export const Browser = { open: ({ url }) => { try { window.open(url, '_blank', 'noopener'); } catch { /* bloqueado */ } return Promise.resolve(); } };
