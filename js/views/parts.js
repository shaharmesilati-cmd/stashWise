import { state, catById, upsertTx, removeTx, persist, changed, addCategory } from '../store.js';
import { $, esc, ic, money, num, uid, shortDate, openSheet, toast, armConfirm } from '../util.js';
import { isoOf, normMerchant } from '../calc.js';
import { cleanField } from '../sanitize.js';
import { classify, historyOf, AUTO } from '../categorize.js';

export const catIcon = c => `<span class="cat-ic" style="--c:${c.color}">${ic(c.icon)}</span>`;

export function txRow(t, inDay = false) {
  const c = catById(t.category);
  const f = t.fixedId && state.settings.fixed.find(x => x.id === t.fixedId);
  const kind = t.kind === 'income' ? `<span class="chip good">${ic('arrow-down')}הכנסה</span>`
    : t.kind === 'card-payment' ? `<span class="chip">${ic('card')}חיוב אשראי</span>`
    : t.category === 'refund' ? `<span class="chip back">${ic('arrow-u-up-left')}חזר · לא נספר</span>` : '';
  const isIncome = t.kind === 'income';
  return `<button class="tx" data-tx="${esc(t.id)}" type="button">
    ${isIncome ? `<span class="cat-ic" style="--c:#21A38A">${ic('hand-coins')}</span>` : catIcon(c)}
    <span class="tx-mid"><span class="tx-m"><bdi>${esc(t.merchant)}</bdi></span>
      <span class="tx-s">${inDay ? (t.time ? `<span>${esc(t.time)}</span>` : '') : `<span>${shortDate(t.date)}${t.time ? ' · ' + esc(t.time) : ''}</span>`}${t.place ? `<span>${esc(t.place)}</span>` : ''}${t.card ? `<span class="chip">${ic('card')}${esc(t.card)}</span>` : ''}${isIncome || t.kind === 'card-payment' || t.category === 'refund' ? '' : `<span>${esc(c.name)}</span>`}
      ${kind}${t.overridden ? `<span class="chip">הוחלף בהקלדה</span>` : ''}${f ? `<span class="chip lilac">${ic('lock')}קבועה</span>` : ''}
      ${t.installment ? `<span class="chip">תשלום ${esc(t.installment)}</span>` : ''}
      ${t.foreign ? `<span class="chip peach">מט"ח</span>` : ''}</span></span>
    <span class="tx-a ${isIncome || t.amount < 0 ? 'pos' : ''} ${t.kind === 'card-payment' ? 'dim' : t.category === 'refund' && !isIncome ? 'back' : ''}">${isIncome ? money(t.amount, 'auto').replace('<span class="num">', '<span class="num">+') : money(t.amount, 'auto')}</span>
  </button>`;
}

export const catOptions = sel => state.settings.categories.map(c => `<option value="${esc(c.id)}" ${c.id === sel ? 'selected' : ''}>${esc(c.name)}</option>`).join('')
  + '<option value="__new">+ קטגוריה חדשה…</option>';
/** Picking "+ קטגוריה חדשה" in a category list opens a small name field right under it. Call before other change handlers. */
export function wireNewCat(select) {
  let prev = select.value;
  select.addEventListener('change', e => {
    if (select.value !== '__new') { prev = select.value; return; }
    e.stopImmediatePropagation();
    select.value = prev;
    if (select.parentNode.querySelector('.nc-inline')) return;
    const box = document.createElement('div'); box.className = 'nc-inline';
    box.innerHTML = `<input type="text" maxlength="40" placeholder="שם הקטגוריה" aria-label="שם הקטגוריה החדשה"><button class="btn small primary" type="button">הוספה</button><button class="btn small ghost" type="button">ביטול</button>`;
    select.after(box);
    const [inp, ok, cancel] = box.children;
    const done = () => { const id = addCategory(inp.value); if (!id) { inp.focus(); return; } box.remove(); select.innerHTML = catOptions(id); select.value = id; prev = id; select.dispatchEvent(new Event('change')); toast('הקטגוריה נוספה'); };
    ok.onclick = done; cancel.onclick = () => box.remove();
    inp.onkeydown = ev => { if (ev.key === 'Enter') { ev.preventDefault(); done(); } };
    inp.focus();
  });
}
export const fixedOptions = sel => `<option value="">לא, הוצאה רגילה</option>` + state.settings.fixed.filter(f => !f.until || f.id === sel).map(f => `<option value="${esc(f.id)}" ${f.id === sel ? 'selected' : ''}>כן: ${esc(f.name || 'ללא שם')}</option>`).join('');
export const kindOptions = sel => [['expense', 'הוצאה'], ['income', 'הכנסה'], ['card-payment', 'חיוב אשראי (לא נספר)']]
  .map(([v, l]) => `<option value="${v}" ${v === sel ? 'selected' : ''}>${l}</option>`).join('');

export const MAX_AMOUNT = 1000000;
const dShift = y => { const d = new Date(); d.setFullYear(d.getFullYear() + y); return isoOf(d); };
const dateMin = () => dShift(-2), dateMax = () => dShift(1);
export function openTxSheet(t, dateIso = null) {
  const isNew = !t;
  t = t ? { ...t } : { id: uid(), date: dateIso || isoOf(new Date()), merchant: '', amount: '', category: 'other', kind: 'expense', source: 'manual', added: Date.now() };
  openSheet(isNew ? 'הוספת תנועה' : 'עריכת תנועה', `
    <div class="money-in sm"><span>₪</span><input id="sh-a" type="number" inputmode="decimal" step="0.01"${Number(t.amount) < 0 ? '' : ' min="0"'} max="${MAX_AMOUNT}" value="${esc(t.amount)}" aria-label="סכום ב-₪" placeholder="0"></div>
    <div class="field"><label for="sh-m">שם (בית עסק או תיאור)</label><input id="sh-m" type="text" value="${esc(t.merchant)}" placeholder="למשל: שופרסל דיל" maxlength="80"></div>
    <div class="row2"><div class="field" id="sh-cw"><label for="sh-c">קטגוריה</label><select id="sh-c">${catOptions(catById(t.category).id)}</select></div>
      <div class="field"><label for="sh-d">תאריך</label><input id="sh-d" type="date" min="${dateMin()}" max="${dateMax()}" value="${esc(t.date)}"></div></div>
    <details class="more-f"${isNew ? '' : ' open'}><summary aria-label="עוד פרטים">${ic('dots')}</summary>
    <div class="row2"><div class="field"><label for="sh-t">שעה</label><input id="sh-t" type="time" value="${esc(t.time || '')}"></div>
      <div class="field"><label for="sh-p">מקום</label><input id="sh-p" type="text" maxlength="40" value="${esc(t.place || '')}"></div></div>
    <div class="row2"><div class="field"><label for="sh-c4">כרטיס - 4 ספרות</label><input id="sh-c4" type="text" inputmode="numeric" maxlength="4" value="${esc(t.card || '')}" placeholder="1234"></div>
      <div class="field"><label for="sh-k">סוג</label><select id="sh-k">${kindOptions(t.kind)}</select></div></div>
    ${state.settings.fixed.length ? `<div class="field" id="sh-fw"><label for="sh-f">זו הוצאה קבועה שכבר בתקציב?</label><select id="sh-f">${fixedOptions(t.fixedId)}</select></div>` : ''}
    </details>
    ${isNew ? '' : `<a class="map-link" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent((t.merchant + ' ' + (t.place || '')).trim())}" target="_blank" rel="noopener noreferrer">${ic('search')}במפה <small>(נשלח לגוגל רק שם העסק)</small></a>
      <a class="map-link" href="https://www.google.com/search?q=${encodeURIComponent(t.merchant)}" target="_blank" rel="noopener noreferrer">${ic('question')}מה זה? <small>(נשלח לגוגל רק שם העסק)</small></a>`}
    ${isNew ? `<button class="btn primary wide" id="sh-ok" type="button">${ic('check')}שמירה</button>` : `<div class="row2"><button class="btn danger" id="sh-del" type="button">${ic('trash')}מחיקה</button>
      <button class="btn primary" id="sh-ok" type="button">${ic('check')}שמירה</button></div>`}`, (sh, close) => {
    const sync = () => { const k = $('#sh-k', sh).value; $('#sh-cw', sh).hidden = k !== 'expense'; const fw = $('#sh-fw', sh); if (fw) fw.hidden = k !== 'expense'; };
    $('#sh-k', sh).onchange = sync; sync();
    wireNewCat($('#sh-c', sh));
    if (isNew) $('#sh-m', sh).addEventListener('change', () => {
      const S = state.settings, r = classify($('#sh-m', sh).value, { rules: S.rules, ids: new Set(S.categories.map(c => c.id)), cats: S.categories, history: historyOf(state.tx) });
      if (r.conf >= AUTO) $('#sh-c', sh).value = r.cat;
    });
    if (!isNew) armConfirm($('#sh-del', sh), () => { const was = state.tx.find(x => x.id === t.id); removeTx(t.id); close(); changed(); toast('נמחק', was ? { label: 'ביטול', fn: () => { upsertTx([was]); changed(); } } : undefined); }, 'עוד לחיצה למחיקה');
    $('#sh-ok', sh).onclick = () => {
      const merchant = $('#sh-m', sh).value.trim(), amount = num($('#sh-a', sh).value), date = $('#sh-d', sh).value;
      const bad = sel => { const f = $(sel, sh); f.classList.remove('shake'); void f.offsetWidth; f.classList.add('bad', 'shake'); f.focus(); f.addEventListener('input', () => f.classList.remove('bad'), { once: true }); };
      // a credit that came in negative (an imported refund) stays negative; everything else must be above 0
      const wasNeg = !isNew && Number(t.amount) < 0;
      if (!(wasNeg ? amount < 0 : amount > 0) || Math.abs(amount) > MAX_AMOUNT) { bad('#sh-a'); if (amount < 0) toast('לזיכוי יש קטגוריה: "כסף שחזר"'); return; }
      if (!merchant) { bad('#sh-m'); return; }
      // the date limits guard against typos in new entries; an old row keeps its date
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || ((isNew || date !== t.date) && (date < dateMin() || date > dateMax()))) { bad('#sh-d'); return; }
      const kind = $('#sh-k', sh).value, cat = $('#sh-c', sh).value;
      const time = $('#sh-t', sh).value, place = cleanField($('#sh-p', sh).value, 40);
      const c4 = $('#sh-c4', sh).value.replace(/\D/g, '');
      if (c4 && c4.length !== 4) { bad('#sh-c4'); return; }
      // learn the shop only from a real choice: a new entry left on "שונות" is not a choice
      if (kind === 'expense' && cat !== 'refund' && cat !== 'other' && (isNew || cat !== t.category)) { state.settings.rules[normMerchant(merchant)] = cat; persist(); }
      upsertTx([{ ...t, dateGuessed: date === t.date && t.dateGuessed ? true : undefined, confirmed: !(isNew && cat === 'other'), card: c4 || null, merchant: cleanField(merchant), amount, date, time: time || null, place, kind, category: cat, fixedId: kind === 'expense' && $('#sh-f', sh) ? ($('#sh-f', sh).value || null) : null }]);
      close(); changed(); toast(isNew ? 'נוסף' : 'נשמר');
    };
  });
}

// One delegated click handler for every transaction row in the app.
document.addEventListener('click', e => {
  const b = e.target.closest('[data-tx]');
  if (b) openTxSheet(state.tx.find(t => t.id === b.dataset.tx));
});
