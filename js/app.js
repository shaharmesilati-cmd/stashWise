import * as vault from './vault.js';
import { state, loadState, restoreAll, flushNow, bus, changed, persist, upsertTx, isAppData, saveFailed, switchAccount } from './store.js';
import * as store from './store.js';
import * as accounts from './views/accounts.js';
import { budgetKeyOf, isoOf, shiftKey, periodOf } from './calc.js';
import { $, $$, esc, ic, toast, openSheet, monthName } from './util.js';
import * as home from './views/home.js';
import * as expenses from './views/expenses.js';
import * as add from './views/add.js';
import * as budget from './views/budget.js';
import * as more from './views/more.js';
import { readShots, isBusy } from './views/add.js';
import { classify, historyOf, AUTO } from './categorize.js';

const VIEWS = { home, expenses, add, budget, more };
const MONTH_VIEWS = ['home', 'expenses'];
let view = 'home';

/* ---------------- lock screen ---------------- */
const MARK = 'stashwise-had-data';
const markSet = () => { try { localStorage.setItem(MARK, String(Date.now())); } catch { } };
const markGet = () => { try { return localStorage.getItem(MARK); } catch { return null; } };
/** iPhone/iPad Safari, not opened from the home screen: data saved here would not be seen by the home-screen app. */
const iosBrowser = () => navigator.standalone === false;

function lockScreen(mode) {
  const el = $('#lock');
  el.hidden = false; $('#app').hidden = true;
  const setup = mode === 'setup';
  el.innerHTML = `<div class="lock-card">
    <div class="lock-logo">${ic('wallet', 'big')}</div>
    <h1>Stashwise</h1>
    <p class="lock-sub">${setup ? 'כמה אפשר להוציא היום, וכמה חסכת' : 'הקוד שלך'}</p>
    ${setup && iosBrowser() ? `<div class="install-hint" role="note" aria-label="קודם מוסיפים למסך הבית: כפתור השיתוף ואז הוספה למסך הבית"><span class="ih-step">${ic('export')}</span>${ic('caret-left')}<span class="ih-step">${ic('plus-square')}הוספה למסך הבית</span></div>` : ''}
    ${setup && markGet() ? `<div class="notice">${ic('warning')}<span>הנתונים שהיו כאן נמחקו מהדפדפן. יש גיבוי? אפשר לשחזר אותו למטה.</span></div>` : ''}
    <form id="lock-form" class="lock-form" autocomplete="off" novalidate>
      <div class="field"><label for="lk-pass">${setup ? 'קוד חדש' : 'קוד'}</label>
        <div class="pass-wrap"><input id="lk-pass" type="password" inputmode="text" autocomplete="${setup ? 'new-password' : 'current-password'}" required minlength="6"${setup ? ' placeholder="6 תווים לפחות"' : ''}>
        <button type="button" class="icon-btn" id="lk-eye" aria-label="הצגת הקוד">${ic('eye')}</button></div></div>
      ${setup ? `<div class="field"><label for="lk-pass2">הקוד שוב</label><input id="lk-pass2" type="password" autocomplete="new-password" required></div>
        <p class="lk-warn">${ic('warning')}קוד שנשכח - אי אפשר לשחזר</p>` : ''}
      <label class="check"><input type="checkbox" id="lk-rem"> <span>להישאר מחובר במכשיר הזה</span></label>
      <div id="lk-err" class="form-err" role="alert" hidden></div>
      <button class="btn primary wide" id="lk-go" type="submit">${setup ? ic('lock-key') + 'בואו נתחיל' : ic('lock') + 'פתיחה'}</button>
      ${setup ? `<label class="link-btn" role="button" tabindex="0" for="lk-file">${ic('upload')}שחזור מגיבוי</label><input id="lk-file" type="file" accept=".stash,.kis,.shefa,application/json" hidden>` : `<button class="link-btn" type="button" id="lk-forgot">שכחתי את הקוד</button>`}
    </form>
    <p class="lock-foot">${ic('shield')} בלי חשבון, בלי שרת. הנתונים לא יוצאים מהמכשיר.</p></div>`;
  const pass = $('#lk-pass'), err = $('#lk-err'), go = $('#lk-go');
  const showErr = m => { err.textContent = m; err.hidden = !m; };
  $('#lk-eye').onclick = e => { const show = pass.type === 'password'; pass.type = show ? 'text' : 'password'; e.currentTarget.setAttribute('aria-pressed', String(show)); };
  if (!iosBrowser()) setTimeout(() => pass.focus(), 50);
  if (!setup) $('#lk-forgot').onclick = forgotFlow;
  if (setup) $('#lk-file').onchange = e => {
    const file = e.target.files[0]; e.target.value = ''; if (!file) return;
    const p = pass.value;
    if (p.length < 6 || p !== $('#lk-pass2').value) return showErr('קודם קוד חדש (פעמיים), ואז קובץ הגיבוי.');
    openSheet('שחזור מגיבוי', `<p class="hint">הקובץ ${esc(file.name)} ייפתח עם הסיסמה שבחרת כשיצרת אותו.</p>
      <div class="field"><label for="rb-p">סיסמת הגיבוי</label><input id="rb-p" type="password" autocomplete="current-password"></div>
      <button class="btn primary wide" id="rb-go" type="button">${ic('upload')}שחזור</button>`, (sh, close) => {
      $('#rb-go', sh).onclick = async () => {
        const b = $('#rb-go', sh); b.disabled = true; b.innerHTML = '<span class="spin"></span>פותח…';
        try {
          if (file.size > 30 * 1024 * 1024) throw { code: 'format' };
          const d = await vault.importBackup(await file.text(), $('#rb-p', sh).value);
          if (!isAppData(d)) throw { code: 'format' }; // checked before anything is created on the phone
          await vault.create(p); await restoreAll(d);
          try { await vault.setRemember($('#lk-rem').checked); } catch { }
          close(); markSet(); startApp(false); toast(`שוחזרו ${state.tx.length} תנועות`);
        } catch (x) { b.disabled = false; b.innerHTML = `${ic('upload')}שחזור`; toast(restoreError(x)); }
      };
    });
  };
  $('#lock-form').onsubmit = async e => {
    e.preventDefault(); showErr('');
    const p = pass.value;
    if (setup) {
      if (p.length < 6) return showErr('לפחות 6 תווים.');
      if (p !== $('#lk-pass2').value) return showErr('הקודים לא זהים.');
    }
    go.disabled = true; go.innerHTML = `<span class="spin"></span>${setup ? 'מכין…' : 'פותח…'}`;
    try {
      if (setup) {
        await vault.create(p);
        persist(true);
      } else {
        await vault.unlock(p);
        try { await loadState(); } catch (e) { console.error('load', e); vault.lock(); throw { code: 'load' }; }
      }
      pass.value = '';
      try { await vault.setRemember($('#lk-rem').checked); } catch { }
      markSet();
      startApp(setup);
    } catch (x) {
      go.disabled = false; go.innerHTML = setup ? ic('lock-key') + 'בואו נתחיל' : ic('lock') + 'פתיחה';
      if (x && x.code === 'wrong') showErr(x.fails >= 5 ? 'קוד שגוי. צריך לחכות רגע.' : 'קוד שגוי.');
      else if (x && x.code === 'wait') {
        let n = x.seconds; go.disabled = true;
        const tick = () => { if (!err.isConnected) return clearInterval(iv); if (n <= 0) { clearInterval(iv); showErr(''); go.disabled = false; return; } showErr(`יותר מדי ניסיונות שגויים. אפשר לנסות שוב בעוד ${n} שניות.`); n--; };
        const iv = setInterval(tick, 1000); tick();
      }
      else if (x && x.code === 'load') showErr('הקוד נכון, אבל הנתונים לא נקראו. אפשר לנסות שוב, ואם זה חוזר - לשחזר מגיבוי ("שכחתי את הקוד").');
      else { console.error('unlock', x); showErr('משהו לא עבד. אפשר לנסות שוב. בגלישה פרטית האפליקציה לא עובדת.'); }
      pass.select();
    }
  };
}

function forgotFlow() {
  openSheet('שכחתי את הקוד', `<p>בלי הקוד אי אפשר לפתוח את הנתונים. יש גיבוי? אפשר למחוק הכול, לבחור קוד חדש ולשחזר אותו.</p>
    <div class="field"><label for="wipe-word">לאישור, כותבים: מחק</label><input id="wipe-word" type="text"></div>
    <button class="btn danger wide" id="wipe-go">${ic('trash')}מחיקת כל הנתונים במכשיר</button>`, (sh, close) => {
    $('#wipe-go', sh).onclick = async () => {
      if ($('#wipe-word', sh).value.trim() !== 'מחק') { toast('צריך לכתוב "מחק"'); return; }
      close(); await wipeAndReload();
    };
  });
}
/** After "delete everything": say what happened, then reload (the app locks again either way). */
export async function wipeAndReload() {
  const r = await vault.wipe();
  if (r === 'done') { location.reload(); return; }
  toast(r === 'blocked' ? 'המחיקה תושלם כשכל החלונות של האפליקציה ייסגרו.' : 'המחיקה לא הצליחה. אפשר לנסות שוב.');
  setTimeout(() => location.reload(), 3500);
}
export const restoreError = x => x && x.code === 'wrong' ? 'הסיסמה שגויה'
  : x && x.code === 'save' ? 'השחזור לא נשמר במכשיר (אולי אין מקום). הנתונים הקודמים נשארו.'
  : 'זה לא קובץ גיבוי של Stashwise';

/* ---------------- app shell ---------------- */
export const session = { remembered: false };
async function startApp(firstRun) {
  $('#lock').hidden = true; $('#lock').innerHTML = '';
  $('#app').hidden = false;
  try { localStorage.removeItem('stashwise-saved-seen'); } catch { } // left by older versions (plain-text amount)
  // the account that was on screen last time (the main one for everyone who never added another)
  try { const last = await vault.lastAccount(); if (last !== 'main') await switchAccount(last); } catch (e) { console.error('account', e); }
  await accounts.refresh();
  session.remembered = await vault.isRemembered().catch(() => false);
  $('#lock-now').hidden = session.remembered;
  if (!session.remembered) startAutoLock();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => { });
  show(firstRun ? 'home' : (location.hash.slice(1) || 'home')); // a new user lands on the two first steps
  try { if (localStorage.getItem('stashwise-unsaved')) { localStorage.removeItem('stashwise-unsaved'); toast('השינויים האחרונים לפני הנעילה לא נשמרו.'); } } catch { }
  takeShared();
  autoClassify();
  accounts.wireSync();
}

/* Purchases still waiting in "other" get another try with everything learned so far. */
function autoClassify() {
  const epoch = store.accountEpoch; // the account may change before this finishes: then it gives up
  const ids = new Set(state.settings.categories.map(c => c.id));
  const history = historyOf(state.tx);
  const since = isoOf(new Date(Date.now() - 120 * 864e5)); // older purchases were tried many times already
  const todo = state.tx.filter(t => t.kind === 'expense' && (t.category || 'other') === 'other' && !t.confirmed && t.date >= since).slice(-300);
  const upd = [];
  const step = i => {
    for (const t of todo.slice(i, i + 20)) {
      const r = classify(t.merchant, { rules: state.settings.rules, ids, history, cats: state.settings.categories });
      if (r.conf >= AUTO) upd.push({ ...t, category: r.cat });
    }
    if (store.accountEpoch !== epoch) return;
    if (i + 20 < todo.length) { setTimeout(() => step(i + 20), 16); return; } // never block taps for long
    if (upd.length && vault.isUnlocked()) { upsertTx(upd); changed(); toast(`${upd.length} קניות סווגו לבד`); }
  };
  if (todo.length) setTimeout(() => step(0), 600);
}

/* Screenshots shared to the app from the gallery wait in a temporary cache. Read them once, then delete. */
const INBOX = 'shefa-inbox';
async function takeShared() {
  if (!('caches' in window)) return;
  try {
    if (!(await caches.has(INBOX))) return;
    const c = await caches.open(INBOX);
    const files = [];
    for (const req of await c.keys()) {
      const res = await c.match(req);
      if (res) { const b = await res.blob(); files.push(new File([b], 'shared.png', { type: b.type || 'image/png' })); }
    }
    await caches.delete(INBOX); // gone from storage before we even start reading
    if (files.length) { show('add'); readShots(files); }
  } catch { try { await caches.delete(INBOX); } catch { } }
}
// Shared screenshots that were never opened (app left locked) are deleted after 10 minutes.
(async () => {
  try {
    if (!('caches' in window) || !(await caches.has(INBOX))) return;
    const c = await caches.open(INBOX);
    for (const req of await c.keys()) { const r = await c.match(req); if (!r || Date.now() - +(r.headers.get('x-at') || 0) > 600000) await c.delete(req); }
  } catch { }
})();

function renderHeader() {
  const k = state.ui.curKey, sd = state.settings.startDay;
  $('#m-label').textContent = monthName(k);
  const { start, end } = periodOf(k, sd);
  $('#m-range').textContent = sd === 1 ? '' : `${start.getDate()}.${start.getMonth() + 1} – ${end.getDate()}.${end.getMonth() + 1}`;
  $('#month-bar').hidden = !MONTH_VIEWS.includes(view);
  const thisKey = budgetKeyOf(isoOf(new Date()), sd);
  $('#m-today').hidden = k === thisKey;
}

export function show(v) {
  const tt = document.getElementById('toast'); if (tt && !tt.dataset.keep && Date.now() - +(tt.dataset.at || 0) > 800) tt.hidden = true;
  view = VIEWS[v] ? v : 'home';
  if (location.hash.slice(1) !== view) history.replaceState(null, '', '#' + view);
  for (const id of Object.keys(VIEWS)) $('#view-' + id).hidden = id !== view;
  $$('nav.tabs a').forEach(a => { const on = a.dataset.v === view; a.classList.toggle('on', on); a.setAttribute('aria-current', on ? 'page' : 'false'); });
  renderHeader();
  VIEWS[view].render($('#view-' + view));
  window.scrollTo(0, 0);
}
function rerender(detail) {
  if (!vault.isUnlocked()) return;
  renderHeader();
  const v = VIEWS[view];
  if (v.update) v.update($('#view-' + view), detail); else v.render($('#view-' + view));
}
bus.addEventListener('change', e => { if (e.detail === 'account') { const tt = $('#toast'); if (tt) { tt.hidden = true; delete tt.dataset.keep; } if (vault.isUnlocked()) { accounts.refresh(); show(location.hash.slice(1) || 'home'); } } else rerender(e.detail); });
$('#acc-btn').onclick = () => accounts.openAccounts();
window.addEventListener('hashchange', () => { if (vault.isUnlocked()) show(location.hash.slice(1)); });
$('#m-prev').onclick = () => { state.ui.curKey = shiftKey(state.ui.curKey, -1); changed('month'); };
$('#m-next').onclick = () => { state.ui.curKey = shiftKey(state.ui.curKey, 1); changed('month'); };
$('#m-today').onclick = () => { state.ui.curKey = budgetKeyOf(isoOf(new Date()), state.settings.startDay); changed('month'); };
$('#lock-now').onclick = () => lockNow();

/* ---------------- auto lock ---------------- */
let lastActive = Date.now(), hiddenAt = 0, lockTimer = null;
/**
 * Locks: saves, drops the key and reloads (which clears memory). A lock the user asked for waits if saving failed,
 * so nothing is lost. An automatic lock goes ahead anyway: keeping the money private comes first.
 */
let locking = false;
export async function lockNow(auto = false) {
  if (locking) return;
  locking = true;
  let ok = false;
  // never wait forever: a stuck save must not keep the money on screen
  try { ok = await Promise.race([flushNow(), new Promise(r => setTimeout(() => r(false), 4000))]); } catch { }
  if (!ok && !auto) { locking = false; toast('לא ננעל, כי השמירה נכשלה. כדאי לגבות קודם.'); return; }
  // an automatic lock goes ahead; the next opening says that the last changes were not saved
  if (!ok) { try { localStorage.setItem('stashwise-unsaved', '1'); } catch { } }
  vault.lock();
  location.reload(); // drops everything that was in memory
}
export function stopAutoLock() { clearInterval(lockTimer); lockTimer = null; }
export { startAutoLock };
const bump = () => { lastActive = Date.now(); };
['pointerdown', 'keydown', 'scroll', 'touchstart'].forEach(ev => addEventListener(ev, bump, { passive: true }));
function startAutoLock() {
  clearInterval(lockTimer);
  lockTimer = setInterval(() => {
    if (isBusy()) { bump(); return; } // reading screenshots: no taps for a while is normal
    if (Date.now() - lastActive > state.settings.autoLockMin * 60000) lockNow(true);
  }, 15000);
}
document.addEventListener('visibilitychange', () => {
  if (!vault.isUnlocked()) return;
  if (document.hidden) { hiddenAt = Date.now(); flushNow().catch(() => { }); }
  else if (!session.remembered && hiddenAt && Date.now() - hiddenAt > 60000 && !isBusy()) lockNow(true);
});

/* ---------------- a save that failed is never hidden ---------------- */
bus.addEventListener('change', e => {
  if (e.detail !== 'save') return;
  const bar = $('#save-bar'); if (!bar) return;
  bar.hidden = !saveFailed;
});
$('#save-retry').onclick = async () => { persist(true); toast((await flushNow()) ? 'נשמר' : 'עדיין לא נשמר. כדאי ליצור גיבוי.'); };
$('#save-backup').onclick = () => { location.hash = 'more'; };
addEventListener('pagehide', () => { flushNow().catch(() => { }); });

/* ---------------- install + updates ---------------- */
export const install = { prompt: null };
let askedUpdate = false; // the user tapped "עדכון" (also right after a first visit)
addEventListener('beforeinstallprompt', e => { e.preventDefault(); install.prompt = e; changed('install'); });
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').then(reg => {
    const offer = w => {
      const b = $('#update-bar'); b.hidden = false;
      $('#update-go').onclick = async () => {
        let ok = false; try { ok = await flushNow(); } catch { }
        if (!ok) { toast('העדכון ימתין: השמירה נכשלה.'); return; }
        askedUpdate = true; w.postMessage('skip-waiting');
      };
    };
    if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w && w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w); });
    });
    install.checkUpdate = () => reg.update();
  }).catch(() => { });
  // reload only when a NEW version takes over (after "עדכון"). On the very first visit the first service worker also
  // takes over - reloading then would wipe a passcode that is being typed.
  let reloading = false; const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if ((hadController || askedUpdate) && !reloading) { reloading = true; location.reload(); } });
}

/* ---------------- boot ---------------- */
(async () => {
  try {
    if (!window.crypto || !crypto.subtle || !window.indexedDB) throw new Error('unsupported');
    if (await vault.exists()) {
      if (await vault.openRemembered()) { await loadState(); markSet(); startApp(false); return; }
      lockScreen('unlock');
    } else lockScreen('setup');
  } catch (e) {
    console.error('boot', e);
    $('#lock').hidden = false;
    const unsupported = e && e.message === 'unsupported';
    $('#lock').innerHTML = `<div class="lock-card"><h1>Stashwise</h1><p>${unsupported
      ? 'הדפדפן הזה לא תומך בהצפנה ובשמירה מקומית (אולי זו גלישה פרטית). צריך לפתוח בדפדפן רגיל - Chrome או Safari.'
      : 'הנתונים לא נפתחו הפעם. הם עדיין שמורים במכשיר.'}</p>${unsupported ? '' : `<button class="btn primary wide" type="button" id="boot-retry">${ic('refresh')}לנסות שוב</button>`}</div>`;
    const r = $('#boot-retry'); if (r) r.onclick = () => location.reload();
  }
})();
