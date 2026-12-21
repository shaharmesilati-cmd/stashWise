import { state, upsertTx, removeTxs, persist, changed, dropTypedSalary } from '../store.js';
import { normMerchant, budgetKeyOf, txKey, installmentDate, isSalary, periodOf, shiftKey } from '../calc.js';
import { $, $$, esc, ic, money, num, uid, toast, shortDate, monthName } from '../util.js';
import { readWorkbook, extractRows, rowsToTx } from '../importers.js';
import { parseStatement, placeOf } from '../paste.js';
import { isIsracardStatement, parseIsracardStatement, branchCategory } from '../isracard.js';
import { readImage, stopOcr } from '../ocr.js';
import { markDuplicates, isPlaceholder, samePurchase } from '../dedupe.js';
import { parsePayslip, paidOn } from '../payslip.js';
import { isoOf } from '../calc.js';
import { cleanField, cardOf } from '../sanitize.js';
import { classify, historyOf, AUTO, looksLikeCardPayment, matchFixed } from '../categorize.js';
import { catOptions, kindOptions, openTxSheet, wireNewCat } from './parts.js';

let mode = null;          // null | 'paste' | 'review'
let review = null;        // { rows, source, removed, file? }
let fileCtx = null;
let pasted = '';
let busy = null;          // { ctl:{stop:boolean} } while reading screenshots
/** True while screenshots or files are being read (the app must not lock in the middle). */
export const isBusy = () => !!busy;
let host = null;
let review0card = null;   // card of the file being imported (from its title), if any

const IMG_TYPES = /^image\/(png|jpe?g|webp|gif|heic|heif|bmp)$/i;

/** The month this upload is for. Always the current month when the screen opens; changing it is only for past months. */
const nowKey = () => budgetKeyOf(isoOf(new Date()), state.settings.startDay || 1);
let addKey = null;
export const uploadKey = () => addKey || nowKey();
/** A row whose date could not be read gets the last day of the chosen month (or today, in the current month). */
function fallbackDate() {
  const k = uploadKey(); if (k === nowKey()) return isoOf(new Date());
  return isoOf(periodOf(k, state.settings.startDay || 1).end);
}
export function render(el) {
  host = el;
  if (!mode && !busy) { if (!el.dataset.keepMonth) addKey = null; delete el.dataset.keepMonth; } // back to "this month" each visit
  if (busy) return; // progress UI is drawn by readShots
  if (state.ui.addMode === 'payslip') { state.ui.addMode = null; mode = 'payslip'; }
  if (mode === 'review' && review) return renderReview(el);
  if (mode === 'paste') return renderPaste(el);
  if (mode === 'payslip') return renderPayslip(el);
  const k0 = uploadKey(), months = Array.from({ length: 13 }, (_, i) => shiftKey(nowKey(), -i));
  el.innerHTML = `
    <div class="add-month${k0 === nowKey() ? '' : ' past'}">${ic('calendar')}<label for="add-k" class="sr">מוסיפים לחודש</label>
      <select id="add-k">${months.map(k => `<option value="${k}" ${k === k0 ? 'selected' : ''}>${k === nowKey() ? 'החודש · ' : ''}${monthName(k)}</option>`).join('')}</select></div>
    <label class="option drop" id="shots-drop" role="button" tabindex="0" for="shots-in">
      <span class="opt-ic" style="--c:#14967C">${ic('images')}</span>
      <span class="opt-t"><b>צילומי מסך מהאשראי</b><small>אחד או כמה יחד</small></span>
      <span class="badge">הכי קל</span>
      <input id="shots-in" type="file" accept="image/*" multiple hidden>
    </label>
    <button class="option" id="opt-slip" type="button">
      <span class="opt-ic" style="--c:#F6B829">${ic('hand-coins')}</span>
      <span class="opt-t"><b>תלוש משכורת</b><small>צילום של התלוש</small></span>
      ${ic('caret-left', 'go')}</button>
    <label class="option" role="button" tabindex="0" for="file-in">
      <span class="opt-ic" style="--c:#5B8DEF">${ic('file-xls')}</span>
      <span class="opt-t"><b>קובץ מישראכרט או מהבנק</b><small>אקסל או PDF</small></span>
      ${ic('caret-left', 'go')}
      <input id="file-in" type="file" multiple accept=".xlsx,.xls,.csv,.html,.pdf,application/pdf,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel" hidden>
    </label>
    <button class="option" id="opt-paste" type="button">
      <span class="opt-ic" style="--c:#9C7FE3">${ic('copy')}</span>
      <span class="opt-t"><b>הדבקת טקסט</b><small>טקסט שהעתקת</small></span>
      ${ic('caret-left', 'go')}</button>
    <button class="option" id="opt-manual" type="button">
      <span class="opt-ic" style="--c:#F2865E">${ic('note')}</span>
      <span class="opt-t"><b>הוספה ידנית</b><small>מזומן או כל דבר אחר</small></span>
      ${ic('caret-left', 'go')}</button>
    <div id="add-status"></div>
    <p class="hint center">${ic('shield')} נקרא רק בטלפון, ולא נשמר</p>
    <details class="card help"><summary>${ic('file-xls')} איך מורידים את הקובץ מישראכרט או מהבנק?</summary>
      <p class="hint">ישראכרט:</p>
      <ol class="how"><li>נכנסים לאתר ישראכרט (בדפדפן, גם בטלפון) ומתחברים.</li>
      <li>נכנסים ל"פירוט עסקאות" ובוחרים את הכרטיס ואת החודש.</li>
      <li>גוללים לסוף הרשימה, מתחת לשורת "סה"כ לחיוב החודש בכרטיס". יש שם שני כפתורים: <b>הורדה ל-Excel</b> ו<b>הורדת קובץ PDF</b>. אקסל הכי מדויק, אבל גם PDF עובד.</li>
      <li>חוזרים לכאן, לוחצים "קובץ מישראכרט או מהבנק" ובוחרים את הקובץ. באייפון הוא נמצא ב"קבצים" ← "הורדות". יש כמה כרטיסים? מורידים קובץ לכל אחד ובוחרים את כולם יחד.</li></ol>
      <p class="hint">בנק: באתר הבנק נכנסים ל"עובר ושב" או "תנועות בחשבון", בוחרים טווח תאריכים ולוחצים על ייצוא לאקסל או הורדת PDF. החיוב החודשי של האשראי מהבנק לא נספר פעמיים.</p>
      <p class="hint">${ic('shield')} הקובץ נקרא רק בטלפון. מספרי חשבון, ת"ז ומספרי כרטיס (מלבד 4 אחרונות) נמחקים, והקובץ עצמו לא נשמר.</p></details>
    <details class="card help"><summary>${ic('question')} טיפים לצילום טוב</summary>
      <ul class="how"><li>רשימה חדה, עם שמות וסכומים.</li>
      <li>אפשר כמה צילומים יחד. מה שמופיע פעמיים מסונן.</li>
      <li>באנדרואיד אפשר לשתף צילום מהגלריה ישר לכאן.</li>
      </ul></details>`;
  $('#add-k', el).onchange = e => { addKey = e.target.value === nowKey() ? null : e.target.value; el.dataset.keepMonth = '1'; render(el); };
  const si = $('#shots-in', el);
  si.onchange = () => { const files = [...si.files]; si.value = ''; if (files.length) readShots(files); };
  const drop = $('#shots-drop', el);
  drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); const f = [...e.dataTransfer.files].filter(x => IMG_TYPES.test(x.type)); if (f.length) readShots(f); };
  const fi = $('#file-in', el);
  fi.onchange = () => { const files = [...fi.files]; fi.value = ''; if (files.length === 1) readFile(el, files[0]); else if (files.length) readFiles(el, files); };
  $('#opt-paste', el).onclick = () => { mode = 'paste'; render(el); };
  $('#opt-slip', el).onclick = () => { mode = 'payslip'; render(el); };
  $('#opt-manual', el).onclick = () => openTxSheet(null, uploadKey() === nowKey() ? null : fallbackDate());
}

// Paste an image (desktop: Ctrl+V a screenshot) while on the add screen.
document.addEventListener('paste', e => {
  if (!host || host.hidden || busy || mode) return;
  const files = [...(e.clipboardData?.files || [])].filter(f => IMG_TYPES.test(f.type));
  if (files.length) { e.preventDefault(); readShots(files); }
});

/* ---------------- screenshots ---------------- */
export async function readShots(files) {
  const el = host || $('#view-add');
  files = files.filter(f => IMG_TYPES.test(f.type) || /\.(png|jpe?g|webp|heic)$/i.test(f.name || '')).slice(0, 20);
  if (!files.length) { toast('לא נמצאו תמונות'); return; }
  if (location.hash !== '#add') location.hash = 'add';
  const ctl = { stop: false };
  busy = { ctl };
  const total = files.length;
  el.innerHTML = `<section class="card reading" role="status">
      <div class="read-ic">${ic('scan')}</div>
      <h2 id="rd-title">קורא ${total === 1 ? 'את הצילום' : `${total} צילומים`}…</h2>
      <p class="muted" id="rd-sub">כמה שניות לצילום</p>
      <div class="progress"><i id="rd-bar" style="width:3%"></i></div>
      <button class="btn small ghost" id="rd-stop" type="button">${ic('x')}עצירה</button></section>`;
  $('#rd-stop', el).onclick = () => { ctl.stop = true; $('#rd-sub', el).textContent = 'עוצר…'; };
  const groups = []; let removed = 0, failed = 0;
  const setBar = (i, p) => { const b = $('#rd-bar', el); if (b) b.style.width = `${Math.max(3, ((i + (p || 0)) / total) * 100).toFixed(1)}%`; };
  try {
    for (let i = 0; i < files.length && !ctl.stop; i++) {
      const t = $('#rd-title', el); if (t && total > 1) t.textContent = `קורא צילום ${i + 1} מתוך ${total}…`;
      let text = '';
      try {
        text = await readImage(files[i], (msg, p) => { if (msg) { const s = $('#rd-sub', el); if (s) s.textContent = msg; } else setBar(i, p); });
      } catch (e) {
        if (i === 0 && !groups.length) throw e;
        failed++; continue;
      } finally {
        files[i] = null; // drop our reference to the image right away
      }
      const res = parseStatement(text, new Date(), fallbackDate());
      text = ''; // the raw text is not kept either
      removed += res.removed;
      groups.push(res.rows);
      setBar(i + 1, 0);
    }
  } catch (e) {
    busy = null; files.length = 0; await stopOcr();
    el.innerHTML = '';
    mode = null; render(el);
    $('#add-status', el).innerHTML = `<div class="notice bad">${ic('warning')}<span>${location.protocol === 'file:' || location.hostname === 'localhost'
      ? 'קריאת צילומים לא זמינה כאן. אפשר הדבקת טקסט או קובץ אקסל.'
      : 'קורא הצילומים לא נטען. בפעם הראשונה צריך אינטרנט.'}</span></div>`;
    return;
  }
  files.length = 0;
  await stopOcr(); // frees the engine and any image data it still held
  busy = null;
  const rows = groups.flat();
  if (!rows.length) {
    mode = null; render(el);
    $('#add-status', el).innerHTML = `<div class="notice bad">${ic('warning')}<span>לא נמצאו קניות. כדאי צילום חד של הרשימה, עם הסכומים.</span></div>`;
    return;
  }
  review0card = null; buildReview(groups, 'screenshot');
  review.removed = removed; review.failed = failed; review.shots = groups.length;
  mode = 'review'; render(el);
}

/* ---------------- salary slip ---------------- */
function renderPayslip(el, err) {
  el.innerHTML = `<section class="card">
      <div class="card-h"><h2>${ic('hand-coins')} תלוש משכורת</h2><button class="btn small ghost" id="back" type="button">${ic('caret-right')}חזרה</button></div>
      
      <label class="option drop slip" role="button" tabindex="0" for="slip-in">
        <span class="opt-ic" style="--c:#F6B829">${ic('scan')}</span>
        <span class="opt-t"><b>בחירת צילום של התלוש</b><small>קורא על המכשיר. ת"ז, מספר חשבון, כתובת ונתוני מס נמחקים ולא נשמרים.</small></span>
        <input id="slip-in" type="file" accept="image/*" hidden></label>
      ${err ? `<div class="notice bad">${ic('warning')}<span>${esc(err)}</span></div>` : ''}
      <button class="btn wide" id="slip-manual" type="button">${ic('pencil')}להקליד את המשכורת בעצמי</button>
      <p class="hint">${ic('info')} התלוש עצמו לא נשמר. נשמרים רק נטו, ברוטו, החודש ושם המעסיק.</p></section>`;
  $('#back', el).onclick = () => { mode = null; render(el); };
  $('#slip-manual', el).onclick = () => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); showSlipResult(el, { net: null, gross: null, monthKey: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, employer: '', removed: 0, manual: true }); };
  const inp = $('#slip-in', el);
  inp.onchange = () => { const f = inp.files[0]; inp.value = ''; if (f) readSlip(el, f); };
}

async function readSlip(el, file) {
  busy = { ctl: { stop: false } };
  el.innerHTML = `<section class="card reading" role="status"><div class="read-ic">${ic('scan')}</div><h2>קורא את התלוש…</h2>
    <p class="muted" id="rd-sub">&nbsp;</p><div class="progress"><i id="rd-bar" style="width:3%"></i></div></section>`;
  let res = null, failed = false;
  try {
    let text = await readImage(file, (msg, p) => { if (msg) { const s = $('#rd-sub', el); if (s) s.textContent = msg; } else { const b = $('#rd-bar', el); if (b) b.style.width = `${Math.max(3, (p || 0) * 100).toFixed(0)}%`; } });
    file = null;
    res = parsePayslip(text, new Date());
    text = '';
  } catch { failed = true; }
  await stopOcr();
  busy = null;
  if (failed) { mode = 'payslip'; return renderPayslip(el, location.hostname === 'localhost' ? 'קריאת צילומים לא זמינה כאן. אפשר להקליד את המשכורת.' : 'הצילום לא נקרא. כדאי צילום חד וישר.'); }
  showSlipResult(el, res);
}

function showSlipResult(el, r) {
  const S = state.settings;
  const months = Array.from({ length: 14 }, (_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 12 + i); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; }).reverse();
  if (!months.includes(r.monthKey)) months.unshift(r.monthKey);
  const MN = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
  const label = k => `${MN[+k.slice(5) - 1]} ${k.slice(0, 4)}`;
  el.innerHTML = `<section class="card slip-card">
      <div class="card-h"><h2>${ic('hand-coins')} נמצא בתלוש</h2><button class="btn small ghost" id="sl-cancel" type="button">${ic('x')}ביטול</button></div>
      ${r.net || r.manual ? '' : `<div class="notice">${ic('warning')}<span>הנטו לא נמצא. אפשר להקליד אותו.</span></div>`}
      <div class="slip-big"><span>נטו לתשלום</span><div class="field"><label for="sl-net" class="sr">נטו</label><input id="sl-net" type="number" inputmode="decimal" step="0.01" value="${r.net ?? ''}" placeholder="0"></div></div>
      <div class="row2">
        <div class="field"><label for="sl-gross">ברוטו</label><input id="sl-gross" type="number" inputmode="decimal" step="0.01" value="${r.gross ?? ''}"></div>
        <div class="field"><label for="sl-month">תלוש של חודש</label><select id="sl-month">${months.map(k => `<option value="${k}" ${k === r.monthKey ? 'selected' : ''}>${label(k)}</option>`).join('')}</select></div>
      </div>
      <div class="row2">
        <div class="field"><label for="sl-date">התקבל בחשבון בתאריך</label><input id="sl-date" type="date" value="${paidOn(r.monthKey)}"></div>
        <div class="field"><label for="sl-emp">מעסיק</label><input id="sl-emp" type="text" maxlength="40" value="${esc(r.employer || '')}" placeholder="לא חובה"></div>
      </div>
      <label class="check"><input type="checkbox" id="sl-upd" ${S.income ? '' : 'checked'}> <span>לעדכן גם את המשכורת הרגילה (כרגע ${S.income ? money(S.income) : 'לא הוגדרה'})</span></label>
      ${r.removed ? `<p class="hint">${ic('shield')} ${r.removed} פרטים אישיים מהתלוש נמחקו ולא נשמרו.</p>` : ''}
      
      <button class="btn primary wide" id="sl-save" type="button">${ic('check')}שמירת המשכורת</button></section>`;
  $('#sl-cancel', el).onclick = () => { mode = null; render(el); };
  // the slip of month M is paid on the 1st of M+1: the date follows the month until it is changed by hand
  let dateTouched = false;
  $('#sl-date', el).oninput = () => { dateTouched = true; };
  $('#sl-month', el).onchange = e => { if (!dateTouched) $('#sl-date', el).value = paidOn(e.target.value); };
  $('#sl-save', el).onclick = () => {
    const net = num($('#sl-net', el).value), gross = num($('#sl-gross', el).value), date = $('#sl-date', el).value;
    const monthKey = $('#sl-month', el).value, emp = cleanField($('#sl-emp', el).value, 40);
    if (!(net > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) { toast('חסרים נטו ותאריך'); return; }
    const dup = state.tx.find(t => t.kind === 'income' && t.source === 'payslip' && t.note && t.note.includes(`חודש ${monthKey}`));
    if (dup && !$('#sl-save', el).classList.contains('armed')) {
      $('#sl-save', el).classList.add('armed'); $('#sl-save', el).innerHTML = `${ic('warning')}כבר יש תלוש לחודש הזה. עוד לחיצה לשמירה`; return;
    }
    const slip = { id: uid(), date, merchant: emp ? `משכורת - ${emp}` : 'משכורת', amount: net, kind: 'income', category: 'other', source: 'payslip',
      note: `תלוש חודש ${monthKey}${gross ? ` · ברוטו ${Math.round(gross)}` : ''}`, added: Date.now(), confirmed: true };
    // the same salary already came from the bank file: that row becomes the slip, so it is not counted twice
    dropTypedSalary(txKey(slip, state.settings)); // a typed salary of that month is replaced by the slip
    const bankRow = state.tx.find(t => t.kind === 'income' && t.source !== 'payslip' && !t.ignored && samePurchase(t, slip, true));
    upsertTx([bankRow ? { ...bankRow, source: 'payslip', merchant: slip.merchant, note: slip.note, confirmed: true } : slip]);
    if ($('#sl-upd', el).checked) { state.settings.income = Math.round(net); persist(); }
    state.ui.curKey = txKey(bankRow || slip, state.settings);
    mode = null; toast('המשכורת נשמרה'); location.hash = 'home'; changed();
  };
}

/* ---------------- files ---------------- */
async function readFile(el, file) {
  if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') return readPdfFile(el, file);
  const st = $('#add-status', el);
  st.innerHTML = `<div class="card status"><span class="spin"></span>קורא את ${esc(file.name)}…</div>`;
  try {
    if (file.size > 15 * 1024 * 1024) throw { code: 'big' };
    const sheets = await readWorkbook(file);
    const { rows, mapping } = extractRows(sheets);
    if (!rows.length || !mapping) throw { code: 'empty' };
    fileCtx = { rows, mapping, type: mapping.type, name: file.name };
    // the card number lives in the file name or the title rows ABOVE the table - never in the rows themselves (those hold amounts)
    const titleRows = sheets.map(sh => { const out = []; for (const r of sh.slice(0, 12)) { const t = r.map(c => String(c ?? '')).join(' '); if (/תאריך|date/i.test(t)) break; out.push(t); } return out.join('\n'); }).join('\n');
    review0card = mapping.type === 'bank' ? null : (cardOf(file.name + '\n' + titleRows) || null);
    const got = rowsToTx(rows, { type: fileCtx.type });
    buildReview([got], fileCtx.type === 'bank' ? 'bank' : 'card');
    review.skipped = Math.max(0, rows.length - got.length);
    review.file = true;
    mode = 'review'; render(el);
  } catch (e) {
    const msg = fileError(e);
    st.innerHTML = `<div class="notice bad">${ic('warning')}<span>${esc(msg)}</span></div>`;
  }
}

function fileError(e) {
  return e && e.code === 'old-xls' ? 'קובץ Excel ישן. צריך לשמור אותו כ-xlsx.'
    : e && e.code === 'empty' ? 'אין בקובץ טבלת תנועות (תאריך וסכום).'
    : e && e.code === 'big' ? 'הקובץ גדול מדי. חודש או שניים מספיקים.'
    : e && e.name === 'PasswordException' ? 'הקובץ נעול. צריך עותק בלי סיסמה.'
    : 'הקובץ לא נקרא. אפשר לשמור אותו מחדש כ-xlsx או CSV.';
}

/* ---------------- several files at once ---------------- */
/** Reads one Excel / CSV / PDF file into purchase rows, each row already carrying its card (bank files: none). */
async function parseOneFile(file, onStatus) {
  const pdf = /\.pdf$/i.test(file.name) || file.type === 'application/pdf';
  if (file.size > (pdf ? 25 : 15) * 1024 * 1024) throw { code: 'big' };
  let rows, bank, removed = 0, pages = 0, scanned = 0, card = null;
  if (pdf) {
    const { readPdf } = await import('../pdf.js');
    const r = await readPdf(file, onStatus);
    const res = readStatementText(r.text); r.text = '';
    rows = res.rows; bank = r.bank; removed = res.removed; pages = r.pages; scanned = r.scanned;
  } else {
    const sheets = await readWorkbook(file);
    const ex = extractRows(sheets);
    if (!ex.rows.length || !ex.mapping) throw { code: 'empty' };
    bank = ex.mapping.type === 'bank';
    const titleRows = sheets.map(sh => { const out = []; for (const r of sh.slice(0, 12)) { const t = r.map(c => String(c ?? '')).join(' '); if (/תאריך|date/i.test(t)) break; out.push(t); } return out.join('\n'); }).join('\n');
    card = bank ? null : (cardOf(file.name + '\n' + titleRows) || null);
    rows = rowsToTx(ex.rows, { type: ex.mapping.type });
  }
  for (const x of rows) {
    x.card = bank ? null : (x.card || card || cardOf(file.name) || null);
    x.src = bank ? 'bank' : pdf ? 'pdf' : 'card'; // a card statement counts in the charge month, a bank file does not
    // the bank's monthly charge of the credit card is not counted (the purchases themselves are)
    if (bank && (x.kind || 'expense') === 'expense' && looksLikeCardPayment(cleanField(x.merchant))) x.kind = 'card-payment';
  }
  return { rows, removed, pages, scanned };
}
async function readFiles(el, files) {
  const list = files.slice(0, 12), n = list.length;
  busy = { ctl: { stop: false } };
  el.innerHTML = `<section class="card reading" role="status"><div class="read-ic">${ic('file-xls')}</div><h2>קורא ${n} קבצים…</h2>
    <p class="muted" id="rd-sub">&nbsp;</p><div class="progress"><i id="rd-bar" style="width:3%"></i></div></section>`;
  const set = (msg, p) => { const s = $('#rd-sub', el); if (s && msg) s.textContent = msg; const b = $('#rd-bar', el); if (b && p != null) b.style.width = `${Math.max(3, p * 100).toFixed(0)}%`; };
  const groups = [], failed = []; let removed = 0, pages = 0, scanned = 0;
  for (let i = 0; i < n; i++) {
    set(`קורא קובץ ${i + 1} מתוך ${n}…`, i / n);
    try {
      const r = await parseOneFile(list[i], (msg, p) => set(msg ? `קובץ ${i + 1} מתוך ${n}: ${msg}` : null, (i + (p || 0)) / n));
      if (r.rows.length) groups.push(r.rows); else failed.push(list[i].name);
      removed += r.removed; pages += r.pages; scanned += r.scanned;
    } catch (e) { console.error('file', e && (e.message || e)); failed.push(`${list[i].name} - ${fileError(e)}`); }
  }
  busy = null; files.length = 0;
  if (!groups.length) { mode = null; render(el); $('#add-status', el).innerHTML = `<div class="notice bad">${ic('warning')}<span>לא נמצאו קניות בקבצים.</span></div>`; return; }
  review0card = null; fileCtx = null;
  buildReview(groups, 'file');
  review.removed = removed; review.failedFiles = failed; review.files = groups.length;
  if (pages) review.pdf = { pages, scanned };
  mode = 'review'; render(el);
}

/* ---------------- PDF ---------------- */
async function readPdfFile(el, file) {
  if (file.size > 25 * 1024 * 1024) { $('#add-status', el).innerHTML = `<div class="notice bad">${ic('warning')}<span>הקובץ גדול מדי. חודש או שניים מספיקים.</span></div>`; return; }
  busy = { ctl: { stop: false } };
  el.innerHTML = `<section class="card reading" role="status"><div class="read-ic">${ic('file-xls')}</div><h2>קורא את ה-PDF…</h2>
    <p class="muted" id="rd-sub">&nbsp;</p><div class="progress"><i id="rd-bar" style="width:3%"></i></div></section>`;
  let r = null, err = null;
  try {
    const { readPdf } = await import('../pdf.js');
    r = await readPdf(file, (msg, p) => { const s = $('#rd-sub', el); if (s && msg) s.textContent = msg; const b = $('#rd-bar', el); if (b && p != null) b.style.width = `${Math.max(3, p * 100).toFixed(0)}%`; });
  } catch (e) { console.error('pdf', e && (e.stack || e.message || e)); err = e && e.name === 'PasswordException' ? 'הקובץ נעול. צריך עותק בלי סיסמה.' : 'ה-PDF לא נקרא. אפשר לנסות אקסל מאותו אתר.'; }
  busy = null; file = null;
  if (err) { mode = null; render(el); $('#add-status', el).innerHTML = `<div class="notice bad">${ic('warning')}<span>${esc(err)}</span></div>`; return; }
  const res = readStatementText(r.text); r.text = '';
  if (!res.rows.length) { mode = null; render(el); $('#add-status', el).innerHTML = `<div class="notice bad">${ic('warning')}<span>לא נמצאו קניות ב-PDF.</span></div>`; return; }
  review0card = null;
  buildReview([res.rows], r.bank ? 'bank' : 'pdf');
  review.removed = res.removed; review.pdf = { pages: r.pages, scanned: r.scanned }; review.check = lastCheck;
  mode = 'review'; render(el);
}

/** Text of a PDF -> purchases. The Isracard monthly statement has its own exact reader (and its printed total to check against). */
let lastCheck = null;
function readStatementText(text) {
  if (isIsracardStatement(text)) {
    const r = parseIsracardStatement(text);
    const sum = Math.round(r.rows.reduce((a, x) => a + x.amount, 0) * 100) / 100;
    lastCheck = r.statementTotal != null ? { sum, total: r.statementTotal } : null;
    return r;
  }
  lastCheck = null;
  return parseStatement(text, new Date(), fallbackDate());
}

/* ---------------- paste ---------------- */
function renderPaste(el) {
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  el.innerHTML = `<section class="card">
      <div class="card-h"><h2>הדבקת טקסט</h2><button class="btn small ghost" id="back" type="button">${ic('caret-right')}חזרה</button></div>
      <ol class="how">
        ${ios ? `<li>תמונות ← צילום המסך ← "טקסט חי" ← "העתק הכול"</li>`
          : `<li>Google Photos ← צילום המסך ← Lens ← "טקסט" ← העתקה</li>`}
        <li>הדבקה כאן. אפשר כמה צילומים ברצף.</li></ol>
      <div class="field"><label for="paste-t">הטקסט</label><textarea id="paste-t" rows="9" placeholder="שופרסל דיל&#10;03.11.26 14:32&#10;₪214.90">${esc(pasted)}</textarea></div>
      <button class="btn primary wide" id="paste-go" type="button">${ic('sparkle')}חיפוש קניות</button>
      <div id="paste-err"></div></section>`;
  $('#back', el).onclick = () => { mode = null; pasted = ''; render(el); };
  const ta = $('#paste-t', el);
  ta.oninput = () => { pasted = ta.value; };
  $('#paste-go', el).onclick = () => {
    const res = parseStatement(ta.value, new Date(), fallbackDate());
    if (!res.rows.length) { $('#paste-err', el).innerHTML = `<div class="notice bad">${ic('warning')}<span>לא נמצאו קניות בטקסט.</span></div>`; return; }
    pasted = ''; ta.value = '';
    review0card = null; buildReview([res.rows], 'paste'); review.removed = res.removed; mode = 'review'; render(el);
  };
}

/* ---------------- review ---------------- */
function toRow(x, source) {
  const S = state.settings, ids = new Set(S.categories.map(c => c.id));
  let kind = x.kind || 'expense';
  const merchant = cleanField(x.merchant) || 'ללא שם';
  if (kind === 'expense' && source === 'bank' && looksLikeCardPayment(merchant)) kind = 'card-payment';
  const fx = kind === 'expense' ? matchFixed(merchant, S.fixed.filter(f => !f.until)) : null;
  const bankRow = source === 'bank' || x.src === 'bank'; // a "כרטיס ויזה 4580" line in a bank file is not the card of every row
  const far = d => !d || d < isoOf(new Date(new Date().getFullYear() - 3, 0, 1)) || d > isoOf(new Date(Date.now() + 400 * 864e5));
  if (!x.suspect && (Math.abs(Number(x.amount)) > 100000 || far(x.date))) x.suspect = 'range'; // ₪9,999,999 or a 2099 date: check first
  const cls = isPlaceholder(merchant) ? { cat: 'other', conf: 0, why: 'pending' } : classify(merchant, { rules: S.rules, ids, cats: S.categories, history: HIST || (HIST = historyOf(state.tx)) });
  return { id: uid(), src: x.src || null, card: bankRow ? null : /^\d{4}$/.test(x.card || '') ? x.card : (review0card || null), date: installmentDate(x.date, x.installment, x.chargeDate), time: x.time || null, merchant, place: x.place || placeOf(merchant), amount: x.amount, kind,
    category: cls.conf >= AUTO ? cls.cat : (branchCategory(x.branch) && ids.has(branchCategory(x.branch)) ? branchCategory(x.branch) : 'other'), auto: cls.conf >= AUTO && cls.why !== 'rule' ? cls.why : (cls.conf < AUTO && branchCategory(x.branch) ? 'branch' : null), installment: x.installment || null, foreign: !!x.foreign,
    note: cleanField(x.note, 120), fixedId: fx ? fx.id : null, on: !x.suspect && !(x.dateGuessed && !/[\u0590-\u05FF]{2}/.test(merchant)), suspect: x.suspect ? (x.suspect === 'range' ? 'range' : 'date') : null, dup: null, guessed: !!x.dateGuessed, dateGuessed: !!x.dateGuessed, origDate: x.date, chargeDate: x.chargeDate || null, pending: isPlaceholder(merchant) };
}
let HIST = null;
function buildReview(groupsRaw, source) {
  HIST = historyOf(state.tx);
  const groups = groupsRaw.map((g, gi) => g.map(x => ({ ...toRow(x, source), g: gi })));
  const rows = markDuplicates(groups, state.tx.filter(t => !t.ignored));
  rows.forEach(r => { if (r.dup) r.on = false; });
  // an amount far above the others in the same upload is shown for checking (it stays ticked)
  const am = rows.filter(r => r.kind === 'expense' && r.amount > 0).map(r => r.amount).sort((a, b) => a - b);
  const med = am.length ? am[Math.floor(am.length / 2)] : 0;
  if (am.length >= 5) rows.forEach(r => { if (!r.suspect && r.kind === 'expense' && r.amount >= 1000 && r.amount > med * 8) r.suspect = 'big'; });
  rows.sort((a, b) => a.g - b.g || (b.date + (b.time || '')).localeCompare(a.date + (a.time || '')));
  // purchases already saved without a card (or with another card) get the card this screenshot shows
  const fixes = rows.filter(r => r.dup === 'saved' && savedFix(r)).length;
  review = { rows, source, removed: 0, cardFixes: fixes, groups: groupsRaw.length };
}
/** What a saved purchase learns from this screenshot: its card, and its real name if it was saved as "טרם נקלט". */
function savedFix(r) {
  const t = state.tx.find(x => x.id === r.dupOf); if (!t) return null;
  const ch = {};
  if (/^\d{4}$/.test(r.card || '') && t.card !== r.card) ch.card = r.card;
  if (t.dateGuessed && !r.dateGuessed && r.date) { if (r.date !== t.date) ch.date = r.date; ch.dateGuessed = undefined; }
  if (isPlaceholder(t.merchant) && !isPlaceholder(r.merchant) && r.merchant !== 'ללא שם') {
    ch.merchant = cleanField(r.merchant); ch.place = cleanField(r.place, 40);
    if (t.kind === 'expense' && (t.category || 'other') === 'other' && !t.confirmed) ch.category = r.category;
  }
  return Object.keys(ch).length ? { ...t, ...ch } : null;
}

function renderReview(el) {
  const R = review.rows;
  const dups = R.filter(r => r.dup).length;
  const fileBar = review.file && fileCtx ? `<div class="filebar">
      <div class="field"><label for="rv-type">זה קובץ של</label><select id="rv-type">
        <option value="card" ${fileCtx.type === 'card' ? 'selected' : ''}>פירוט כרטיס אשראי</option>
        <option value="bank" ${fileCtx.type === 'bank' ? 'selected' : ''}>תנועות חשבון בנק</option></select></div>
      <details><summary>הסכומים או השמות לא נקראו נכון? לתיקון</summary><div class="map-grid">${mapSelects()}</div></details></div>` : '';
  el.innerHTML = `<section class="card">
      <div class="card-h"><h2>בדיקה לפני שמירה</h2><button class="btn small ghost" id="rv-cancel" type="button">${ic('x')}ביטול</button></div>
      <div class="rv-stats">
        ${R.length - dups ? `<span class="chip good">${ic('check')}${R.length - dups} חדשות</span>` : `<span class="chip">אין עסקאות חדשות</span>`}
        ${dups ? `<span class="chip warn">${ic('copy')}${dups === 1 ? 'כפילות אחת סוננה' : `${dups} כפילויות סוננו`}</span>` : ''}
        ${review.check ? (Math.abs(review.check.sum - review.check.total) < 0.05 ? `<span class="chip good">${ic('check')}תואם לסכום בדוח</span>` : `<span class="chip warn">${ic('warning')}בדוח ${money(review.check.total)}, נקרא ${money(review.check.sum)}</span>`) : ''}
        ${review.removed ? `<span class="chip lilac">${ic('shield')}${review.removed} פרטים רגישים נמחקו</span>` : ''}
        ${review.failed ? `<span class="chip">${review.failed} צילומים לא נקראו</span>` : ''}
        ${review.skipped ? `<span class="chip">${review.skipped} שורות לא נקלטו</span>` : ''}
      </div>
      ${review.cardFixes ? `<p class="hint">${ic('refresh')} ${review.cardFixes} קניות שמורות יתעדכנו לפי הצילום.</p>` : ''}
      ${review.failedFiles && review.failedFiles.length ? `<div class="notice bad">${ic('warning')}<span>לא נקראו: ${review.failedFiles.map(esc).join(' · ')}</span></div>` : ''}
      ${review.pdf ? `<p class="hint">${ic('info')} נקראו ${review.pdf.pages} עמודים${review.pdf.scanned ? ` (${review.pdf.scanned} סרוקים, כדאי לעבור על הסכומים)` : ''}. הקובץ עצמו לא נשמר.</p>` : ''}
      ${review.source === 'screenshot' ? `<p class="hint">${ic('shield')} כדאי לעבור על השמות והסכומים.</p>` : ''}
      ${fileBar}
      ${dups ? `<button class="link-btn left" id="rv-showdup" type="button">${review.showDup ? 'להסתיר' : 'להציג'} את מה שסונן</button>` : ''}
    </section>
    <div class="rev">${R.map((r, i) => groupHead(R, i) + ((r.dup && !review.showDup) ? '' : `<div class="rev-row ${r.on ? '' : 'off'}${r.dup ? ' dup' : ''}" data-i="${i}">
      <input type="checkbox" data-k="on" ${r.on ? 'checked' : ''} aria-label="לשמור את ${esc(r.merchant)}">
      <div class="rev-main">
        <div class="rev-top"><b class="rev-name"><bdi>${esc(r.merchant)}</bdi></b><b class="rev-amt">${money(r.amount, 'auto')}</b></div>
        <div class="rev-meta">${ic('calendar')}<span>${shortDate(r.date)}${r.time ? ' · ' + esc(r.time) : ''}</span>${r.place ? `<span>· ${esc(r.place)}</span>` : ''}${r.card ? `<span class="chip">${ic('card')}${esc(r.card)}</span>` : ''}
          ${r.dup ? `<span class="chip warn">${r.dup === 'saved' ? 'כבר שמורה' : 'בצילום אחר'}</span>` : ''}
          ${r.fixedId ? `<span class="chip lilac">${ic('lock')}קבועה</span>` : ''}${r.kind === 'card-payment' ? `<span class="chip">${ic('card')}חיוב האשראי - לא נספר</span>` : ''}${r.kind === 'income' ? `<span class="chip good">הכנסה</span>` : ''}${r.kind === 'expense' && r.category === 'refund' ? `<span class="chip back">${ic('arrow-u-up-left')}חזר · לא נספר</span>` : ''}${r.pending ? `<span class="chip">${ic('info')}טרם נקלט - השם יתעדכן בצילום הבא</span>` : r.kind === 'expense' && r.category === 'other' ? `<span class="chip warn">${ic('question')}קטגוריה?</span>` : r.auto ? `<span class="chip good">${ic('sparkle')}סווג לבד</span>` : ''}${r.installment ? `<span class="chip">תשלום ${esc(r.installment)}</span>` : ''}
          ${txKey({ ...r, source: r.src || review.source }, state.settings) !== uploadKey() ? `<span class="chip lilac">${ic('calendar')}${monthName(txKey({ ...r, source: r.src || review.source }, state.settings)).split(' ')[0]}</span>` : ''}${r.foreign ? `<span class="chip peach">מט"ח</span>` : ''}${r.suspect ? `<span class="chip bad-soft">${ic('warning')}${r.suspect === 'range' ? 'סכום ותאריך?' : 'סכום?'}</span>` : ''}${r.guessed ? `<span class="chip warn">תאריך?</span>` : ''}${r.amount < 0 ? `<span class="chip good">חזר</span>` : ''}</div>
        ${!r.dup && (r.suspect || r.guessed) ? `<p class="rev-why">${ic('warning')}${r.suspect ? 'לא סומנה: הסכום נראה כמו תאריך. כדאי לבדוק בתיקון ולסמן.' : 'לא סומנה: התאריך לא נקרא. כדאי לתקן את התאריך ולסמן.'}</p>` : ''}
        <div class="rev-cat" ${r.kind === 'expense' ? '' : 'hidden'}><select data-k="category" aria-label="קטגוריה">${catOptions(r.category)}</select></div>
        <details class="rev-edit"><summary>${ic('pencil')}תיקון</summary><div class="rev-f">
          <div class="field wide"><label for="rv-m-${i}">שם</label><input id="rv-m-${i}" type="text" data-k="merchant" value="${esc(r.merchant)}"></div>
          <div class="field"><label for="rv-a-${i}">סכום</label><input id="rv-a-${i}" type="number" step="0.01" inputmode="decimal" data-k="amount" value="${r.amount}"></div>
          <div class="field"><label for="rv-d-${i}">תאריך</label><input id="rv-d-${i}" type="date" data-k="date" value="${esc(r.date)}"></div>
          <div class="field"><label for="rv-t-${i}">שעה</label><input id="rv-t-${i}" type="time" data-k="time" value="${esc(r.time || '')}"></div>
          <div class="field"><label for="rv-p-${i}">מקום</label><input id="rv-p-${i}" type="text" data-k="place" value="${esc(r.place || '')}"></div>
          <div class="field"><label for="rv-c4-${i}">כרטיס (4 ספרות)</label><input id="rv-c4-${i}" type="text" inputmode="numeric" maxlength="4" pattern="\\d{4}" data-k="card" value="${esc(r.card || '')}"></div>
          <div class="field"><label for="rv-k-${i}">סוג</label><select id="rv-k-${i}" data-k="kind">${kindOptions(r.kind)}</select></div>
        </div></details>
      </div></div>`)).join('')}</div>
    <div class="savebar"><span id="rv-sum"></span><button class="btn primary" id="rv-save" type="button">${ic('check')}שמירה</button></div>`;
  sum(el);
  $('#rv-cancel', el).onclick = () => { review = null; mode = null; render(el); };
  $$('[data-gcard]', el).forEach(inp => inp.addEventListener('change', () => {
    const g = +inp.dataset.gcard, v = inp.value.replace(/\D/g, '');
    if (v && v.length !== 4) { toast('4 ספרות בדיוק'); return; }
    R.filter(r => r.g === g).forEach(r => (r.card = v || null)); renderReview(el);
    toast(v ? `העסקאות ${review.groups > 1 ? 'בצילום הזה ' : ''}סומנו בכרטיס ${v}` : 'הכרטיס הוסר');
  }));
  const sd = $('#rv-showdup', el); if (sd) sd.onclick = () => { review.showDup = !review.showDup; renderReview(el); };
  $('#rv-save', el).onclick = () => save(el);
  if ($('#rv-type', el)) $('#rv-type', el).onchange = e => { fileCtx.type = e.target.value; rebuildFromFile(el); };
  $$('.map-grid select', el).forEach(s => s.onchange = () => { fileCtx.override = fileCtx.override || {}; fileCtx.override[s.dataset.col] = +s.value; rebuildFromFile(el); });
  $$('.rev-row', el).forEach(row => {
    const r = R[+row.dataset.i];
    const cs = row.querySelector('select[data-k="category"]'); if (cs) wireNewCat(cs);
    row.querySelectorAll('[data-k]').forEach(inp => inp.addEventListener(inp.type === 'checkbox' || inp.tagName === 'SELECT' ? 'change' : 'input', () => {
      const k = inp.dataset.k;
      if (k === 'on') { r.on = inp.checked; row.classList.toggle('off', !r.on); }
      else if (k === 'amount') { r.amount = num(inp.value); row.querySelector('.rev-amt').innerHTML = money(r.amount, 'auto'); }
      else if (k === 'category') { r.category = inp.value; r.touched = true; }
      else if (k === 'kind') { r.kind = inp.value; row.querySelector('.rev-cat').hidden = r.kind !== 'expense'; }
      else if (k === 'merchant') { r.merchant = inp.value; row.querySelector('.rev-name').textContent = inp.value; }
      else r[k] = inp.value;
      sum(el);
    }));
  });
}
/** Header before the first row of each screenshot: which card paid, editable for that screenshot only. */
function groupHead(R, i) {
  if (review.source === 'bank') return '';
  const r = R[i]; if (i > 0 && R[i - 1].g === r.g) return '';
  const rows = R.filter(x => x.g === r.g), card = mainCard(rows), shown = rows.filter(x => !x.dup || review.showDup).length;
  return `<div class="grp-h"><span class="c4-ic">${ic('card')}</span><div class="grp-t"><b>${review.groups > 1 ? `${review.files ? 'קובץ' : 'צילום'} ${r.g + 1}` : 'הכרטיס ששילם'}</b><small>${shown === 1 ? 'קנייה אחת' : `${shown} קניות`}${rows.length > shown ? ` · ${rows.length - shown === 1 ? 'אחת כבר שמורה' : `${rows.length - shown} כבר שמורות`}` : ''}</small></div>
    <div class="field"><label for="g-card-${r.g}">4 ספרות</label><input id="g-card-${r.g}" data-gcard="${r.g}" type="text" inputmode="numeric" maxlength="4" value="${esc(card)}" placeholder="${card ? '' : '----'}"></div></div>`;
}
/** The card most of the rows were read with (from the top of the screenshot or the file title). */
function mainCard(rows) {
  const n = {}; for (const r of rows) if (r.card) n[r.card] = (n[r.card] || 0) + 1;
  return Object.entries(n).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
}
function mapSelects() {
  const h = fileCtx.mapping.header || [];
  const cur = { ...fileCtx.mapping, ...(fileCtx.override || {}) };
  const opts = sel => `<option value="-1">ללא</option>` + h.map((x, i) => `<option value="${i}" ${i === sel ? 'selected' : ''}>${esc(x || 'עמודה ' + (i + 1))}</option>`).join('');
  const cols = fileCtx.type === 'bank' ? [['date', 'תאריך'], ['merchant', 'תיאור'], ['debit', 'חובה (הוצאה)'], ['credit', 'זכות (הכנסה)']]
    : [['date', 'תאריך'], ['merchant', 'בית עסק'], ['amount', 'סכום חיוב'], ['details', 'פירוט נוסף']];
  return cols.map(([k, l]) => `<div class="field"><label>${l}</label><select data-col="${k}" aria-label="${l}">${opts(cur[k])}</select></div>`).join('');
}
function rebuildFromFile(el) {
  buildReview([rowsToTx(fileCtx.rows, { type: fileCtx.type, ...(fileCtx.override || {}) })], fileCtx.type === 'bank' ? 'bank' : 'card');
  review.file = true; renderReview(el);
}
function sum(el) {
  const on = review.rows.filter(r => r.on);
  const back = r => r.kind === 'expense' && r.category === 'refund';
  const exp = on.filter(r => r.kind === 'expense' && !back(r)).reduce((a, r) => a + num(r.amount), 0);
  const inc = on.filter(r => r.kind === 'income').reduce((a, r) => a + num(r.amount), 0);
  const skip = on.filter(r => r.kind === 'card-payment' || back(r)).length;
  $('#rv-sum', el).innerHTML = `<b>${on.length}</b> לשמירה${exp ? ` · הוצאות ${money(exp, 'auto')}` : ''}${inc ? ` · הכנסות ${money(inc, 'auto')}` : ''}${skip ? ` · ${skip} לא נספרות` : ''}`;
  $('#rv-save', el).disabled = !on.length && !review.cardFixes;
}
function save(el) {
  if (!review) return; // a second tap after saving
  const now = Date.now(), batch = uid();
  const chosen = review.rows.filter(r => r.on && r.merchant && num(r.amount) && /^\d{4}-\d{2}-\d{2}$/.test(r.date));
  let learned = false; const rulesBefore = {};
  for (const r of chosen) if (r.touched && r.kind === 'expense' && r.category !== 'refund') { const k = normMerchant(r.merchant); if (!(k in rulesBefore)) rulesBefore[k] = state.settings.rules[k]; state.settings.rules[k] = r.category; learned = true; }
  if (learned) persist();
  // a salary from a bank file replaces a salary that was typed by hand for the same month
  // a month whose salary was typed by hand keeps it: a salary from a bank file is saved but set aside
  const typedKeys = new Set(state.tx.filter(t => t.source === 'salary' && t.kind === 'income').map(t => txKey(t, state.settings)));
  for (const r of chosen) if (r.kind === 'income' && isSalary({ ...r, source: r.src || review.source }, state.settings) && typedKeys.has(txKey({ ...r, source: r.src || review.source }, state.settings))) { r.ignored = true; r.overridden = true; }
  const stored = upsertTx(chosen.map((r, i) => ({ id: r.id, date: r.date, chargeDate: r.chargeDate || undefined, dateGuessed: r.dateGuessed && r.date === r.origDate ? true : undefined, time: /^\d{2}:\d{2}$/.test(r.time || '') ? r.time : null, merchant: cleanField(r.merchant), place: cleanField(r.place, 40),
    card: /^\d{4}$/.test(r.card || '') ? r.card : null, amount: num(r.amount), kind: r.kind, category: r.category, fixedId: r.kind === 'expense' ? r.fixedId : null, installment: r.installment,
    foreign: r.foreign, note: r.note, source: r.src || review.source, ignored: r.ignored, overridden: r.overridden, added: now + i, batch })));
  const fix = review.rows.filter(r => r.dup === 'saved').map(savedFix).filter(Boolean);
  if (fix.length) upsertTx(fix);
  const keys = [...new Set(chosen.map(r => txKey({ ...r, source: r.src || review.source }, state.settings)))].sort();
  if (keys.includes(uploadKey())) state.ui.curKey = uploadKey(); else if (keys.length && !keys.includes(state.ui.curKey)) state.ui.curKey = keys[keys.length - 1];
  addKey = null;
  review = null; mode = null; fileCtx = null;
  const lost = chosen.length - stored;
  // "ביטול" takes back exactly this upload (the names it fixed on older rows stay fixed)
  const undo = stored ? { label: 'ביטול', fn: () => {
    const n = removeTxs(state.tx.filter(t => t.batch === batch).map(t => t.id)).length;
    if (n) { for (const [k, v] of Object.entries(rulesBefore)) { if (v === undefined) delete state.settings.rules[k]; else state.settings.rules[k] = v; } persist(); }
    changed(); toast(n ? `ההעלאה בוטלה · ${n === 1 ? "תנועה אחת נמחקה" : n + " תנועות נמחקו"}` : 'ההעלאה כבר נמחקה'); } } : undefined;
  toast(`נשמרו ${stored} תנועות${fix.length ? ` · ${fix.length} עודכנו` : ''}${lost ? ` · ${lost} לא נשמרו (תאריך שגוי)` : ''}`, undo);
  location.hash = 'home';
  changed();
}
