import * as vault from '../vault.js';
import { state, persist, restoreAll, fullBackupData, flushNow, changed, removeTxs, undoRemove } from '../store.js';
import { uploadsOf, uploadLabel } from '../uploads.js';
import { $, esc, ic, toast, openSheet, download, armConfirm, monthName } from '../util.js';
import { budgetKeyOf, normMerchant, txKey, isoOf } from '../calc.js';
import { catById } from '../store.js';
import { findSavedDuplicates } from '../dedupe.js';
import { money, shortDate } from '../util.js';
import { install, lockNow, session, startAutoLock, stopAutoLock, restoreError, wipeAndReload } from '../app.js';

const VERSION = '3.16.0';
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

export function update(el, detail) { if (detail === 'install' || !el.contains(document.activeElement)) render(el); }

const monthsWithData = () => [...new Set(state.tx.map(t => txKey(t, state.settings)))].sort().reverse();

/** "What Stashwise learned": every shop -> category it remembers, with fix and delete. */
function ruleRows() {
  const S = state.settings, names = {};
  for (const t of state.tx) { const k = normMerchant(t.merchant); if (!names[k] || t.added > names[k].added) names[k] = t; }
  return Object.entries(S.rules).map(([k, cat]) => ({ k, cat, name: names[k] ? names[k].merchant : k, count: state.tx.filter(t => normMerchant(t.merchant) === k).length }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'he'));
}
function rulesCard() {
  const rows = ruleRows(), cats = state.settings.categories.filter(c => c.id !== 'refund');
  return `<details class="card rules"><summary><h2>${ic('sparkle')} מה Stashwise למדה <span class="muted num">(${rows.length})</span></h2></summary>
    <p class="hint">שינוי כאן מעביר גם את הקניות הקיימות.</p>
    ${rows.length ? `<input type="search" id="rl-q" placeholder="חיפוש חנות" aria-label="חיפוש חנות">
    <div class="rl-list">${rows.map(r => `<div class="rl-row" data-k="${esc(r.k)}"><div class="rl-n"><b>${esc(r.name)}</b><small class="muted">${r.count ? `${r.count} קניות` : 'אין קניות שמורות'}</small></div>
      <select data-rl="${esc(r.k)}" aria-label="קטגוריה ל${esc(r.name)}">${cats.map(c => `<option value="${esc(c.id)}" ${c.id === catById(r.cat).id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
      <button class="icon-btn del" data-rl-del="${esc(r.k)}" type="button" aria-label="לשכוח את ${esc(r.name)}">${ic('trash')}</button></div>`).join('')}</div>`
    : '<p class="muted">עוד ריק. חנות שמסווגים מופיעה כאן.</p>'}</details>`;
}
function wireRules(el) {
  const S = state.settings;
  const q = $('#rl-q', el); if (q) q.oninput = () => { const v = normMerchant(q.value); el.querySelectorAll('.rl-row').forEach(r => { r.hidden = !!v && !r.dataset.k.includes(v) && !r.textContent.toLowerCase().includes(q.value.trim().toLowerCase()); }); };
  el.querySelectorAll('[data-rl]').forEach(s => s.onchange = () => {
    const k = s.dataset.rl, old = S.rules[k], to = s.value;
    S.rules[k] = to;
    let n = 0;
    for (const t of state.tx) if (t.kind === 'expense' && normMerchant(t.merchant) === k && t.category !== 'refund' && (t.category === old || !t.category || t.category === 'other')) { t.category = to; n++; }
    persist(); changed('tx');
    toast(`מעכשיו: ${catById(to).name}${n ? ` · ${n} קניות עודכנו` : ''}`);
  });
  el.querySelectorAll('[data-rl-del]').forEach(b => armConfirm(b, () => {
    delete S.rules[b.dataset.rlDel]; persist(); b.closest('.rl-row').remove();
    toast('נשכח');
  }, 'עוד לחיצה כדי לשכוח'));
}

export function render(el) {
  const S = state.settings;
  el.innerHTML = `
  <section class="card"><div class="card-h"><h2>${ic('device')} התקנה בטלפון</h2></div>
    ${standalone() ? `<p class="ok-line">${ic('check')} Stashwise מותקנת כאפליקציה במכשיר הזה.</p>`
      : install.prompt ? `<button class="btn primary" id="inst" type="button">${ic('download')}התקנה</button>`
      : isIOS() ? `<p class="how-line">${ic('share')} שיתוף ← "הוסף למסך הבית" ← "הוסף"</p>`
      : `<p class="how-line">תפריט ⋮ ← "התקנת אפליקציה"</p>`}</section>

  <section class="card"><div class="card-h"><h2>${ic('shield')} פרטיות ואבטחה</h2></div>
    <ul class="facts">
      <li>${ic('lock-key')}<span>הכול מוצפן ונשמר רק במכשיר הזה.</span></li>
      <li>${ic('x')}<span>אין חשבון, אין שרת, אין מעקב.</span></li>
      <li>${ic('bank')}<span>אף פעם לא מבקשים סיסמה של בנק או אשראי.</span></li>
    </ul>
    <div class="field"><label for="rem">כניסה לאפליקציה</label><select id="rem">
      <option value="1" ${session.remembered ? 'selected' : ''}>בלי קוד במכשיר הזה</option>
      <option value="0" ${session.remembered ? '' : 'selected'}>לבקש קוד בכל פתיחה</option></select></div>
    <p class="hint" id="persist-line">${ic('check')} הנתונים נשארים במכשיר עד שמוחקים אותם.</p>
    <div class="row2">
      <div class="field" ${session.remembered ? 'hidden' : ''}><label for="al">נעילה אוטומטית אחרי</label><select id="al">${[1, 5, 15, 30].map(m => `<option value="${m}" ${S.autoLockMin === m ? 'selected' : ''}>${m === 1 ? 'דקה' : m + ' דקות'} ללא שימוש</option>`).join('')}</select></div>
    </div>
    <div class="btn-row"><button class="btn" id="chg" type="button">${ic('lock-key')}החלפת קוד</button><button class="btn" id="lock-btn" type="button">${ic('lock')}${session.remembered ? 'נעילה (לבקש קוד מעכשיו)' : 'נעילה עכשיו'}</button></div></section>

  ${rulesCard()}

  <section class="card"><div class="card-h"><h2>${ic('download')} גיבוי והעברה למכשיר אחר</h2></div>
    <p class="hint">קובץ מוצפן. משחזרים אותו בטלפון החדש.</p>
    <div class="btn-row"><button class="btn primary" id="bk" type="button">${ic('download')}יצירת גיבוי</button>
      <label class="btn" role="button" tabindex="0" for="rs">${ic('upload')}שחזור מגיבוי</label><input id="rs" type="file" accept=".stash,.kis,.shefa,application/json" hidden></div>
    <p class="muted small">${state.tx.length} תנועות שמורות כרגע · ${state.settings.lastBackup ? `גיבוי אחרון: ${new Date(state.settings.lastBackup).toLocaleDateString('he-IL')}` : 'עוד לא נוצר גיבוי'}</p></section>

  <section class="card"><div class="card-h"><h2>${ic('info')} על Stashwise</h2><span class="muted num">גרסה ${VERSION}</span></div>
    <p class="hint">עדכון נכנס רק באישור שלך.</p>
    <div class="btn-row"><button class="btn" id="upd" type="button">${ic('refresh')}בדיקת עדכונים</button></div></section>

  <section class="card"><div class="card-h"><h2>${ic('upload')} העלאות אחרונות</h2></div>
    <p class="hint">העליתם משהו בטעות? מוחקים העלאה שלמה בבת אחת.</p>
    <button class="btn" id="ups" type="button">${ic('images')}הצגת ההעלאות</button></section>

  <section class="card"><div class="card-h"><h2>${ic('copy')} ניקוי כפילויות</h2></div>
    <p class="hint">קניות שנשמרו פעמיים. קודם רואים רשימה.</p>
    <button class="btn" id="dups" type="button">${ic('search')}חיפוש כפילויות</button></section>

  <section class="card"><div class="card-h"><h2>${ic('calendar')} ניקוי חודש</h2></div>
    <p class="hint">מוחק את התנועות של חודש אחד. ההגדרות נשארות.</p>
    ${monthsWithData().length ? `<div class="field"><label for="wm-k">איזה חודש</label><select id="wm-k">${monthsWithData().map(k => `<option value="${k}">${monthName(k)} (${state.tx.filter(t => txKey(t, state.settings) === k).length} תנועות)</option>`).join('')}</select></div>
    <button class="btn danger" id="wipe-month" type="button">${ic('trash')}מחיקת התנועות של החודש</button>` : '<p class="muted small">אין עדיין תנועות.</p>'}</section>

  <section class="card danger-zone"><div class="card-h"><h2>${ic('warning')} מחיקת כל הנתונים</h2></div>
    <p class="hint">כל החשבונות, התנועות, ההגדרות והקוד. אי אפשר לבטל, כדאי לגבות קודם.</p>
    <button class="btn danger" id="wipe" type="button">${ic('trash')}מחיקת הכל</button></section>`;

  const inst = $('#inst', el);
  if (inst) inst.onclick = async () => { install.prompt.prompt(); await install.prompt.userChoice.catch(() => { }); install.prompt = null; render(el); };
  $('#rem', el).onchange = async e => {
    const on = e.target.value === '1';
    try { await vault.setRemember(on); session.remembered = on; $('#lock-now').hidden = on; on ? stopAutoLock() : startAutoLock();
      toast(on ? 'מעכשיו האפליקציה נפתחת בלי קוד במכשיר הזה' : 'מעכשיו יתבקש קוד בכל פתיחה'); render(el);
    } catch { toast('לא הצלחתי לשמור את ההגדרה'); }
  };
  if (navigator.storage && navigator.storage.persisted) navigator.storage.persisted().then(ok => {
    const l = $('#persist-line', el); if (!l) return;
    if (!ok) navigator.storage.persist && navigator.storage.persist().then(g => { if (!g && l.isConnected) l.innerHTML = `${ic('info')} התקנה למסך הבית וגיבוי שומרים על הנתונים.`; }).catch(() => { });
  }).catch(() => { });
  $('#al', el).onchange = e => { S.autoLockMin = +e.target.value; persist(); toast('נשמר'); };
  wireRules(el);
  $('#ups', el).onclick = () => openUploads(el);
  $('#dups', el).onclick = () => {
    const found = findSavedDuplicates(state.tx);
    if (!found.length) { toast('לא נמצאו כפילויות'); return; }
    openSheet(`נמצאו ${found.length} כפילויות`, `<p class="hint">מסומן = יימחק העותק הכפול. הקנייה המקורית נשארת.</p>
      <div class="dup-list">${found.map((d, i) => `<label class="dup-row"><input type="checkbox" data-i="${i}" checked>
        <span class="dup-mid"><b>${esc(d.drop.merchant)}</b><small>${shortDate(d.drop.date)}${d.drop.card ? ' · ' + esc(d.drop.card) : ''}${d.keep.merchant !== d.drop.merchant ? ` · כמו "${esc(d.keep.merchant)}"` : ''}</small></span>
        <b class="num">${money(d.drop.amount, 'auto')}</b></label>`).join('')}</div>
      <button class="btn danger" id="dup-go" type="button">${ic('trash')}מחיקת הכפילויות המסומנות</button>`, (sh, close) => {
      $('#dup-go', sh).onclick = () => {
        const ids = new Set([...sh.querySelectorAll('input[data-i]:checked')].map(c => found[+c.dataset.i].drop.id));
        if (!ids.size) { close(); return; }
        const removed = state.tx.filter(t => ids.has(t.id));
        state.tx = state.tx.filter(t => !ids.has(t.id)); persist(); changed('tx'); close();
        toast(`נמחקו ${removed.length} כפילויות`, { label: 'ביטול', fn: () => { state.tx.push(...removed); persist(); changed('tx'); } });
      };
    });
  };
  $('#lock-btn', el).onclick = async () => {
    // "stay signed in" must really be off before the reload, or the app would open again without the code
    if (session.remembered) { try { await vault.setRemember(false); } catch { toast('לא ננעל. אפשר לנסות שוב.'); return; } }
    lockNow();
  };
  $('#upd', el).onclick = async () => { if (install.checkUpdate) { await install.checkUpdate().catch(() => { }); toast('אם יש גרסה חדשה, תופיע הודעה למעלה'); } else toast('בדיקת עדכונים עובדת רק באתר עצמו'); };
  $('#chg', el).onclick = changeCode;
  $('#bk', el).onclick = backup;
  $('#rs', el).onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) restore(f); };
  $('#wipe', el).onclick = wipe;
  if ($('#wipe-month', el)) armConfirm($('#wipe-month', el), () => {
    const sd = state.settings.startDay, k = $('#wm-k', el).value;
    const removed = state.tx.filter(t => txKey(t, state.settings) === k);
    state.tx = state.tx.filter(t => txKey(t, state.settings) !== k); persist(true); changed(); render(el);
    toast(`נמחקו ${removed.length} תנועות של ${monthName(k)}`, { label: 'ביטול', fn: () => { state.tx = state.tx.concat(removed); persist(true); changed(); render(el); toast('התנועות הוחזרו'); } });
  }, 'עוד לחיצה למחיקה');
}

/** The last uploads of this account. Tick one or more and delete them, with "ביטול". */
function openUploads(el) {
  const list = uploadsOf(state.tx).slice(0, 15);
  if (!list.length) { toast('עוד לא היו העלאות בחשבון הזה'); return; }
  const when = at => { const d = new Date(at); return `${d.toLocaleDateString('he-IL', { day: 'numeric', month: 'numeric' })} · ${d.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })}`; };
  const total = u => u.rows.filter(t => t.kind === 'expense' && t.category !== 'refund' && !t.ignored).reduce((a, t) => a + t.amount, 0);
  const cardsOf = u => [...new Set(u.rows.map(t => t.card).filter(Boolean))].slice(0, 3);
  openSheet('העלאות אחרונות', `<p class="hint">מסמנים ומוחקים. כל התנועות של ההעלאה יימחקו.</p>
    <div class="dup-list">${list.map((u, i) => `<label class="dup-row"><input type="checkbox" data-i="${i}">
      <span class="dup-mid"><b>${uploadLabel(u.source)} · ${u.rows.length} תנועות</b><small>${when(u.at)}${cardsOf(u).map(c => ` · ${ic('card')} ${esc(c)}`).join('')}</small></span>
      <b class="num">${money(total(u), 'auto')}</b></label>`).join('')}</div>
    <button class="btn danger wide" id="up-go" type="button" disabled>${ic('trash')}מחיקת ההעלאות המסומנות</button>`, (sh, close) => {
    const go = $('#up-go', sh);
    const picked = () => [...sh.querySelectorAll('input[data-i]:checked')].map(c => list[+c.dataset.i]);
    sh.addEventListener('change', () => {
      const p = picked(), n = p.reduce((a, u) => a + u.rows.length, 0);
      go.disabled = !p.length;
      if (!go.classList.contains('armed')) go.innerHTML = `${ic('trash')}${n ? `מחיקת ${n} תנועות` : 'מחיקת ההעלאות המסומנות'}`;
    });
    armConfirm(go, () => {
      const removed = removeTxs(picked().flatMap(u => u.rows.map(t => t.id)));
      close(); changed('tx'); render(el);
      if (removed.length) toast(`נמחקו ${removed.length} תנועות`, { label: 'ביטול', fn: () => { const n = undoRemove(); changed('tx'); if (el.isConnected) render(el); toast(n ? `${n} תנועות הוחזרו` : 'אי אפשר להחזיר אחרי מעבר חשבון'); } });
    }, 'עוד לחיצה למחיקה');
  });
}

function passFields(prefix, labels) {
  return labels.map(([id, l, ac]) => `<div class="field"><label for="${prefix}-${id}">${l}</label><input id="${prefix}-${id}" type="password" autocomplete="${ac}"></div>`).join('');
}

function changeCode() {
  openSheet('החלפת קוד', passFields('cc', [['old', 'הקוד הנוכחי', 'current-password'], ['n1', 'קוד חדש (6 תווים לפחות)', 'new-password'], ['n2', 'הקוד החדש שוב', 'new-password']])
    + `<button class="btn primary wide" id="cc-go" type="button">${ic('check')}החלפה</button>`, (sh, close) => {
    $('#cc-go', sh).onclick = async () => {
      const o = $('#cc-old', sh).value, a = $('#cc-n1', sh).value, b = $('#cc-n2', sh).value;
      if (a.length < 6) return toast('לפחות 6 תווים');
      if (a !== b) return toast('הקודים החדשים לא זהים');
      try { await vault.changePass(o, a); close(); toast('הקוד הוחלף'); } catch (e) { toast(e && e.code === 'wait' ? `יותר מדי ניסיונות. אפשר לנסות שוב בעוד ${e.seconds} שניות` : 'הקוד הנוכחי שגוי'); }
    };
  });
}

function backup() {
  openSheet('יצירת גיבוי מוצפן', `<p class="hint">בלי הסיסמה אי אפשר לפתוח את הקובץ.</p>`
    + passFields('bk', [['p1', 'סיסמה לגיבוי (8 תווים לפחות)', 'new-password'], ['p2', 'הסיסמה שוב', 'new-password']])
    + `<p class="hint">${ic('info')} בחלון השיתוף: "שמירה בקבצים", Drive או iCloud.</p><button class="btn primary wide" id="bk-go" type="button">${ic('download')}שמירת הגיבוי</button>`, (sh, close) => {
    $('#bk-go', sh).onclick = async () => {
      const a = $('#bk-p1', sh).value, b = $('#bk-p2', sh).value;
      if (a.length < 8) return toast('הסיסמה קצרה מדי');
      if (a !== b) return toast('הסיסמאות לא זהות');
      const btn = $('#bk-go', sh); btn.disabled = true; btn.innerHTML = `<span class="spin"></span>מצפין…`;
      const reset = () => { btn.disabled = false; btn.innerHTML = `${ic('download')}שמירת הגיבוי`; };
      let text;
      try { text = await vault.exportBackup({ ...(await fullBackupData()), at: new Date().toISOString() }, a); }
      catch (e) { console.error('backup', e); reset(); toast('הגיבוי לא נוצר. אפשר לנסות שוב.'); return; }
      const name = `stashwise-backup-${isoOf(new Date())}.stash`;
      const file = new File([text], name, { type: 'application/octet-stream' });
      let shared = false;
      try { if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: 'גיבוי Stashwise' }); shared = true; } } catch (e) { if (e && e.name === 'AbortError') { reset(); return; } }
      if (!shared) download(name, text);
      state.settings.lastBackup = Date.now(); persist(true); changed('backup');
      close(); toast(shared ? 'הגיבוי נשמר' : 'הקובץ ירד. כדאי לשמור אותו ב-Drive או ב-iCloud.');
    };
  });
}

function restore(file) {
  openSheet('שחזור מגיבוי', `<p class="hint">השחזור מחליף את החשבון הראשי, ואת החשבונות שיש בקובץ <b>${esc(file.name)}</b>.</p>`
    + passFields('rs', [['p', 'סיסמת הגיבוי', 'current-password']])
    + `<button class="btn primary wide" id="rs-go" type="button">${ic('upload')}שחזור</button>`, (sh, close) => {
    $('#rs-go', sh).onclick = async () => {
      const btn = $('#rs-go', sh); btn.disabled = true; btn.innerHTML = `<span class="spin"></span>פותח…`;
      try {
        if (file.size > 30 * 1024 * 1024) throw { code: 'format' };
        const d = await vault.importBackup(await file.text(), $('#rs-p', sh).value);
        const n = await restoreAll(d); close(); changed(); toast(`שוחזרו ${state.tx.length} תנועות${n ? ` ועוד ${n} חשבונות` : ''}`);
      } catch (e) {
        btn.disabled = false; btn.innerHTML = `${ic('upload')}שחזור`;
        toast(restoreError(e));
      }
    };
  });
}

function wipe() {
  openSheet('מחיקת כל הנתונים', `<p>כל החשבונות, התנועות, ההגדרות והקוד יימחקו מהמכשיר הזה. אי אפשר לבטל.</p>
    <div class="field"><label for="wp">לאישור, כותבים: מחק</label><input id="wp" type="text"></div>
    <button class="btn danger wide" id="wp-go" type="button">${ic('trash')}מחיקה סופית</button>`, (sh) => {
    $('#wp-go', sh).onclick = async () => {
      if ($('#wp', sh).value.trim() !== 'מחק') return toast('צריך לכתוב "מחק"');
      await wipeAndReload();
    };
  });
}
