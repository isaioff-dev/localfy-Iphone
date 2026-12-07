// Ediciones de metadatos (título, artista, artista del álbum, álbum, año, n.º de pista y letra LRC).
// GLOBALES: las ediciones de canciones de Tigris se guardan en el servidor de Firebase (meta/<id> y metaLrc/<id>),
// así que las ven el PC, el celular y tus amigos. Las canciones que solo están en el aparato se guardan solo ahí.
// Se aplican encima de lo que traen los archivos y de lo que completa Deezer.
import { kvGet, kvSet } from './store.js';
import { debounce } from './util.js';
import { http } from './http.js';

const MAX_LRC = 300 * 1024;
const KEY = 'overrides';
const SYNC_MIN_MS = 15000;      // no sincroniza más seguido que esto

export function createOverrides({ getBase, isGlobal, onChange } = {}) {
  let data = { version: 2, items: {}, dels: {} };
  let busy = null, lastSync = 0;
  const flush = debounce(() => { kvSet(KEY, data); }, 400);
  async function init() {
    const j = await kvGet(KEY, null);
    data = j && typeof j.items === 'object' && j.items ? j : { version: 2, items: {} };
    if (!data.dels || typeof data.dels !== 'object') data.dels = {};
  }
  const toInt = (v, max) => {
    const n = parseInt(String(v == null ? '' : v).replace(/\D/g, ''), 10);
    return Number.isFinite(n) && n > 0 && n <= max ? n : 0;
  };
  const base = () => {
    const u = String((getBase && getBase()) || '').trim().replace(/\/+$/, '');
    return /^https?:\/\/[^\s/]+/.test(u) ? u : '';
  };
  const glob = (id) => { try { return !!(isGlobal && isGlobal(id)); } catch { return false; } };

  async function remote(method, path, body) {
    const b = base();
    if (!b) throw new Error('sin servidor');
    const r = await http({
      url: `${b}/${path}.json`, method,
      headers: body === undefined ? {} : { 'Content-Type': 'text/plain' },
      body: body === undefined ? undefined : JSON.stringify(body), as: 'json', timeout: 20000
    });
    if (!r.ok) throw new Error('servidor ' + r.status);
    return r.json === undefined ? null : r.json;
  }

  // Guarda los campos recibidos. Un campo vacío = volver al dato original.
  function set(id, fields) {
    const cur = Object.assign({}, data.items[id]);
    const f = fields || {};
    if ('title' in f) { const v = String(f.title || '').trim().slice(0, 300); if (v) cur.title = v; else delete cur.title; }
    if ('album' in f) { const v = String(f.album || '').trim().slice(0, 300); if (v) cur.album = v; else delete cur.album; }
    if ('artist' in f) { const v = String(f.artist || '').trim().slice(0, 300); if (v) cur.artist = v; else delete cur.artist; }
    if ('albumArtist' in f) { const v = String(f.albumArtist || '').trim().slice(0, 300); if (v) cur.albumArtist = v; else delete cur.albumArtist; }
    if ('year' in f) { const v = toInt(f.year, 9999); if (v) cur.year = v; else delete cur.year; }
    if ('track' in f) { const v = toInt(f.track, 999); if (v) cur.track = v; else delete cur.track; }
    if ('lrc' in f) {
      const v = String(f.lrc || '').replace(/^﻿/, '').trim().slice(0, MAX_LRC);
      if (v) cur.lrc = v; else delete cur.lrc;
      delete cur.hasLrc; cur.lrcPend = true;
    }
    delete cur.modified;
    const real = ['title', 'album', 'artist', 'albumArtist', 'year', 'track', 'lrc', 'hasLrc'].some((k) => cur[k]);
    if (real) {
      cur.modified = Date.now();
      if (glob(id)) cur.pend = true;
      data.items[id] = cur; delete data.dels[id];
    } else {
      delete data.items[id];
      if (glob(id)) data.dels[id] = 1;
    }
    flush();
    if (glob(id)) sync(true);
    return data.items[id] || null;
  }
  function remove(id) {
    delete data.items[id];
    if (glob(id)) data.dels[id] = 1;
    flush();
    if (glob(id)) sync(true);
  }
  function get(id) { return data.items[id] || null; }

  // La letra editada: si viene de otro aparato se baja la primera vez que hace falta
  async function lrcText(id) {
    const o = data.items[id];
    if (!o) return '';
    if (o.lrc) return o.lrc;
    if (!o.hasLrc) return '';
    try {
      const t = await remote('GET', `metaLrc/${encodeURIComponent(id)}`);
      if (typeof t === 'string' && t) { o.lrc = t; flush(); return t; }
    } catch { /* sin internet: se intenta otra vez después */ }
    return '';
  }

  async function push() {
    for (const id of Object.keys(data.dels)) {
      await remote('DELETE', `meta/${encodeURIComponent(id)}`);
      await remote('DELETE', `metaLrc/${encodeURIComponent(id)}`);
      delete data.dels[id];
    }
    for (const id of Object.keys(data.items)) {
      const o = data.items[id];
      if (!o.pend) continue;
      if (o.lrcPend && o.lrc) await remote('PUT', `metaLrc/${encodeURIComponent(id)}`, o.lrc);
      else if (o.lrcPend) await remote('DELETE', `metaLrc/${encodeURIComponent(id)}`);
      const body = { modified: o.modified };
      for (const k of ['title', 'album', 'artist', 'albumArtist', 'year', 'track']) if (o[k]) body[k] = o[k];
      if (o.lrc || o.hasLrc) body.lrc = 1;
      await remote('PUT', `meta/${encodeURIComponent(id)}`, body);
      delete o.pend; delete o.lrcPend; o.g = true;
    }
    flush();
  }

  // Sube lo pendiente y baja lo que editaron los demás. Devuelve true si cambió algo.
  function sync(force) {
    if (!base()) return Promise.resolve(false);
    if (busy) return busy;
    if (!force && Date.now() - lastSync < SYNC_MIN_MS) return Promise.resolve(false);
    busy = (async () => {
      let changed = false;
      try {
        await push();
        const rem = (await remote('GET', 'meta')) || {};
        for (const id of Object.keys(rem)) {
          const r = rem[id];
          if (!r || typeof r !== 'object') continue;
          const l = data.items[id];
          if (l && l.pend) continue;
          const rm = Number(r.modified) || 0;
          if (l && (l.modified || 0) > rm) { if (glob(id)) { l.pend = true; if (l.lrc) l.lrcPend = true; } continue; }
          if (l && (l.modified || 0) === rm) { l.g = true; continue; }
          const it = { modified: rm || 1, g: true };
          if (r.title) it.title = String(r.title).slice(0, 300);
          if (r.album) it.album = String(r.album).slice(0, 300);
          if (r.artist) it.artist = String(r.artist).slice(0, 300);
          if (r.albumArtist) it.albumArtist = String(r.albumArtist).slice(0, 300);
          if (toInt(r.year, 9999)) it.year = toInt(r.year, 9999);
          if (toInt(r.track, 999)) it.track = toInt(r.track, 999);
          if (r.lrc) { it.hasLrc = true; if (l && l.lrc && (l.modified || 0) === rm) { it.lrc = l.lrc; } }
          data.items[id] = it; changed = true;
        }
        for (const id of Object.keys(data.items)) {
          const o = data.items[id];
          if (id in rem || o.pend) continue;
          if (o.g) { delete data.items[id]; changed = true; }                  // alguien la restauró
          else if (glob(id)) { o.pend = true; if (o.lrc) o.lrcPend = true; }  // edición vieja solo local: se sube
        }
        if (Object.values(data.items).some((o) => o.pend)) await push();
        flush();
        lastSync = Date.now();
      } catch { /* sin internet: queda pendiente y se reintenta */ }
      busy = null;
      if (changed && onChange) { try { onChange(); } catch { /* la pantalla aún no está lista */ } }
      return changed;
    })();
    return busy;
  }

  function apply(tracks) {
    const items = data.items;
    if (!Object.keys(items).length) return tracks;
    let out = null;
    for (let i = 0; i < tracks.length; i++) {
      const t = tracks[i];
      const o = items[t.id];
      if (!o) continue;
      const p = { edited: true };
      if (o.title) p.title = o.title;
      if (o.album) p.album = o.album;
      if (o.artist) p.artist = o.artist;
      if (o.albumArtist) p.albumArtist = o.albumArtist;
      if (o.year) p.year = o.year;
      if (o.track) p.track = o.track;
      if (o.lrc || o.hasLrc) { p.lrcEdited = true; p.hasLyrics = true; }
      if (!out) out = tracks.slice();
      out[i] = Object.assign({}, t, p);
    }
    return out || tracks;
  }
  return { init, get, set, remove, apply, lrcText, sync, flush: () => flush.flush() };
}
