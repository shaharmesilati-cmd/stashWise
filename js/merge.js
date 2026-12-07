// Joins two copies of one shared account (this phone and the other one) without losing anyone's work.
// Three-way: compares each side to the last copy both had ("base"). What only one side changed is taken;
// what both changed the same way is kept once; a real clash keeps this phone's version, and an edit always beats a delete.
// Pure functions: no storage, no network - tested in tests/calc.test.mjs.

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const byId = list => { const m = new Map(); for (const x of Array.isArray(list) ? list : []) if (x && typeof x === 'object' && x.id != null) m.set(String(x.id), x); return m; };

/** One value, three versions. undefined = not there (deleted, or never added). */
export function pick(b, l, r) {
  if (same(l, r)) return l;
  if (same(l, b)) return r;          // only the other phone changed it (or deleted it)
  if (same(r, b)) return l;          // only this phone changed it
  if (l === undefined) return r;     // deleted here, edited there: the edit wins
  if (r === undefined) return l;
  return l;                          // both edited: this phone's version
}

/** Lists of items with an id (purchases, goals, fixed costs, categories, vault locks): item by item, order of this phone first. */
export function mergeList(base, local, remote) {
  const B = byId(base), L = byId(local), R = byId(remote);
  const ids = [...L.keys(), ...[...R.keys()].filter(k => !L.has(k))];
  for (const k of B.keys()) if (!ids.includes(k)) ids.push(k);
  const out = [];
  for (const k of ids) { const v = pick(B.get(k), L.get(k), R.get(k)); if (v !== undefined) out.push(v); }
  return out;
}

const isIdList = v => Array.isArray(v) && v.length > 0 && v.every(x => x && typeof x === 'object' && x.id != null);
const isPlain = v => !!v && typeof v === 'object' && !Array.isArray(v);

/** Settings that belong to one phone and are never taken from the other one. */
export const LOCAL_ONLY = ['autoLockMin', 'lastBackup'];

export function mergeSettings(base, local, remote) {
  base = isPlain(base) ? base : {}; local = isPlain(local) ? local : {}; remote = isPlain(remote) ? remote : {};
  const out = {};
  for (const k of new Set([...Object.keys(local), ...Object.keys(remote), ...Object.keys(base)])) {
    if (LOCAL_ONLY.includes(k)) { if (k in local) out[k] = local[k]; continue; }
    const b = base[k], l = local[k], r = remote[k];
    let v;
    if (isIdList(l) || isIdList(r) || isIdList(b)) v = mergeList(b, l, r);
    else if (k === 'rules' && (isPlain(l) || isPlain(r))) { // shop -> category, learned on either phone
      v = {};
      for (const s of new Set([...Object.keys(l || {}), ...Object.keys(r || {}), ...Object.keys(b || {})])) {
        const x = pick((b || {})[s], (l || {})[s], (r || {})[s]); if (x !== undefined) v[s] = x;
      }
    } else v = pick(b, l, r);
    if (v !== undefined) out[k] = v;
  }
  return out;
}

/** The whole account. base may be null (first time: nothing is deleted, everything from both sides is kept). */
export function mergeData(base, local, remote) {
  base = base || {}; local = local || {}; remote = remote || {};
  const rej = [...(local.rejected || []), ...(remote.rejected || [])];
  const seen = new Set();
  return {
    v: 1,
    settings: mergeSettings(base.settings, local.settings, remote.settings),
    tx: mergeList(base.tx, local.tx, remote.tx),
    rejected: rej.filter(x => { const k = JSON.stringify(x); if (seen.has(k)) return false; seen.add(k); return true; }).slice(-500),
  };
}

/** Is there anything to send? (Only what syncs counts: one phone's lock timer is not a change.) */
export function sameShared(a, b) {
  const strip = d => d && { ...d, settings: Object.fromEntries(Object.entries(d.settings || {}).filter(([k]) => !LOCAL_ONLY.includes(k))) };
  return same(strip(a), strip(b));
}
