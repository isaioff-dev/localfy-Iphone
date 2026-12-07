// Almacenamiento propio de la app (reemplaza los archivos .json de la carpeta de datos del PC).
// IndexedDB guarda objetos grandes (biblioteca, caché de letras, Deezer...) sin los límites de localStorage.
const DB_NAME = 'localfy', STORE = 'kv';
let dbp = null;
function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => { req.result.createObjectStore(STORE); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}
export async function kvGet(key, fallback = null) {
  try {
    const db = await open();
    return await new Promise((resolve) => {
      const r = db.transaction(STORE, 'readonly').objectStore(STORE).get(key);
      r.onsuccess = () => resolve(r.result === undefined ? fallback : r.result);
      r.onerror = () => resolve(fallback);
    });
  } catch { return fallback; }
}
export async function kvSet(key, value) {
  try {
    const db = await open();
    await new Promise((resolve) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(value, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    });
  } catch { /* no crítico */ }
}
export async function kvDel(key) {
  try {
    const db = await open();
    await new Promise((resolve) => { const tx = db.transaction(STORE, 'readwrite'); tx.objectStore(STORE).delete(key); tx.oncomplete = () => resolve(true); tx.onerror = () => resolve(false); });
  } catch { /* no crítico */ }
}
