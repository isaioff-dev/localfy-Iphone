// Color dominante de una portada (mismo cálculo que la versión de PC, pero con canvas)
export async function getColor(bytes) {
  let bmp;
  try { bmp = await createImageBitmap(new Blob([bytes])); } catch { return ''; }
  const c = document.createElement('canvas'); c.width = 24; c.height = 24;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0, 24, 24);
  if (bmp.close) bmp.close();
  let data;
  try { data = ctx.getImageData(0, 0, 24, 24).data; } catch { return ''; }
  let R = 0, G = 0, B = 0, W = 0;
  for (let i = 0; i + 3 < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    const sat = mx ? (mx - mn) / mx : 0;
    const lum = (r + g + b) / 3;
    const w = 0.15 + sat * sat * 2.2 * (lum > 35 && lum < 215 ? 1 : 0.3);
    R += r * w; G += g * w; B += b * w; W += w;
  }
  if (!W) return '';
  const r = R / W, g = G / W, b = B / W;
  const mx = Math.max(r, g, b);
  if (mx < 40) return '';
  const k = mx > 190 ? 190 / mx : 1;
  const hex = (v) => Math.round(v * k * 0.85).toString(16).padStart(2, '0');
  return '#' + hex(r) + hex(g) + hex(b);
}
