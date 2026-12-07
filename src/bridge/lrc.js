// Lectura de letras .lrc (idéntica a la de PC)
export function parseLrc(text) {
  const lines = String(text).split(/\r?\n/);
  const out = [];
  let offset = 0;
  let stamped = 0;
  for (const raw of lines) {
    const off = raw.match(/^\s*\[offset:\s*([+-]?\d+)\s*\]/i);
    if (off) { offset = parseInt(off[1], 10) / 1000; continue; }
    const re = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
    const stamps = [];
    let m;
    while ((m = re.exec(raw))) {
      const frac = m[3] ? parseInt(m[3], 10) / Math.pow(10, m[3].length) : 0;
      stamps.push(parseInt(m[1], 10) * 60 + parseInt(m[2], 10) + frac);
    }
    const txt = raw.replace(/\[[^\]]*\]/g, '').trim();
    if (stamps.length) { stamped++; for (const t of stamps) out.push({ t: Math.max(0, t + offset), text: txt }); }
  }
  if (stamped < 2) return null;
  out.sort((a, b) => a.t - b.t);
  return out;
}
