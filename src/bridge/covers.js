// Portadas guardadas en la carpeta privada de la app (reemplaza la carpeta «covers» del PC).
// En la biblioteca una portada se guarda como «lfcov:nombre.jpg»; la interfaz la convierte en un enlace con lfCoverUrl().
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { bytesToB64 } from './util.js';

const DIR = 'covers';
const have = new Set();
let base = '';

export async function initCovers() {
  try { await Filesystem.mkdir({ path: DIR, directory: Directory.Data, recursive: true }); } catch { /* ya existe */ }
  try { base = (await Filesystem.getUri({ path: DIR, directory: Directory.Data })).uri.replace(/\/+$/, '') + '/'; } catch { base = ''; }
  try { const r = await Filesystem.readdir({ path: DIR, directory: Directory.Data }); for (const f of r.files || []) have.add(typeof f === 'string' ? f : f.name); } catch { /* vacío */ }
}
export const coverRef = (name) => 'lfcov:' + name;
export const hasCover = (ref) => !!ref && ref.startsWith('lfcov:') && have.has(ref.slice(6));
export const coverFileUri = (name) => (base ? base + name : '');
export function coverUrl(name) { return base ? Capacitor.convertFileSrc(base + name) : ''; }

export async function saveCover(name, bytes) {
  try {
    await Filesystem.writeFile({ path: `${DIR}/${name}`, directory: Directory.Data, data: bytesToB64(bytes), recursive: true });
    have.add(name);
    return coverRef(name);
  } catch { return ''; }
}
