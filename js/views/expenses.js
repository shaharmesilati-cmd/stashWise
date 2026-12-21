import { state, catById, removeTxs, undoRemove, changed } from '../store.js';
import { monthSummary, normMerchant } from '../calc.js';
import { $, esc, ic, money, toast, armConfirm, announce } from '../util.js';
import { txRow, openTxSheet } from './parts.js';

const f = { q: '', cat: '' };
// selection mode: tap rows to pick several, then delete them together
const pick = { on: false, ids: new Set(), shown: [] };
const cards = () => [...new Set(state.tx.map(t => t.card).filter(Boolean))].sort();

export function render(el) {
  el.innerHTML = `<section class="card">
      <div class="card-h"><h2>תנועות החודש</h2><button class="btn small ghost" id="ex-pick" type="button">בחירה</button></div>
      <p id="ex-total" class="muted small ex-total"></p>
      <div class="row2">
        <div class="field"><label for="ex-q">חיפוש</label><div class="search">${ic('search')}<input id="ex-q" type="search" placeholder="שם, קטגוריה או סכום" value="${esc(f.q)}"></div></div>
        <div class="field"><label for="ex-cat">סינון</label><select id="ex-cat"></select></div>
      </div></section>
    <section class="card" id="ex-list"></section>
    <button class="btn ghost wide" id="ex-add" type="button">${ic('plus')}הוספה ידנית</button>
    <div class="savebar pickbar" id="ex-bar" hidden>
      <button class="icon-btn" id="ex-x" type="button" aria-label="סיום בחירה">${ic('x')}</button>
      <span id="ex-n" aria-live="polite"></span>
      <button class="btn small ghost" id="ex-all" type="button">הכל</button>
      <button class="btn small danger" id="ex-del" type="button">${ic('trash')}מחיקה</button>
    </div>`;
  pick.on = false; pick.ids.clear();
  let qt = null;
  $('#ex-q', el).addEventListener('input', e => { f.q = e.target.value; clearTimeout(qt); qt = setTimeout(() => list(el), 140); });
  $('#ex-cat', el).addEventListener('change', e => { f.cat = e.target.value; list(el); });
  $('#ex-add', el).onclick = () => openTxSheet(null);
  $('#ex-pick', el).onclick = () => setPick(el, !pick.on);
  $('#ex-x', el).onclick = () => setPick(el, false);
  $('#ex-all', el).onclick = () => {
    const all = pick.shown.length && pick.shown.every(id => pick.ids.has(id));
    if (all) pick.ids.clear(); else pick.shown.forEach(id => pick.ids.add(id));
    paintPick(el);
  };
  armConfirm($('#ex-del', el), () => {
    const removed = removeTxs([...pick.ids]);
    if (!removed.length) return;
    pick.ids.clear(); setPick(el, false); changed('tx');
    toast(`נמחקו ${removed.length} תנועות`, { label: 'ביטול', fn: () => { const n = undoRemove(); changed('tx'); toast(n ? `${n} תנועות הוחזרו` : 'אי אפשר להחזיר אחרי מעבר חשבון'); } });
  }, 'עוד לחיצה למחיקה');
  wireRows(el);
  update(el);
}
export function update(el) {
  const sel = $('#ex-cat', el);
  if (!sel) return render(el);
  sel.innerHTML = `<option value="">כל התנועות</option><option value="__var">הוצאות משתנות</option><option value="__fixed">הוצאות קבועות</option><option value="__income">הכנסות</option><option value="__card">חיובי אשראי (לא נספרים)</option>`
    + (cards().length > 1 ? `<optgroup label="כרטיס">${cards().map(c => `<option value="card:${esc(c)}">כרטיס ${esc(c)}</option>`).join('')}</optgroup>` : '')
    + `<optgroup label="קטגוריה">${state.settings.categories.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</optgroup>`;
  sel.value = [...sel.options].some(o => o.value === f.cat) ? f.cat : '';
  list(el);
}
function list(el) {
  const C = monthSummary(state.settings, state.tx, state.ui.curKey);
  let tx = C.inPeriod.slice().sort((a, b) => b.date.localeCompare(a.date) || b.added - a.added);
  const q = normMerchant(f.q);
  if (q) {
    const qa = parseFloat(f.q.replace(/[,₪\s]/g, ''));
    tx = tx.filter(t => normMerchant(t.merchant).includes(q) || normMerchant(catById(t.category).name).includes(q) || (t.place && normMerchant(t.place).includes(q))
      || (isFinite(qa) && String(t.amount).startsWith(String(qa))));
  }
  const exp = t => t.kind === 'expense' && !t.ignored;
  if (f.cat === '__var') tx = tx.filter(t => exp(t) && !t.fixedId && t.category !== 'refund');
  else if (f.cat === '__fixed') tx = tx.filter(t => exp(t) && t.fixedId && t.category !== 'refund');
  else if (f.cat === '__income') tx = tx.filter(t => t.kind === 'income');
  else if (f.cat === '__card') tx = tx.filter(t => t.kind === 'card-payment');
  else if (f.cat.startsWith('card:')) tx = tx.filter(t => t.card === f.cat.slice(5));
  else if (f.cat) tx = tx.filter(t => exp(t) && catById(t.category).id === f.cat);
  const spend = tx.filter(t => exp(t) && t.category !== 'refund').reduce((a, t) => a + t.amount, 0);
  const back = tx.filter(t => exp(t) && t.category === 'refund' && t.amount > 0).reduce((a, t) => a + t.amount, 0);
  $('#ex-total', el).innerHTML = `${tx.length} תנועות${spend ? ' · הוצאות ' + money(spend, 'auto') : ''}${back ? ' · חזר ' + money(back, 'auto') : ''}`;
  const L = $('#ex-list', el);
  if (!tx.length) {
    L.innerHTML = `<div class="empty">${ic(q || f.cat ? 'search' : 'receipt', 'big')}<p>${q || f.cat ? 'לא נמצא' : 'אין תנועות בחודש הזה'}</p>${q || f.cat ? '' : `<a class="btn small primary" href="#add">${ic('plus')}הוספת הוצאות</a>`}</div>`;
    return;
  }
  let html = '', last = '';
  for (const t of tx) {
    if (t.date !== last) { html += `<div class="day-h" data-day="${esc(t.date)}">${new Date(t.date + 'T00:00').toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'numeric' })}</div>`; last = t.date; }
    html += txRow(t, true);
  }
  L.innerHTML = `<div class="tx-list">${html}</div>`;
  pick.shown = tx.map(t => t.id);
  // a filter or search hides rows: hidden rows are never deleted by surprise
  for (const id of [...pick.ids]) if (!pick.shown.includes(id)) pick.ids.delete(id);
  paintPick(el);
}

function setPick(el, on) {
  pick.on = on; if (!on) pick.ids.clear();
  paintPick(el);
  if (on) announce('מצב בחירה. לוחצים על תנועות כדי לסמן אותן');
}
function paintPick(el) {
  const L = $('#ex-list', el), bar = $('#ex-bar', el); if (!L || !bar) return;
  L.classList.toggle('picking', pick.on);
  bar.hidden = !pick.on; $('#ex-add', el).hidden = pick.on;
  $('#ex-pick', el).textContent = pick.on ? 'סיום' : 'בחירה';
  $('#ex-pick', el).hidden = !pick.shown.length && !pick.on;
  for (const b of L.querySelectorAll('[data-tx]')) {
    const on = pick.ids.has(b.dataset.tx);
    b.classList.toggle('picked', on);
    if (pick.on) b.setAttribute('aria-pressed', String(on)); else b.removeAttribute('aria-pressed');
  }
  for (const d of L.querySelectorAll('.day-h[data-day]')) {
    if (!pick.on) { d.removeAttribute('role'); d.removeAttribute('tabindex'); d.removeAttribute('aria-pressed'); continue; }
    const ids = pick.shown.filter(id => (state.tx.find(t => t.id === id) || {}).date === d.dataset.day);
    d.setAttribute('role', 'button'); d.tabIndex = 0; d.setAttribute('aria-pressed', String(ids.length > 0 && ids.every(id => pick.ids.has(id))));
  }
  const n = pick.ids.size, all = pick.shown.length && pick.shown.every(id => pick.ids.has(id));
  $('#ex-n', el).textContent = n ? `${n} נבחרו` : 'לא נבחר כלום';
  $('#ex-all', el).textContent = all ? 'ניקוי' : 'הכל';
  $('#ex-del', el).disabled = !n;
}
/** In selection mode a tap marks a row. A long press on a row starts selection mode with that row marked. */
function wireRows(el) {
  const L = $('#ex-list', el);
  let timer = null, startXY = null, longDone = false;
  const toggle = id => { pick.ids.has(id) ? pick.ids.delete(id) : pick.ids.add(id); paintPick(el); };
  L.addEventListener('click', e => {
    const d = pick.on && e.target.closest('.day-h[data-day]');
    if (d) { // a day title marks (or clears) the whole day
      const ids = pick.shown.filter(id => (state.tx.find(t => t.id === id) || {}).date === d.dataset.day);
      const all = ids.every(id => pick.ids.has(id));
      ids.forEach(id => all ? pick.ids.delete(id) : pick.ids.add(id)); paintPick(el); return;
    }
    const b = e.target.closest('[data-tx]'); if (!b) return;
    if (longDone) { longDone = false; e.stopPropagation(); return; }
    if (!pick.on) return; // the normal tap opens the row (parts.js)
    e.stopPropagation(); toggle(b.dataset.tx);
  });
  L.addEventListener('pointerdown', e => {
    longDone = false; // a long press that ended without a click must not eat the next tap
    const b = e.target.closest('[data-tx]'); if (!b || pick.on || e.button > 0) return;
    startXY = [e.clientX, e.clientY];
    timer = setTimeout(() => { timer = null; longDone = true; navigator.vibrate && navigator.vibrate(15); setPick(el, true); toggle(b.dataset.tx); }, 450);
  });
  const cancel = () => { clearTimeout(timer); timer = null; };
  L.addEventListener('pointermove', e => { if (timer && startXY && Math.hypot(e.clientX - startXY[0], e.clientY - startXY[1]) > 10) cancel(); });
  L.addEventListener('pointerup', cancel); L.addEventListener('pointercancel', cancel);
  L.addEventListener('keydown', e => { const d = e.target.closest('.day-h[role="button"]'); if (d && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); d.click(); } });
  L.addEventListener('contextmenu', e => { if (e.target.closest('[data-tx]')) e.preventDefault(); });
}
