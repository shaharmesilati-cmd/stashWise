// Encrypted storage on this device only.
// - A random 256-bit data key encrypts everything (AES-GCM).
// - The data key is stored wrapped by a key derived from the user's passcode (PBKDF2-SHA256).
// - Nothing is ever sent anywhere. Without the passcode the stored data is unreadable.

const DB = 'shefa', STORE = 'kv';
const ITER = 600000;
const enc = new TextEncoder(), dec = new TextDecoder();
const rand = n => crypto.getRandomValues(new Uint8Array(n));

let dataKey = null;          // the main key: opens the main account, the list of accounts and "stay signed in"
let curKey = null, curSlot = 'data', curId = 'main'; // the account on screen (the main one: curKey null, slot 'data')
const keyNow = () => curKey || dataKey;

function openDb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function tx(mode, fn) {
  const db = await openDb();
  return new Promise((res, rej) => {
    let done = false;
    const fail = e => { if (done) return; done = true; try { db.close(); } catch { } rej(e || new Error('storage')); };
    try {
      const t = db.transaction(STORE, mode);
      const req = fn(t.objectStore(STORE));
      t.oncomplete = () => { if (done) return; done = true; db.close(); res(req ? req.result : undefined); };
      t.onerror = () => fail(t.error);
      // a write cut off at commit time (storage full, the system stopped it) fires "abort", not "error"
      t.onabort = () => fail(t.error);
    } catch (e) { fail(e); }
  });
}
const get = k => tx('readonly', s => s.get(k));
const put = (k, v) => tx('readwrite', s => { s.put(v, k); });
const del = k => tx('readwrite', s => { s.delete(k); });

async function deriveKek(pass, salt, iter, usages) {
  const base = await crypto.subtle.importKey('raw', enc.encode(String(pass).normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, base,
    { name: 'AES-GCM', length: 256 }, false, usages);
}

export const isUnlocked = () => !!dataKey;
export async function exists() { return !!(await get('meta')); }

export async function create(pass) {
  const salt = rand(16), iv = rand(12);
  const kek = await deriveKek(pass, salt, ITER, ['wrapKey', 'unwrapKey']);
  const dk = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  const wrapped = new Uint8Array(await crypto.subtle.wrapKey('raw', dk, kek, { name: 'AES-GCM', iv }));
  await put('meta', { v: 1, salt, iter: ITER, iv, wrapped, fails: 0, lockUntil: 0, created: Date.now() });
  dataKey = await crypto.subtle.unwrapKey('raw', wrapped, kek, { name: 'AES-GCM', iv }, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

async function unwrapWith(meta, pass, extractable) {
  const kek = await deriveKek(pass, meta.salt, meta.iter, ['wrapKey', 'unwrapKey']);
  return crypto.subtle.unwrapKey('raw', meta.wrapped, kek, { name: 'AES-GCM', iv: meta.iv }, { name: 'AES-GCM' }, extractable, ['encrypt', 'decrypt']);
}

/** The guessing brake after a try: after 5 wrong codes in a row the waits grow (30s, 60s, ... up to an hour). Pure, so it can be tested. */
export function afterTry(meta, ok, now = Date.now()) {
  if (ok) return { ...meta, fails: 0, lockUntil: 0 };
  const fails = (meta.fails || 0) + 1;
  return { ...meta, fails, lockUntil: fails >= 5 ? now + Math.min(3600, 30 * 2 ** (fails - 5)) * 1000 : 0 };
}
/** Opens the data key with a code. Every wrong code counts, also on the "change code" screen, so it cannot be used to guess. */
async function tryCode(pass, extractable) {
  const meta = await get('meta');
  if (!meta) throw { code: 'missing' };
  const now = Date.now();
  if (meta.lockUntil > now) throw { code: 'wait', seconds: Math.ceil((meta.lockUntil - now) / 1000) };
  let key;
  try { key = await unwrapWith(meta, pass, extractable); } catch {
    const m = afterTry(meta, false, now);
    await put('meta', m);
    throw { code: 'wrong', fails: m.fails };
  }
  if (meta.fails) await put('meta', afterTry(meta, true));
  return { key, meta: afterTry(meta, true) };
}

/** Throws {code:'wrong'} or {code:'wait', seconds}. After 5 wrong tries the waits grow. */
export async function unlock(pass) {
  dataKey = (await tryCode(pass, false)).key;
}

/** Throws {code:'wrong'} or {code:'wait', seconds}, like unlock. */
export async function changePass(oldPass, newPass) {
  const { key: dk, meta } = await tryCode(oldPass, true);
  const salt = rand(16), iv = rand(12);
  const kek = await deriveKek(newPass, salt, ITER, ['wrapKey', 'unwrapKey']);
  const wrapped = new Uint8Array(await crypto.subtle.wrapKey('raw', dk, kek, { name: 'AES-GCM', iv }));
  await put('meta', { ...meta, salt, iter: ITER, iv, wrapped, fails: 0, lockUntil: 0 });
}

export function lock() { dataKey = null; curKey = null; curSlot = 'data'; curId = 'main'; }

/* "Stay signed in on this device": the data key is kept in this browser's storage as a non-exportable key,
   so the app opens without the passcode. The phone's own screen lock then protects it. */
export async function setRemember(on) {
  if (on) { if (!dataKey) throw { code: 'locked' }; await put('remember', { key: dataKey, at: Date.now() }); }
  else await del('remember');
}
export async function isRemembered() { const r = await get('remember'); return !!(r && r.key); }
export async function openRemembered() {
  const r = await get('remember');
  if (!r || !r.key) return false;
  dataKey = r.key;
  try { await load(); return true; } catch (e) {
    dataKey = null;
    // only a key that really does not open the data is forgotten; a passing storage error must not sign the user out
    if (e && e.name === 'OperationError') { await del('remember').catch(() => { }); return false; }
    throw e;
  }
}

async function readSlot(slot, key) {
  const rec = await get(slot);
  if (!rec) return null;
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: rec.iv }, key, rec.ct);
  return JSON.parse(dec.decode(pt));
}
async function writeSlot(slot, key, obj) {
  const iv = rand(12);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(typeof obj === 'string' ? obj : JSON.stringify(obj))));
  await put(slot, { iv, ct, at: Date.now() });
}

/** Reads the account on screen (the main one unless another was chosen). */
export async function load() {
  if (!dataKey) throw { code: 'locked' };
  return readSlot(curSlot, keyNow());
}

export async function save(obj) {
  if (!dataKey) throw { code: 'locked' };
  await writeSlot(curSlot, keyNow(), obj);
}

/* ---- more accounts (v3.14) ----
   The main account is never moved: it stays in 'data', with the main key, exactly as before.
   Every other account has its own random key and its own slot 'data:<id>'. Their keys live in the list 'accounts',
   which is encrypted with the main key - so one code opens them all, and without it nothing can be read.
   'active' holds only the id of the account last on screen (no name, no money). */
const ACC_ID = /^[0-9a-f]{16}$/;
const hex = u8 => [...u8].map(b => b.toString(16).padStart(2, '0')).join('');
async function readList() {
  if (!dataKey) throw { code: 'locked' };
  const l = await readSlot('accounts', dataKey);
  return { mainName: '', list: [], ...(l || {}) };
}
const writeList = l => writeSlot('accounts', dataKey, l);
// every change to the list runs one after another, so two changes never overwrite each other (and no key is lost)
let listQ = Promise.resolve();
function editList(fn) {
  const run = listQ.then(async () => { const l = await readList(); const r = await fn(l); await writeList(l); return r; });
  listQ = run.catch(() => { });
  return run;
}
/** The only icons an account can have (a name or icon from a backup or the other phone is never put on the page as is). */
export const ACC_ICONS = ['wallet', 'house-line', 'heart', 'baby', 'car', 'airplane', 'gift', 'paw', 'graduation', 'coins'];
const okIcon = (i, dflt) => ACC_ICONS.includes(i) ? i : dflt;
const pub = a => ({ id: a.id, name: a.name, icon: okIcon(a.icon, 'house-line'), sync: a.sync ? { on: true, at: a.sync.at || 0 } : null });

/** The accounts, main first: [{id:'main', name, icon}, ...]. Keys are never returned. */
export async function accounts() {
  const l = await readList();
  return [{ id: 'main', name: l.mainName || 'אישי', icon: okIcon(l.mainIcon, 'wallet'), sync: null }, ...l.list.map(pub)];
}
export const currentAccount = () => curId;

export async function createAccount(name, icon) {
  const key = b64(new Uint8Array(await crypto.subtle.exportKey('raw', await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']))));
  return editList(l => {
    if (l.list.length >= 12) throw { code: 'many' };
    const id = hex(rand(8));
    l.list.push({ id, name: String(name || '').trim().slice(0, 24) || 'חשבון', icon: okIcon(icon, 'house-line'), key, created: Date.now() });
    return id;
  });
}
export async function renameAccount(id, name, icon) {
  const n = String(name || '').trim().slice(0, 24);
  return editList(l => {
    if (id === 'main') { if (n) l.mainName = n; if (ACC_ICONS.includes(icon)) l.mainIcon = icon; }
    else { const a = l.list.find(x => x.id === id); if (!a) throw { code: 'missing' }; if (n) a.name = n; if (ACC_ICONS.includes(icon)) a.icon = icon; }
  });
}
/** Deletes one extra account and all its data. The main account cannot be deleted here ("מחיקת הכל" does that). */
export async function deleteAccount(id) {
  if (id === 'main' || !ACC_ID.test(id)) throw { code: 'main' };
  if (curId === id) { curKey = null; curSlot = 'data'; curId = 'main'; await put('active', 'main').catch(() => { }); }
  await editList(l => { l.list = l.list.filter(a => a.id !== id); });
  await del('data:' + id); await del('base:' + id);
}
async function keyOf(id) {
  const a = (await readList()).list.find(x => x.id === id);
  if (!a) throw { code: 'missing' };
  return crypto.subtle.importKey('raw', unb64(a.key), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}
/** Which account load()/save() use right now - kept in memory so a failed switch goes back with no storage step. */
export const slotState = () => ({ curKey, curSlot, curId });
export function restoreSlot(s) { curKey = s.curKey; curSlot = s.curSlot; curId = s.curId; put('active', curId).catch(() => { }); }
/** Puts another account on screen. The next load()/save() read and write that account only. */
export async function useAccount(id) {
  if (!dataKey) throw { code: 'locked' };
  if (id === 'main' || !id) { curKey = null; curSlot = 'data'; curId = 'main'; }
  else { if (!ACC_ID.test(id)) throw { code: 'missing' }; const k = await keyOf(id); curKey = k; curSlot = 'data:' + id; curId = id; }
  await put('active', curId).catch(() => { });
}
/** The account that was on screen last time (falls back to the main one if it is gone). */
export async function lastAccount() {
  const id = await get('active').catch(() => null);
  if (!id || id === 'main' || !ACC_ID.test(id)) return 'main';
  try { return (await readList()).list.some(a => a.id === id) ? id : 'main'; } catch { return 'main'; }
}
/** Reads or writes any account without switching to it (for a backup that holds all of them, and for sync). */
export async function loadAccount(id) { return id === 'main' ? readSlot('data', dataKey) : readSlot('data:' + id, await keyOf(id)); }
export async function saveAccount(id, obj) { if (id === 'main') return writeSlot('data', dataKey, obj); return writeSlot('data:' + id, await keyOf(id), obj); }
/** Everything a full backup needs about the extra accounts (with their keys and sync codes, inside the encrypted file). */
export async function accountsForBackup() { return (await readList()).list.map(a => ({ ...a })); }
/** Puts an account from a backup back (same id = replaced). */
export async function restoreAccount(a, data) {
  if (!a || !ACC_ID.test(a.id)) return;
  const row = { id: a.id, name: String(a.name || 'חשבון').slice(0, 24), icon: okIcon(a.icon, 'house-line'), key: String(a.key), created: Number(a.created) || Date.now(), ...(a.sync ? { sync: a.sync } : {}) };
  try { if (unb64(row.key).length !== 32) return; } catch { return; }
  const ok = await editList(l => {
    const i = l.list.findIndex(x => x.id === a.id);
    if (i >= 0) l.list[i] = row; else { if (l.list.length >= 12) return false; l.list.push(row); }
    return true;
  });
  if (!ok) return;
  // the last synced copy belongs to the data before the restore: without it the next sync only adds, never deletes
  await del('base:' + a.id);
  await saveAccount(a.id, data);
}

/* ---- sync codes of one account (kept inside the encrypted list) and the last synced copy ---- */
export async function syncInfo(id) { const a = (await readList()).list.find(x => x.id === id); return a && a.sync ? { ...a.sync } : null; }
export async function setSync(id, sync) {
  await editList(l => { const a = l.list.find(x => x.id === id); if (!a) throw { code: 'missing' }; if (sync) a.sync = sync; else delete a.sync; });
  if (!sync) await del('base:' + id);
}
/** Updates only the "last synced" time, and only if this account is still shared with the same box. */
export async function touchSync(id, room) {
  await editList(l => { const a = l.list.find(x => x.id === id); if (a && a.sync && a.sync.room === room) a.sync.at = Date.now(); });
}
export async function loadBase(id) { return readSlot('base:' + id, await keyOf(id)); }
export async function saveBase(id, obj) { return writeSlot('base:' + id, await keyOf(id), obj); }

/**
 * Deletes everything on this device. Resolves 'done', 'blocked' (another tab of the app is open: the deletion finishes
 * by itself once it closes) or 'failed'. The callers reload in every case, so the app locks again.
 */
export function wipe() {
  dataKey = null;
  const clean = () => {
    try { for (const k of ['stashwise-had-data', 'stashwise-saved-seen', 'stashwise-unsaved']) localStorage.removeItem(k); } catch { }
    try { if (self.caches) caches.delete('shefa-inbox'); } catch { }
  };
  return new Promise(res => {
    const r = indexedDB.deleteDatabase(DB);
    let t = null;
    r.onsuccess = () => { clearTimeout(t); clean(); res('done'); };
    r.onerror = () => { clearTimeout(t); res('failed'); };
    r.onblocked = () => { t = setTimeout(() => res('blocked'), 3000); };
  });
}

/* ---- encrypted backup file (to move data between devices) ---- */
const b64 = u8 => btoa(String.fromCharCode(...u8));
const b64big = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

export async function exportBackup(obj, pass) {
  const salt = rand(16), iv = rand(12);
  const key = await deriveKek(pass, salt, ITER, ['encrypt', 'decrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(obj))));
  return JSON.stringify({ format: 'shefa-backup', v: 1, iter: ITER, salt: b64(salt), iv: b64(iv), data: b64big(ct) });
}
export async function importBackup(text, pass) {
  let f;
  try { f = JSON.parse(text); } catch { throw { code: 'format' }; }
  if (f.format !== 'shefa-backup') throw { code: 'format' };
  const iter = Number(f.iter) || ITER;
  if (iter < 10000 || iter > 5000000) throw { code: 'format' };
  let salt, iv, data;
  try { salt = unb64(f.salt); iv = unb64(f.iv); data = unb64(f.data); } catch { throw { code: 'format' }; }
  const key = await deriveKek(pass, salt, iter, ['encrypt', 'decrypt']);
  try {
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data);
    return JSON.parse(dec.decode(pt));
  } catch { throw { code: 'wrong' }; }
}
