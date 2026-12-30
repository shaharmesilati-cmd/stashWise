// App state in memory while unlocked; persisted encrypted through vault.js.
import * as vault from './vault.js';
import { budgetKeyOf, isoOf, REFUND, dataChanged, txKey, periodOf, salaryRows } from './calc.js';
import { uid, num } from './util.js';

export const CAT_COLORS = ['#22B573', '#FF8A4C', '#3D7BFA', '#F6B829', '#8B6CF6', '#F2559A', '#14B8C9', '#F15B5B', '#5B6CFF', '#E5A00D', '#7E8AA3', '#84C341'];
const OLD_COLORS = ['#21A38A', '#F2865E', '#5B8DEF', '#E9B23C', '#9C7FE3', '#E35D7A', '#4CAF7D', '#2AA7C9', '#D46FB5', '#A98467', '#7D8C99', '#F0A04B'];
export const CAT_ICONS = ['shopping-cart', 'fork-knife', 'car', 't-shirt', 'house-line', 'first-aid', 'popcorn', 'wifi', 'gift', 'dots-circle', 'coffee', 'airplane', 'baby', 'barbell', 'paw', 'book', 'lightning', 'graduation', 'gas', 'bus', 'heart', 'pill', 'scissors', 'game', 'arrow-u-up-left', 'tag'];
const DEFAULT_CATS = [
  ['super', 'סופר ומכולת', 'shopping-cart', 30], ['food', 'אוכל בחוץ וקפה', 'fork-knife', 10], ['transport', 'רכב ותחבורה', 'car', 14],
  ['shopping', 'קניות וביגוד', 't-shirt', 9], ['home', 'בית', 'house-line', 8], ['health', 'בריאות ופארם', 'first-aid', 6],
  ['fun', 'בילויים ופנאי', 'popcorn', 8], ['subs', 'מנויים ותקשורת', 'wifi', 4], ['gifts', 'מתנות', 'gift', 3], ['refund', 'כסף שחזר', 'arrow-u-up-left', 0], ['other', 'שונות', 'dots-circle', 8],
];
export function defaultSettings() {
  return {
    name: '', income: 0, startDay: 1, savings: { mode: 'percent', value: 10 }, goals: [], fixed: [], rules: {}, autoLockMin: 5, locks: [],
    categories: DEFAULT_CATS.map(([id, name, icon, weight], i) => ({ id, name, icon, color: id === 'refund' ? '#14B8C9' : CAT_COLORS[i] })),
  };
}
const str = (v, max = 80) => String(v ?? '').slice(0, max);
/** Ids come from backups and from a shared account too, and end up inside the page: only letters, digits and _ : . - stay.
 *  The same id always becomes the same text, so a purchase still finds its category. */
const cleanId = (v, max) => str(v, max).replace(/[^\p{L}\p{N}_:.-]/gu, '');
const isObj = x => !!x && typeof x === 'object';
const pos = v => Math.max(0, num(v)); // money in the budget screen is never negative
export function normalizeSettings(d) {
  const s = defaultSettings();
  if (!d || typeof d !== 'object') return s;
  s.name = str(d.name, 30);
  s.income = pos(d.income);
  s.startDay = Math.min(28, Math.max(1, parseInt(d.startDay) || 1));
  s.autoLockMin = [1, 5, 15, 30].includes(+d.autoLockMin) ? +d.autoLockMin : 5;
  s.lastBackup = Number(d.lastBackup) || 0;
  s.byCharge = d.byCharge === true;
  s.fixedSalary = d.fixedSalary === true; // the salary is the same every month: plan with it, no "estimated"
  s.carryOver = d.carryOver === true; // "כסף נצבר": what a month does not spend joins the next month (this account only)
  s.smooth = d.smooth !== false; // base salary + cushion (on unless turned off)
  s.baseIncome = pos(d.baseIncome); // 0 = automatic (lowest of the last 3 salaries)
  s.closed = /^\d{4}-\d{2}$/.test(d.closed || '') ? d.closed : ''; // the last month whose summary card was handled
  s.locks = (Array.isArray(d.locks) ? d.locks : []).filter(l => l && validISO(l.date) && Number(l.amount) > 0).map(l => ({ id: String(l.id || uid()), date: l.date, amount: Math.round(Number(l.amount)) })).slice(-600);
  if (d.savings) s.savings = { mode: d.savings.mode === 'fixed' ? 'fixed' : 'percent', value: d.savings.mode === 'fixed' ? pos(d.savings.value) : Math.min(100, pos(d.savings.value)) };
  if (Array.isArray(d.goals)) s.goals = d.goals.filter(isObj).map(g => ({ id: cleanId(g.id) || uid(), name: str(g.name), target: pos(g.target), monthly: pos(g.monthly), saved: pos(g.saved) }));
  if (Array.isArray(d.fixed)) s.fixed = d.fixed.filter(isObj).map(f => ({ id: cleanId(f.id) || uid(), name: str(f.name), amount: pos(f.amount), keyword: str(f.keyword, 40), ...(/^\d{4}-\d{2}$/.test(f.until || '') ? { until: f.until } : {}) }));
  if (Array.isArray(d.categories) && d.categories.length) s.categories = d.categories.filter(isObj).map((c, i) => ({
    id: cleanId(c.id) || uid(), name: str(c.name, 40), icon: CAT_ICONS.includes(c.icon) ? c.icon : 'tag',
    color: OLD_COLORS.includes(String(c.color).toUpperCase()) ? CAT_COLORS[OLD_COLORS.indexOf(String(c.color).toUpperCase())] : /^#[0-9a-f]{6}$/i.test(c.color) ? c.color : CAT_COLORS[i % CAT_COLORS.length],
  }));
  if (!s.categories.some(c => c.id === REFUND)) {
    // added in 2.7 for existing users: sits just before "שונות"
    const at = s.categories.findIndex(c => c.id === 'other');
    s.categories.splice(at < 0 ? s.categories.length : at, 0, { id: REFUND, name: 'כסף שחזר', icon: 'arrow-u-up-left', color: '#14B8C9' });
  }
  for (const c of s.categories) if (c.id === REFUND) c.color = '#14B8C9';
  if (!s.categories.some(c => c.id === 'other')) s.categories.push({ id: 'other', name: 'שונות', icon: 'dots-circle', color: '#7E8AA3' });
  if (d.rules && typeof d.rules === 'object') for (const [k, v] of Object.entries(d.rules)) s.rules[str(k, 80)] = cleanId(v, 40);
  return s;
}
const validISO = d => { if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d || '')) return false; const [y, m, dd] = d.split('-').map(Number); const x = new Date(y, m - 1, dd); return x.getFullYear() === y && x.getMonth() === m - 1 && x.getDate() === dd; };
export function normalizeTx(t) {
  if (!t || !validISO(t.date)) return null;
  return {
    id: str(t.id) || uid(), date: t.date, chargeDate: validISO(t.chargeDate) ? t.chargeDate : undefined, dateGuessed: t.dateGuessed === true || undefined, time: /^\d{2}:\d{2}$/.test(t.time || '') ? t.time : null, place: str(t.place, 40), card: /^\d{4}$/.test(t.card || '') ? t.card : null,
    merchant: str(t.merchant) || 'ללא שם', amount: Math.round(num(t.amount) * 100) / 100,
    category: cleanId(t.category, 40) || 'other', kind: ['expense', 'income', 'card-payment'].includes(t.kind) ? t.kind : 'expense',
    fixedId: cleanId(t.fixedId) || null, installment: t.installment ? str(t.installment, 12) : null, foreign: !!t.foreign,
    note: str(t.note, 120), source: str(t.source, 12) || 'manual', confirmed: !!t.confirmed, added: Number(t.added) || Date.now(), ignored: !!t.ignored, overridden: t.overridden === true || undefined,
    batch: str(t.batch, 24) || undefined, // which upload brought it (one id per save), so a whole upload can be taken back
  };
}

export const state = {
  settings: defaultSettings(), tx: [],
  ui: { curKey: budgetKeyOf(isoOf(new Date()), 1) },
};

/** Applies saved data. Rows that cannot be read (a broken date) are kept aside in `rejected`, never silently deleted. */
function apply(d) {
  state.settings = normalizeSettings(d && d.settings);
  const raw = Array.isArray(d && d.tx) ? d.tx : [];
  state.tx = []; const bad = [];
  for (const t of raw) { const n = normalizeTx(t); if (n) state.tx.push(n); else if (t && typeof t === 'object') bad.push(t); }
  state.rejected = [...(Array.isArray(d && d.rejected) ? d.rejected : []), ...bad].slice(-500);
  state.ui.curKey = budgetKeyOf(isoOf(new Date()), state.settings.startDay);
}
export async function loadState() { apply(await vault.load()); }
/** Does a decrypted backup really hold Stashwise data? (An empty or odd file must never replace what is on the phone.) */
export const isAppData = d => !!d && typeof d === 'object' && Array.isArray(d.tx) && !!d.settings && typeof d.settings === 'object';
/** Replaces everything with a backup. Resolves true when it is saved; on failure the previous data is put back in memory. */
export async function replaceAll(d) {
  if (!isAppData(d)) throw { code: 'format' };
  const prev = { settings: state.settings, tx: state.tx, rejected: state.rejected };
  apply(d);
  persist(true);
  if (await flushNow()) return true;
  Object.assign(state, prev);
  throw { code: 'save' };
}

/** What is saved for one account (the same shape as always). */
export const snapshotOf = () => ({ v: 1, settings: state.settings, tx: state.tx, rejected: state.rejected || [] });

/**
 * Puts another account on screen: saves the one now open, then loads the other.
 * If the new one cannot be read, the old one is put back, so the screen never shows a mix.
 */
export let accountEpoch = 0; // grows on every switch: late work started on another account checks it and gives up
let switching = false;
export async function switchAccount(id) {
  if (!(await flushNow())) throw { code: 'save' };
  const was = vault.slotState();
  if (id === was.curId) return;
  const prev = { settings: state.settings, tx: state.tx, rejected: state.rejected, curKey: state.ui.curKey };
  switching = true; // no save may run while the slot and the data in memory belong to different accounts
  try { await vault.useAccount(id); apply(await vault.load()); accountEpoch++; }
  catch (e) {
    // back to the account that was open, in memory only (no storage step that could fail), with its own data
    vault.restoreSlot(was);
    state.settings = prev.settings; state.tx = prev.tx; state.rejected = prev.rejected; state.ui.curKey = prev.curKey;
    throw e;
  } finally { switching = false; }
  changed('account');
}

/** Shows what came from the other phone (a shared account) and saves it. The month on screen stays. */
export function applyShared(d) {
  const k = state.ui.curKey, keepS = state.settings, keepTx = state.tx;
  apply(d); state.ui.curKey = k;
  // the same objects stay in place: a screen in the middle of typing (the budget) keeps writing into what is saved
  for (const key of Object.keys(keepS)) delete keepS[key];
  Object.assign(keepS, state.settings); state.settings = keepS;
  keepTx.length = 0; keepTx.push(...state.tx); state.tx = keepTx;
  persist(true); changed('sync');
}

/** A full backup: the main account as always (older versions read just that) plus every other account. */
export async function fullBackupData() {
  await flushNow();
  const cur = vault.currentAccount();
  // an account that cannot be read stops the backup: an empty copy in its place would later replace the real one
  const main = cur === 'main' ? snapshotOf() : (await vault.loadAccount('main')) || { v: 1, settings: defaultSettings(), tx: [], rejected: [] };
  const accounts = [];
  for (const a of await vault.accountsForBackup()) {
    const data = a.id === cur ? snapshotOf() : await vault.loadAccount(a.id);
    accounts.push({ ...a, data: data || { v: 1, settings: defaultSettings(), tx: [], rejected: [] } });
  }
  return { ...main, ...(accounts.length ? { accounts } : {}) };
}
/**
 * Restores a backup: the main account from the file, and every account the file holds (accounts on the phone that are
 * not in the file stay). Ends on the main account. On failure nothing on the main account changes.
 */
export async function restoreAll(d) {
  if (!isAppData(d)) throw { code: 'format' };
  if (vault.currentAccount() !== 'main') await switchAccount('main');
  await replaceAll(d);
  let n = 0;
  if (Array.isArray(d.accounts)) for (const a of d.accounts) if (a && isAppData(a.data)) { try { await vault.restoreAccount(a, a.data); n++; } catch (e) { console.error('restore account', e); } }
  changed('account');
  return n;
}

// Saves run one after another (never overlapping), always with the newest data; flushNow waits for all of them.
// A failed save is never hidden: `saveFailed` stays true (and the app shows a bar) until a save works again.
let timer = null, pendingSave = false, chain = Promise.resolve();
export let saveFailed = false;
function setFailed(v) { if (saveFailed !== v) { saveFailed = v; changed('save'); } }
function runSave() {
  if (switching) { pendingSave = true; return chain; }
  pendingSave = false;
  let snapshot;
  try { snapshot = JSON.stringify({ v: 1, settings: state.settings, tx: state.tx, rejected: state.rejected || [] }); }
  catch (e) { console.error('save', e); pendingSave = true; setFailed(true); return chain; }
  chain = chain.then(() => vault.save(snapshot)).then(() => { setFailed(false); bus.dispatchEvent(new CustomEvent('saved')); }, e => {
    console.error('save', e);
    pendingSave = true; // tried again on the next change, flush or "נסה שוב"
    setFailed(true);
  });
  return chain;
}
export function persist(now) {
  dataChanged();
  pendingSave = true;
  clearTimeout(timer);
  if (now) return runSave();
  timer = setTimeout(runSave, 120);
}
/** Waits for every save. Returns true only if everything in memory is now stored on the device. */
export async function flushNow() {
  clearTimeout(timer);
  await chain; // a save already running may fail and ask for another try - so check only after it ends
  if (pendingSave && vault.isUnlocked()) await runSave();
  return !pendingSave && !saveFailed;
}

export const catById = id => state.settings.categories.find(c => c.id === id) || state.settings.categories.find(c => c.id === 'other');
/** Creates a category (or returns the one with the same name) and returns its id. It is placed before "כסף שחזר" and "שונות". */
export function addCategory(name, icon = 'tag') {
  name = String(name || '').trim().slice(0, 40); if (!name) return null;
  const S = state.settings, same = S.categories.find(c => c.name.trim() === name);
  if (same) return same.id === REFUND ? null : same.id;
  const at = S.categories.findIndex(c => c.id === REFUND || c.id === 'other');
  const c = { id: uid(), name, icon: CAT_ICONS.includes(icon) ? icon : 'tag', color: CAT_COLORS[S.categories.length % CAT_COLORS.length] };
  S.categories.splice(at < 0 ? S.categories.length : at, 0, c);
  persist();
  return c.id;
}
/** Adds or updates transactions. Returns how many were really stored (a row with a broken date is not). */
export function upsertTx(list) {
  let n0 = 0;
  for (const t of list) {
    const n = normalizeTx(t); if (!n) continue;
    const i = state.tx.findIndex(x => x.id === n.id);
    if (i >= 0) state.tx[i] = n; else state.tx.push(n);
    n0++;
  }
  persist();
  return n0;
}
/** The salary of one budget month: every salary-size income counted in it (typed, pay slip or bank). */
export function monthSalary(key) {
  return Math.round(salaryRows(state.settings, state.tx, key).reduce((a, t) => a + (Number(t.amount) || 0), 0) * 100) / 100;
}
/**
 * Sets the salary of one month (typed by hand). Replaces what was typed before for that month - never adds up.
 * A salary that came from the bank or a pay slip stays; only the difference is typed on top. 0 clears the typed part.
 * Returns { fromOther }: how much of the month came from other rows.
 */
export function setMonthSalary(key, amount) {
  const S = state.settings, sd = S.startDay || 1, v = Math.round(Math.max(0, Number(amount) || 0) * 100) / 100;
  const inKey = t => t.kind === 'income' && t.date && txKey(t, S) === key;
  // 1. forget what was typed before for this month, and bring back the salary rows it had set aside
  state.tx = state.tx.filter(t => !(inKey(t) && t.source === 'salary'));
  for (const t of state.tx) if (inKey(t) && t.overridden) { t.ignored = false; t.overridden = undefined; }
  const fromOther = salaryRows(S, state.tx, key).reduce((a, t) => a + (Number(t.amount) || 0), 0);
  // 2. what is typed IS the salary of the month: other salary rows of that month are set aside (kept, not counted)
  if (v > 0) {
    const others = new Set(salaryRows(S, state.tx, key).map(t => t.id));
    for (const t of state.tx) if (others.has(t.id)) { t.ignored = true; t.overridden = true; }
    const n = normalizeTx({ id: uid(), date: isoOf(periodOf(key, sd).start), merchant: 'משכורת', amount: v, kind: 'income', category: 'other', source: 'salary', confirmed: true, added: Date.now() });
    if (n) state.tx.push(n);
  }
  persist();
  return { fromOther };
}
/** A real salary (slip or bank file) arrived for this month: the typed one is removed so the two never add up. */
export function dropTypedSalary(key) {
  const S = state.settings, n = state.tx.length;
  state.tx = state.tx.filter(t => !(t.source === 'salary' && t.kind === 'income' && txKey(t, S) === key));
  if (state.tx.length !== n) persist();
}
export function removeTx(id) { state.tx = state.tx.filter(t => t.id !== id); persist(); }
/**
 * Removes many transactions at once. Returns the removed rows.
 * Deletes made close together (10s) pile up, so one "ביטול" brings back all of them, never a part.
 */
let pile = null;
export function removeTxs(ids) {
  const set = new Set(ids), removed = state.tx.filter(t => set.has(t.id));
  if (!removed.length) return removed;
  state.tx = state.tx.filter(t => !set.has(t.id)); persist(true);
  if (pile && pile.epoch === accountEpoch && Date.now() - pile.at < 10000) pile.rows.push(...removed);
  else pile = { rows: [...removed], epoch: accountEpoch };
  pile.at = Date.now();
  return removed;
}
/** "ביטול" for removeTxs: puts the rows back only into the account they came from. Returns how many came back. */
export function undoRemove() {
  if (!pile || pile.epoch !== accountEpoch) { pile = null; return 0; }
  const have = new Set(state.tx.map(t => t.id)), back = pile.rows.filter(t => !have.has(t.id));
  pile = null; state.tx.push(...back); persist(true);
  return back.length;
}

// Simple change notifications for re-rendering.
export const bus = new EventTarget();
export const changed = (what = 'data') => (dataChanged(), bus).dispatchEvent(new CustomEvent('change', { detail: what }));
