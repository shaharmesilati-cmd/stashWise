// The account button (top left) and its sheet: switch, add, rename, delete, share.
import * as vault from '../vault.js';
import { switchAccount, snapshotOf, bus, changed, flushNow, applyShared } from '../store.js';
import { $, esc, ic, toast, openSheet } from '../util.js';
import { syncReady, newRoom, inviteOf, parseInvite, syncOnce, server } from '../sync.js';
import { mergeData } from '../merge.js';

const ACC_ICONS = vault.ACC_ICONS;
let list = [{ id: 'main', name: 'אישי', icon: 'wallet' }];

export async function refresh() {
  try { list = await vault.accounts(); } catch { }
  const cur = list.find(a => a.id === vault.currentAccount()) || list[0];
  const b = $('#acc-btn'); if (!b) return;
  b.innerHTML = `${ic(cur.icon)}<span class="acc-name">${esc(cur.name)}</span>${cur.sync ? `<span class="acc-dot" aria-hidden="true"></span>` : ''}${ic('caret-down')}`;
  b.setAttribute('aria-label', `חשבון: ${cur.name}${cur.sync ? ', משותף' : ''}. החלפת חשבון`);
  b.classList.toggle('shared', !!cur.sync);
}

async function go(id) {
  try { await switchAccount(id); await refresh(); location.hash = 'home'; changed('account'); syncSoon(0); }
  catch (e) { console.error('switch', e); toast(e && e.code === 'save' ? 'לא עבר: השמירה נכשלה.' : 'החשבון לא נפתח. אפשר לנסות שוב.'); }
}

function iconPicker(cur) {
  return `<div class="acc-icons" role="radiogroup" aria-label="סמל">${ACC_ICONS.map(i => `<button type="button" class="acc-ic${i === cur ? ' on' : ''}" data-ic="${i}" role="radio" aria-checked="${i === cur}" aria-label="סמל ${ACC_ICONS.indexOf(i) + 1}">${ic(i)}</button>`).join('')}</div>`;
}
function wireIcons(sh) {
  let pickd = sh.querySelector('.acc-ic.on')?.dataset.ic;
  sh.querySelectorAll('.acc-ic').forEach(b => b.onclick = () => {
    sh.querySelectorAll('.acc-ic').forEach(x => { x.classList.remove('on'); x.setAttribute('aria-checked', 'false'); });
    b.classList.add('on'); b.setAttribute('aria-checked', 'true'); pickd = b.dataset.ic;
  });
  return () => pickd;
}

export function openAccounts() {
  const cur = vault.currentAccount();
  openSheet('חשבונות', `<div class="acc-list">${list.map(a => `<div class="acc-row${a.id === cur ? ' on' : ''}">
      <button type="button" class="acc-pick" data-id="${esc(a.id)}" aria-label="${esc(a.name)}${a.sync ? ', משותף' : ''}"${a.id === cur ? ' aria-current="true"' : ''}><span class="acc-badge">${ic(a.icon)}</span>
        <span class="acc-mid"><b>${esc(a.name)}</b>${a.sync ? `<small>${ic('share')}משותף</small>` : ''}</span>${a.id === cur ? ic('check') : ''}</button>
      <button type="button" class="icon-btn" data-edit="${esc(a.id)}" aria-label="עריכת ${esc(a.name)}">${ic('pencil')}</button></div>`).join('')}</div>
    <button class="btn wide" id="acc-new" type="button">${ic('plus')}חשבון חדש</button>
    ${syncReady() ? `<button class="link-btn" id="acc-join" type="button">${ic('share')}הצטרפות לחשבון משותף</button>` : ''}`, (sh, close) => {
    sh.querySelectorAll('.acc-pick').forEach(b => b.onclick = () => { close(); if (b.dataset.id !== cur) go(b.dataset.id); });
    sh.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => editAccount(list.find(a => a.id === b.dataset.edit)));
    $('#acc-new', sh).onclick = newAccount;
    const j = $('#acc-join', sh); if (j) j.onclick = joinAccount;
  });
}

function newAccount() {
  openSheet('חשבון חדש', `<div class="field"><label for="na-n">שם</label><input id="na-n" type="text" maxlength="24" placeholder="דירה, זוגי, עסק…"></div>
    ${iconPicker('house-line')}
    <button class="btn primary wide" id="na-go" type="button">${ic('check')}יצירה</button>`, (sh, close) => {
    const icon = wireIcons(sh);
    $('#na-go', sh).onclick = async () => {
      const n = $('#na-n', sh).value.trim();
      if (!n) { $('#na-n', sh).focus(); return toast('צריך שם'); }
      try { const id = await vault.createAccount(n, icon()); close(); await go(id); toast(`נפתח חשבון "${n}"`); }
      catch (e) { toast(e && e.code === 'many' ? 'אפשר עד 12 חשבונות נוספים' : 'לא נוצר. אפשר לנסות שוב.'); }
    };
  });
}

function editAccount(a) {
  if (!a) return;
  const main = a.id === 'main';
  openSheet(main ? 'החשבון הראשי' : 'עריכת חשבון', `<div class="field"><label for="ea-n">שם</label><input id="ea-n" type="text" maxlength="24" value="${esc(a.name)}"></div>
    ${iconPicker(a.icon)}
    <button class="btn primary wide" id="ea-go" type="button">${ic('check')}שמירה</button>
    ${!main && syncReady() ? `<div class="acc-share">${a.sync
      ? `<p class="hint">${ic('share')} החשבון משותף.</p><button class="btn wide" id="ea-inv" type="button">${ic('share')}שליחת קוד ההזמנה שוב</button><button class="btn danger wide" id="ea-stop" type="button">הפסקת השיתוף</button>`
      : `<button class="btn wide" id="ea-share" type="button">${ic('share')}שיתוף עם טלפון נוסף</button>`}</div>` : ''}
    ${main ? '' : `<button class="btn danger wide" id="ea-del" type="button">${ic('trash')}מחיקת החשבון</button>`}`, (sh, close) => {
    const icon = wireIcons(sh);
    $('#ea-go', sh).onclick = async () => {
      try { await vault.renameAccount(a.id, $('#ea-n', sh).value, icon()); await refresh(); close(); toast('נשמר'); } catch { toast('לא נשמר'); }
    };
    const del = $('#ea-del', sh);
    if (del) del.onclick = () => openSheet(`מחיקת "${a.name}"`, `<p>כל התנועות וההגדרות של החשבון הזה יימחקו מהטלפון. שאר החשבונות לא נפגעים. אי אפשר לבטל.</p>
      ${a.sync ? '<p class="hint">בטלפון השני החשבון המשותף נשאר.</p>' : ''}
      <div class="field"><label for="da-w">לאישור, כותבים: מחק</label><input id="da-w" type="text"></div>
      <button class="btn danger wide" id="da-go" type="button">${ic('trash')}מחיקה סופית</button>`, (sh2, close2) => {
      $('#da-go', sh2).onclick = async () => {
        if ($('#da-w', sh2).value.trim() !== 'מחק') return toast('צריך לכתוב "מחק"');
        try {
          if (vault.currentAccount() === a.id) await switchAccount('main');
          await vault.deleteAccount(a.id); await refresh(); close2(); changed('account'); toast('החשבון נמחק');
        } catch { toast('לא נמחק. אפשר לנסות שוב.'); }
      };
    });
    const sh1 = $('#ea-share', sh); if (sh1) sh1.onclick = () => startShare(a);
    const inv = $('#ea-inv', sh); if (inv) inv.onclick = async () => sendInvite(a, await vault.syncInfo(a.id));
    const stop = $('#ea-stop', sh); if (stop) stop.onclick = () => stopShare(a);
  });
}

/* ---------------- sharing ---------------- */
async function startShare(a) {
  const r = newRoom();
  try {
    await vault.setSync(a.id, { ...r, at: 0, created: Date.now() });
    const res = await runSync(a.id);
    if (!res) throw { code: 'net' };
    await refresh(); sendInvite(a, r);
  } catch (e) {
    await vault.setSync(a.id, null).catch(() => { });
    toast(e && e.code === 'net' ? 'אין חיבור לאינטרנט. אפשר לנסות שוב.' : 'השיתוף לא הופעל. אפשר לנסות שוב.');
  }
}

function sendInvite(a, r) {
  if (!r) return;
  const code = inviteOf(r);
  const msg = `הזמנה לחשבון "${a.name}" ב-Stashwise.\nב-Stashwise: לוחצים על שם החשבון למעלה ← הצטרפות לחשבון משותף ← מדביקים את ההודעה.\n${code}`;
  openSheet('קוד ההזמנה', `<p>שולחים את הקוד <b>רק</b> לטלפון השני. מי שמחזיק בו רואה את החשבון ויכול לשנות אותו.</p>
    <textarea class="acc-code" readonly rows="3" aria-label="קוד ההזמנה">${esc(code)}</textarea>
    <button class="btn primary wide" id="iv-share" type="button">${ic('share')}שליחה</button>
    <button class="btn wide" id="iv-copy" type="button">${ic('copy')}העתקה</button>`, (sh) => {
    $('#iv-share', sh).onclick = async () => {
      try { if (navigator.share) { await navigator.share({ text: msg }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
      copy(msg);
    };
    $('#iv-copy', sh).onclick = () => copy(msg);
  });
}
async function copy(t) { try { await navigator.clipboard.writeText(t); toast('הועתק'); } catch { toast('לא הועתק. אפשר לסמן את הקוד ולהעתיק.'); } }

function joinAccount() {
  openSheet('הצטרפות לחשבון משותף', `<div class="field"><label for="jn-c">ההודעה עם הקוד</label><textarea id="jn-c" rows="4" placeholder="מדביקים כאן"></textarea></div>
    <button class="btn primary wide" id="jn-go" type="button">${ic('check')}הצטרפות</button>`, (sh, close) => {
    $('#jn-go', sh).onclick = async () => {
      const r = parseInvite($('#jn-c', sh).value);
      if (!r) return toast('לא נמצא קוד בהודעה');
      const b = $('#jn-go', sh); b.disabled = true; b.innerHTML = '<span class="spin"></span>מתחבר…';
      let id = null;
      try {
        const all = await vault.accountsForBackup();
        const dupe = all.find(x => x.sync && x.sync.room === r.room);
        if (dupe) { close(); return go(dupe.id); }
        id = await vault.createAccount('משותף', 'heart');
        await vault.setSync(id, { ...r, at: 0, joined: Date.now() });
        const res = await runSync(id, { joining: true });
        if (!res || res.gone) throw { code: 'gone' };
        if (res.meta) await vault.renameAccount(id, res.meta.name, res.meta.icon).catch(() => { });
        close(); await go(id); toast('מחובר. רואים עכשיו את אותו החשבון.');
      } catch (e) {
        if (id) await vault.deleteAccount(id).catch(() => { });
        await refresh();
        b.disabled = false; b.innerHTML = `${ic('check')}הצטרפות`;
        toast(e && e.code === 'net' ? 'אין חיבור לאינטרנט.' : e && e.code === 'update' ? 'בטלפון השני יש גרסה חדשה יותר. קודם מעדכנים ("עוד" ← בדיקת עדכונים).'
          : e && (e.code === 'gone' || e.name === 'OperationError') ? 'הקוד לא תקין או לא פעיל. אפשר לבקש קוד חדש.' : 'לא הצלחתי להצטרף. אפשר לנסות שוב.');
      }
    };
  });
}

function stopShare(a) {
  openSheet('הפסקת השיתוף', `<p>החשבון יימחק מהשרת. בשני הטלפונים הנתונים נשארים, וכל טלפון ממשיך לבד.</p>
    <button class="btn danger wide" id="ss-go" type="button">הפסקת השיתוף</button>`, (sh, close) => {
    $('#ss-go', sh).onclick = async () => {
      const r = await vault.syncInfo(a.id);
      await runSync(a.id); // first take the other phone's last changes
      try { if (r) await server.remove(r.room, r.secret); }
      catch { return toast('אין חיבור. צריך אינטרנט כדי להפסיק את השיתוף.'); }
      await vault.setSync(a.id, null); await refresh(); close(); toast('השיתוף הופסק');
    };
  });
}

/* ---------------- when to sync ---------------- */
let running = false, again = false, soon = null;
/** Syncs one shared account. Returns the result, or null when offline / it failed (the next try will do it). joining: errors are thrown. */
export async function runSync(id, opts = {}) {
  const r = await vault.syncInfo(id);
  if (!r || !syncReady()) return null;
  const isCur = () => vault.currentAccount() === id;
  let meta = list.find(a => a.id === id);
  if (!meta) { try { meta = (await vault.accounts()).find(a => a.id === id); } catch { } }
  meta = meta || {};
  try {
    if (isCur() && !(await flushNow())) return null;  // never sync over data that is not stored yet
    const res = await syncOnce(r, {
      joining: !!opts.joining, hadRemote: !!r.at,
      meta: { name: meta.name, icon: meta.icon },
      local: async () => (isCur() ? snapshotOf() : await vault.loadAccount(id)) || null,
      base: async () => { const b = await vault.loadBase(id).catch(() => null); return b && b.data ? b : null; },
      // what came from the other phone, joined again with anything typed here while the sync ran
      save: async (merged, atStart) => {
        if (isCur()) {
          applyShared(mergeData(atStart, snapshotOf(), merged));
          if (!(await flushNow())) throw { code: 'save' };
        } else await vault.saveAccount(id, mergeData(atStart, (await vault.loadAccount(id)) || null, merged));
      },
      saveBase: b => vault.saveBase(id, b),
    });
    if (res.gone && !opts.joining) {
      await vault.setSync(id, null); await refresh();
      toast(`השיתוף של "${meta.name || 'החשבון'}" הופסק בטלפון השני. הנתונים נשארו כאן.`);
      return res;
    }
    if (!res.gone) { await vault.touchSync(id, r.room); syncError(id, null); }
    return res;
  } catch (e) {
    if (opts.joining) throw e;
    const code = e && e.code;
    if (code !== 'net') { console.error('sync', e); syncError(id, code === 'update' ? 'update' : code === 'old' || code === 'denied' ? 'denied' : code === 'net' ? null : 'other'); }
    return null;
  }
}
/* a sync that keeps failing is never hidden: one message per account and kind, until it works again */
const told = new Map();
function syncError(id, kind) {
  if (!kind) { told.delete(id); return; }
  if (told.get(id) === kind) return;
  told.set(id, kind);
  const name = (list.find(a => a.id === id) || {}).name || 'החשבון';
  toast(kind === 'update' ? `"${name}" לא מסתנכרן: בטלפון השני יש גרסה חדשה יותר. צריך לעדכן ("עוד" ← בדיקת עדכונים).`
    : kind === 'denied' ? `"${name}" לא מסתנכרן: השרת סירב. אפשר להפסיק את השיתוף ולשתף מחדש.`
    : `"${name}" לא הסתנכרן הפעם. ננסה שוב.`);
}
/** Syncs the account on screen if it is shared (a little after the last change, so typing is not interrupted). */
export function syncSoon(ms = 3000) {
  if (!syncReady()) return;
  clearTimeout(soon);
  soon = setTimeout(async () => {
    if (!vault.isUnlocked()) return;
    if (running) { again = true; return; }
    running = true;
    try { const id = vault.currentAccount(); if (id !== 'main' && (await vault.syncInfo(id))) await runSync(id); }
    finally { running = false; if (again) { again = false; syncSoon(1000); } }
  }, ms);
}
let wired = false;
export function wireSync() {
  if (wired || !syncReady()) return; wired = true;
  bus.addEventListener('saved', () => syncSoon());
  document.addEventListener('visibilitychange', () => { if (!document.hidden) syncSoon(300); });
  setInterval(() => { if (!document.hidden) syncSoon(0); }, 45000);
  syncSoon(500);
}
