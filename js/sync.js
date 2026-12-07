// Shared accounts (v3.14): two phones see the same account.
// Privacy: the account is encrypted on the phone with a key that only the two phones have (it travels in the
// invite code, never to the server). The server keeps one locked box per shared account and cannot open it:
// it sees a random box id, its size and when it changed. No names, no email, no amounts.
// Only accounts the user chose to share sync. The main account never leaves the phone.
import { mergeData, sameShared } from './merge.js';
import { SYNC } from './sync-config.js';

const enc = new TextEncoder(), dec = new TextDecoder();
const rand = n => crypto.getRandomValues(new Uint8Array(n));
const b64u = u8 => btoa(String.fromCharCode(...u8)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0));
const b64big = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

export const syncReady = () => !!(SYNC.url && SYNC.key);

/* ---- invite code: box id (16 bytes) + box key (32) + write code (16), as one line of letters ---- */
export function newRoom() { return { room: b64u(rand(16)), key: b64u(rand(32)), secret: b64u(rand(16)) }; }
export const inviteOf = r => 'SW1-' + b64u(new Uint8Array([...unb64u(r.room), ...unb64u(r.key), ...unb64u(r.secret)]));
/** Finds the code inside whatever was pasted (a whole WhatsApp message is fine). Returns null if there is none. */
export function parseInvite(text) {
  const m = String(text || '').match(/SW1-([A-Za-z0-9_-]{86})/);
  if (!m) return null;
  let u; try { u = unb64u(m[1]); } catch { return null; }
  if (u.length !== 64) return null;
  return { room: b64u(u.slice(0, 16)), key: b64u(u.slice(16, 48)), secret: b64u(u.slice(48)) };
}

/* ---- the locked box ---- */
const boxKey = r => crypto.subtle.importKey('raw', unb64u(r.key), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
export async function seal(r, payload) {
  const iv = rand(12);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(r.room) }, await boxKey(r), enc.encode(JSON.stringify(payload))));
  return JSON.stringify({ v: 1, iv: b64big(iv), ct: b64big(ct) });
}
export async function open(r, blob) {
  const f = JSON.parse(blob);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(f.iv), additionalData: enc.encode(r.room) }, await boxKey(r), unb64(f.ct));
  return JSON.parse(dec.decode(pt));
}

/* ---- the server: three small functions (see docs/sync-server.md). Swappable for tests. ---- */
async function sha256hex(s) { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)))].map(b => b.toString(16).padStart(2, '0')).join(''); }
export const server = {
  async call(fn, body) {
    if (!syncReady()) throw { code: 'off' };
    let res;
    try {
      res = await fetch(`${SYNC.url}/rest/v1/rpc/${fn}`, {
        method: 'POST', cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer',
        headers: { 'content-type': 'application/json', apikey: SYNC.key, authorization: 'Bearer ' + SYNC.key },
        body: JSON.stringify(body),
      });
    } catch { throw { code: 'net' }; }
    if (!res.ok) throw { code: 'server', status: res.status };
    const t = await res.text();
    return t ? JSON.parse(t) : null;
  },
  /** -> {ver, blob} or null when there is no such box */
  async get(room) { const r = await this.call('room_get', { p_id: room }); const row = Array.isArray(r) ? r[0] : r; return row && row.blob ? { ver: row.ver, blob: row.blob } : null; },
  /** -> the new version; -1 = the box changed meanwhile (read again); -2 = refused (wrong write code, too big, server full) */
  async put(room, secret, ver, blob) { return Number(await this.call('room_put', { p_id: room, p_secret: await sha256hex(secret), p_ver: ver, p_blob: blob })); },
  async remove(room, secret) { return this.call('room_delete', { p_id: room, p_secret: await sha256hex(secret) }); },
};

/** The shape of what is inside the box. A phone with an older app never joins a newer box (it would drop fields it does not know). */
export const FMT = 1;
const clone = x => x == null ? x : JSON.parse(JSON.stringify(x));

/**
 * One sync of one account. io = { local(): data|null, base(): {data, n}|null, save(merged, localAtStart), saveBase({data, n}),
 * meta: {name, icon}, joining, hadRemote }. Reads the box, joins it with this phone, writes back only if something changed.
 * save() must keep anything typed meanwhile and resolve only once the data is really stored; the base is saved after it.
 * Returns {changed, meta} or {gone}. Throws {code}: 'update' (the other phone has a newer app), 'old' (the box went back
 * in time), 'denied' (wrong write code / box too big / server full), 'busy', 'net', 'server'.
 */
export async function syncOnce(r, io, srv = server) {
  for (let tries = 0; tries < 4; tries++) {
    const remote = await srv.get(r.room);
    const local = clone(await io.local());               // a copy: what the user types meanwhile is not in it
    const base = await io.base();
    if (!remote) {
      if (io.joining) return { gone: true };           // a code whose box does not exist (yet)
      if (io.hadRemote) return { gone: true };         // the other phone stopped sharing: keep everything here
      const v = await srv.put(r.room, r.secret, 0, await seal(r, { v: 1, fmt: FMT, n: 1, meta: io.meta, data: local }));
      if (v === -1) continue;
      if (v < 0) throw { code: 'denied' };
      await io.saveBase({ data: local, n: 1 }); return { changed: false, ver: v };
    }
    const box = await open(r, remote.blob);
    if ((box.fmt || 1) > FMT) throw { code: 'update' };
    const n = Number(box.n) || 0;
    if (base && n < (base.n || 0)) throw { code: 'old' }; // an older box than the last one seen here: never delete by it
    const theirs = box.data;
    const merged = mergeData(base && base.data, local, theirs);
    let next = n;
    if (!sameShared(merged, theirs)) {
      next = n + 1;
      const v = await srv.put(r.room, r.secret, remote.ver, await seal(r, { v: 1, fmt: FMT, n: next, meta: io.meta, data: merged }));
      if (v === -1) continue;                          // the other phone wrote first: read again and join again
      if (v < 0) throw { code: 'denied' };
    }
    const changedHere = !sameShared(merged, local);
    if (changedHere) await io.save(merged, local);
    await io.saveBase({ data: merged, n: next });
    return { changed: changedHere, meta: box.meta };
  }
  throw { code: 'busy' };
}
