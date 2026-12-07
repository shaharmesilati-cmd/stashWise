import { state, persist, changed, CAT_COLORS, CAT_ICONS, addCategory, monthSalary, setMonthSalary } from '../store.js';
import { monthSummary, budgetKeyOf, isoOf, shiftKey } from '../calc.js';
import { $, $$, esc, ic, money, num, uid, toast, armConfirm, fmt0, monthName } from '../util.js';
import { catIcon } from './parts.js';

const ICON_NAMES = { 'shopping-cart': 'עגלת קניות', 'fork-knife': 'אוכל', car: 'רכב', 't-shirt': 'בגדים', 'house-line': 'בית', 'first-aid': 'בריאות', popcorn: 'בילויים', wifi: 'תקשורת', gift: 'מתנה', 'dots-circle': 'שונות', coffee: 'קפה', airplane: 'טיסה', baby: 'תינוק', barbell: 'כושר', paw: 'חיות מחמד', book: 'ספר', lightning: 'חשמל', graduation: 'לימודים', gas: 'דלק', bus: 'תחבורה ציבורית', heart: 'לב', pill: 'תרופות', scissors: 'מספרה', game: 'משחקים', 'arrow-u-up-left': 'כסף שחזר', tag: 'תגית' };
const save = () => { persist(); summaries(); };
// The budget is the same for every month; numbers here are for the current month.
const nowKey = () => budgetKeyOf(isoOf(new Date()), state.settings.startDay);

function summaryHTML() {
  const C = monthSummary(state.settings, state.tx, nowKey());
  return `<div class="sumgrid">
      <div class="stat"><span>${C.incomeBase ? 'משכורת לתכנון' : C.incomeSource === 'actual' ? 'המשכורת שנכנסה החודש' : C.incomeSource === 'estimate' ? 'משכורת משוערת' : 'הכנסה'}</span><b>${money(C.income)}</b></div>
      <div class="stat"><span>קבועות</span><b>${money(C.fixedTotal)}</b></div>
      <div class="stat"><span>חיסכון</span><b>${money(C.savings)}</b></div>
      <div class="stat hl"><span>פנוי להוצאות</span><b>${money(C.available)}</b></div></div>
    ${monthNote(C)}
    ${C.incomeBase ? `<div class="unalloc ok">${ic('coins')} בכרית ${money(C.cushion || 0)}<span class="muted"> · עד ${money(C.incomeBase)}</span></div>` : ''}
    ${!C.income ? `<div class="unalloc">${ic('info')} חסרה משכורת</div>`
      : C.available <= 0 ? `<div class="unalloc bad">ההוצאות הקבועות והחיסכון גבוהים מההכנסה. אין סכום פנוי להוצאות.</div>` : ''}`;
}
/** When this month has less to spend than "פנוי להוצאות" (days with no records, money moved to savings), say how much and why. */
function monthNote(C) {
  if (!C.isCurrent || C.available <= 0 || C.untracked + C.locked < 1) return '';
  const days = C.untracked >= 1 ? C.skipDays + C.tailDays : 0, left = C.available - C.untracked - C.locked;
  const why = [days && `${days} ימים בלי רישומים לא נספרים`, C.locked >= 1 && `${money(C.locked)} הועברו לחיסכון`].filter(Boolean).join(' · ');
  return `<div class="unalloc month-note">${ic('calendar')}<span><span>החודש: <b>${money(left)}</b> להוצאות</span><small>${why}</small></span>${days ? '<button class="btn small" id="bd-full" type="button">רשמתי הכל</button>' : ''}</div>`;
}
function savingsLine() {
  const C = monthSummary(state.settings, state.tx, nowKey());
  const g = state.settings.goals.reduce((a, x) => a + x.monthly, 0);
  return `חיסכון חודשי: <b>${money(C.savings)}</b>${state.settings.goals.length ? ` · מתוכם ליעדים ${money(g)}${g > C.savings ? ' <span class="t-bad">(יותר מהחיסכון)</span>' : ''}` : ''}`;
}
function summaries() {
  const a = $('#bd-sum'); if (a) a.innerHTML = summaryHTML();
  const b = $('#sv-line'); if (b) b.innerHTML = savingsLine();
}

export function update(el, detail) {
  if (el.contains(document.activeElement) && detail !== 'month') return summaries();
  render(el);
}

export function render(el) {
  const S = state.settings;
  const SPENT = monthSummary(S, state.tx, nowKey());
  el.innerHTML = `
  <section class="card"><div class="card-h"><h2>${ic('hand-coins')} הכנסה</h2></div>
    <div class="row2">
      <div class="field"><label for="bd-inc">משכורת רגילה (נטו)</label><input id="bd-inc" type="number" inputmode="decimal" value="${S.income || ''}" placeholder="למשל 12000"></div>
      <label class="check" style="grid-column:1/-1"><input type="checkbox" id="bd-fixed"${S.fixedSalary ? ' checked' : ''}> <span>המשכורת קבועה</span></label>
      ${S.fixedSalary ? '' : `<div class="field"><label for="bd-base">בסיס לתכנון</label><input id="bd-base" type="number" inputmode="decimal" value="${S.baseIncome || ''}" placeholder="${(() => { const b = monthSummary({ ...S, baseIncome: 0 }, state.tx, nowKey()).incomeBase; return b ? 'אוטומטי ' + fmt0(b) : 'אוטומטי'; })()}"></div>`}
      <div class="field"><label for="bd-sd">חודש התקציב מתחיל ב-</label><select id="bd-sd">${Array.from({ length: 28 }, (_, i) => `<option value="${i + 1}" ${S.startDay === i + 1 ? 'selected' : ''}>${i + 1} לחודש</option>`).join('')}</select></div>
      <div class="field" style="grid-column:1/-1"><label for="bd-bc">קנייה באשראי נספרת</label><select id="bd-bc">
        <option value="0" ${S.byCharge ? '' : 'selected'}>בחודש שבו קניתי</option>
        <option value="1" ${S.byCharge ? 'selected' : ''}>בחודש שבו האשראי יורד (תזרים)</option></select></div>
    </div>
    <div id="bd-sum">${summaryHTML()}</div>
    <div class="field carry-field"><span class="lbl" id="sv-auto-l">מה שנשאר בסוף החודש</span><div class="seg wide" role="group" aria-labelledby="sv-auto-l">
      <button type="button" data-auto="0" class="${S.carryOver ? '' : 'on'}" aria-pressed="${!S.carryOver}">מעביר לחיסכון</button><button type="button" data-auto="1" class="${S.carryOver ? 'on' : ''}" aria-pressed="${!!S.carryOver}">כסף נצבר</button></div>
      <small class="muted">${S.carryOver ? 'מצטרף לחודש הבא ומעלה את היומי' : 'מעבירים לחיסכון בלחיצה, מהמסך הראשי'}</small></div></section>

  <section class="card"><div class="card-h"><h2>${ic('calendar')} משכורת לפי חודש</h2></div>
    <div class="sal-list">${Array.from({ length: 12 }, (_, i) => shiftKey(nowKey(), -i)).map(k => { const v = monthSalary(k), w = shiftKey(k, -1); return `<div class="sal-row">
      <label for="sal-${k}">${monthName(w)}<small class="muted">משכורת ל${monthName(k).split(" ")[0]}</small></label>
      <div class="money-in xs"><span>₪</span><input id="sal-${k}" data-sal="${k}" type="text" inputmode="numeric" value="${v ? fmt0(v) : ''}" placeholder="—"></div></div>`; }).join('')}</div></section>

  <section class="card"><div class="card-h"><h2>${ic('lock')} הוצאות קבועות</h2></div>
    <div class="elist">${S.fixed.filter(f => !f.until).map(f => `<div class="erow fx">
      <div class="field"><label for="fx-n-${f.id}">שם</label><input id="fx-n-${f.id}" type="text" data-fx="${f.id}" data-k="name" value="${esc(f.name)}" placeholder="שכר דירה"></div>
      <div class="field"><label for="fx-a-${f.id}">סכום</label><input id="fx-a-${f.id}" type="number" inputmode="decimal" data-fx="${f.id}" data-k="amount" value="${f.amount || ''}"></div>
      <div class="field kw"><label for="fx-k-${f.id}">מילה לזיהוי</label><input id="fx-k-${f.id}" type="text" data-fx="${f.id}" data-k="keyword" value="${esc(f.keyword)}" placeholder="לא חובה, למשל: נטפליקס"></div>
      <button class="icon-btn del" data-del-fx="${f.id}" aria-label="מחיקת ${esc(f.name || 'הוצאה')}" type="button">${ic('trash')}</button></div>`).join('') || `<p class="muted">עוד אין הוצאות קבועות.</p>`}</div>
    <button class="btn small" id="fx-add" type="button">${ic('plus')}הוצאה קבועה</button></section>

  <section class="card"><div class="card-h"><h2>${ic('piggy')} חיסכון</h2>
      <div class="seg" role="group" aria-label="סוג החיסכון"><button type="button" data-svm="percent" class="${S.savings.mode === 'percent' ? 'on' : ''}">אחוז</button><button type="button" data-svm="fixed" class="${S.savings.mode === 'fixed' ? 'on' : ''}">סכום</button></div></div>
    <div class="field"><label for="sv-v">${S.savings.mode === 'percent' ? 'אחוז מההכנסה לחיסכון' : 'סכום לחיסכון בכל חודש (₪)'}</label><input id="sv-v" type="number" inputmode="decimal" value="${S.savings.value || ''}"></div>
    <p id="sv-line" class="sv-line">${savingsLine()}</p>
    <div class="elist">${S.goals.map(g => { const p = g.target ? Math.min(100, g.saved / g.target * 100) : 0; const months = g.monthly && g.target > g.saved ? Math.ceil((g.target - g.saved) / g.monthly) : 0; return `<div class="goal">
      <div class="erow"><div class="field"><label for="g-n-${g.id}">יעד</label><input id="g-n-${g.id}" type="text" data-g="${g.id}" data-k="name" value="${esc(g.name)}" placeholder="קרן חירום"></div>
        <div class="field"><label for="g-t-${g.id}">סכום היעד</label><input id="g-t-${g.id}" type="number" inputmode="decimal" data-g="${g.id}" data-k="target" value="${g.target || ''}"></div>
        <button class="icon-btn del" data-del-g="${g.id}" aria-label="מחיקת היעד" type="button">${ic('trash')}</button></div>
      <div class="row2"><div class="field"><label for="g-m-${g.id}">הפרשה בחודש</label><input id="g-m-${g.id}" type="number" inputmode="decimal" data-g="${g.id}" data-k="monthly" value="${g.monthly || ''}"></div>
        <div class="field"><label for="g-s-${g.id}">נצבר עד היום</label><input id="g-s-${g.id}" type="number" inputmode="decimal" data-g="${g.id}" data-k="saved" value="${g.saved || ''}"></div></div>
      <div class="gold-bar"><i style="width:${p.toFixed(1)}%"></i></div>
      <div class="goal-foot"><span class="muted">${Math.round(p)}% מהיעד${months ? ` · עוד כ-${months} חודשים` : ''}</span>
        <button class="btn small" data-dep="${g.id}" type="button" ${g.monthly ? '' : 'disabled'}>${ic('piggy')}הפקדתי ₪${fmt0(g.monthly)}</button></div></div>`; }).join('')}</div>
    <button class="btn small" id="g-add" type="button">${ic('target')}יעד חיסכון</button></section>

  <section class="card"><div class="card-h"><h2>${ic('sliders')} הקטגוריות שלי</h2></div>
    ${(() => {
      const row = c => { const sp = SPENT.byCat[c.id] || 0; return `<div class="crow nob">${catIcon(c)}
      <div class="crow-n"><input type="text" id="c-n-${c.id}" data-c="${c.id}" data-k="name" value="${esc(c.name)}" aria-label="שם הקטגוריה">
        ${sp ? `<small>${money(sp)}</small>` : ''}</div>
      ${c.id === 'other' ? '<span></span>' : `<button class="icon-btn del" data-del-c="${c.id}" aria-label="מחיקת ${esc(c.name)}" type="button">${ic('trash')}</button>`}</div>`; };
      const all = S.categories.filter(c => c.id !== 'refund').slice().sort((a, b) => (SPENT.byCat[b.id] || 0) - (SPENT.byCat[a.id] || 0));
      const used = all.filter(c => SPENT.byCat[c.id] > 0), rest = all.filter(c => !used.includes(c));
      if (!used.length || rest.length < 3) return `<div class="elist">${all.map(row).join('')}</div>`;
      return `<div class="elist">${used.map(row).join('')}</div>
        <details class="morecats"><summary>${ic('caret-down')}עוד ${rest.length} קטגוריות בלי הוצאות החודש</summary><div class="elist">${rest.map(row).join('')}</div></details>`;
    })()}
    <details class="newcat"><summary>${ic('plus')} קטגוריה חדשה</summary>
      <div class="field"><label for="nc-n">שם</label><input id="nc-n" type="text" placeholder="למשל: חיות מחמד" maxlength="40"></div>
      <div class="icon-pick" role="radiogroup" aria-label="סמל">${CAT_ICONS.map((n, i) => `<button type="button" role="radio" aria-checked="${i === CAT_ICONS.length - 1}" data-ico="${n}" class="${i === CAT_ICONS.length - 1 ? 'on' : ''}" aria-label="${ICON_NAMES[n] || 'סמל'}">${ic(n)}</button>`).join('')}</div>
      <button class="btn small primary" id="nc-add" type="button">${ic('plus')}הוספה</button></details></section>

  <details class="card explain"><summary><h2>${ic('question')} איך מחושב "אפשר להוציא היום"?</h2></summary>
    <p>הכנסה, פחות הוצאות קבועות, פחות חיסכון = <b>הפנוי להוצאות</b>. ממנו מורידים כל הוצאה משתנה שנרשמה בחודש. הוצאה שמזוהה כקבועה לא נספרת פעמיים, ותשלום חשבון האשראי מהבנק לא נספר בכלל (העסקאות עצמן כבר נספרו). קנייה שסיווגת ל"כסף שחזר" (החזרת מוצר, זיכוי) נשארת ברשימה אבל לא נספרת כהוצאה. אם בחרת "בחודש שבו האשראי יורד", קנייה באשראי נספרת בחודש של החיוב (בדרך כלל החודש הבא, או לפי "תאריך חיוב" מקובץ האקסל).</p>
    <p>כל יום מקבלים אותו סכום יומי. מה שלא הוצאת נכנס ל"חסכת", ואפשר להשתמש בו בכל יום אחר. הוצאה מעבר ליומי יורדת קודם מהחיסכון, ורק אם הוא נגמר היומי קטן מעט עד סוף החודש. כסף שהעברת לחיסכון יוצא מהיומי.</p></details>`;
  wire(el);
}

function wire(el) {
  const S = state.settings;
  // a different salary every month: typing replaces that month's salary (it never adds up).
  // Saved while typing (after a short pause) and again when leaving the field - NOT on "change": on iPhone, Safari skips
  // that event once code has re-formatted the field (the thousands comma), so the salary was never saved.
  $$('[data-sal]', el).forEach(i => {
    const k = i.dataset.sal; let last = monthSalary(k), t = null;
    const commit = quiet => {
      clearTimeout(t);
      const v = num(i.value); if (v === last) return;
      setMonthSalary(k, v); last = v; changed('settings');
      if (!quiet) { const m = monthName(shiftKey(k, -1)).split(' ')[0]; toast(`${m}: ${v ? money(v).replace(/<[^>]+>/g, '') : 'לפי מה שנכנס'}`); }
    };
    i.oninput = () => {
      const d = i.value.replace(/[^\d]/g, ''); i.value = d ? Number(d).toLocaleString('en-US') : '';
      clearTimeout(t); t = setTimeout(() => commit(true), 700);
    };
    i.onblur = () => { commit(false); const now = monthSalary(k); i.value = now ? fmt0(now) : ''; last = now; };
    i.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); i.blur(); } };
  });
  const base = $('#bd-base', el); if (base) base.oninput = e => { S.baseIncome = Math.max(0, num(e.target.value)); save(); };
  $('#bd-fixed', el).onchange = e => {
    S.fixedSalary = e.target.checked; persist(); changed('month'); render(el);
    toast(S.fixedSalary ? (S.income > 0 ? `כל חודש מתוכנן לפי ${money(S.income)}` : 'עכשיו כותבים את המשכורת הרגילה') : 'עד שהמשכורת נכנסת, החישוב לפי הערכה זהירה');
  };
  $('#bd-inc', el).oninput = e => { S.income = Math.max(0, num(e.target.value)); save(); };
  $('#bd-bc', el).onchange = e => { S.byCharge = e.target.value === '1'; persist(); changed('month'); toast(S.byCharge ? 'מעכשיו קנייה באשראי נספרת בחודש שבו הכסף יורד מהחשבון.' : 'מעכשיו קנייה נספרת בחודש שבו קנית.'); };
  $('#bd-sd', el).onchange = e => { S.startDay = +e.target.value; state.ui.curKey = budgetKeyOf(isoOf(new Date()), S.startDay); persist(); changed('month'); };
  $('#sv-v', el).oninput = e => { const v = Math.max(0, num(e.target.value)); S.savings.value = S.savings.mode === 'percent' ? Math.min(100, v) : v; save(); };
  el.onclick = e => {
    if (!e.target.closest('#bd-full')) return;
    S.fullMonth = true; persist(); changed('month'); summaries(); toast('מעכשיו כל החודש נספר');
  };
  $$('[data-auto]', el).forEach(b => b.onclick = () => {
    const on = b.dataset.auto === '1'; if (on === !!S.carryOver) return;
    S.carryOver = on; persist(); changed('settings'); render(el);
    toast(on ? 'מעכשיו מה שנשאר בסוף החודש מצטרף לחודש הבא' : 'מעכשיו מעבירים לחיסכון בלחיצה');
  });
  $$('[data-svm]', el).forEach(b => b.onclick = () => {
    const to = b.dataset.svm; if (to === S.savings.mode) return;
    const inc = monthSummary(S, state.tx, nowKey()).income, v = S.savings.value || 0;
    S.savings.value = to === 'fixed' ? Math.round(inc * v / 100) : (inc ? Math.round(v / inc * 1000) / 10 : 0);
    S.savings.mode = to; persist(); render(el);
  });
  $$('[data-fx]', el).forEach(i => i.oninput = () => { const f = S.fixed.find(x => x.id === i.dataset.fx); f[i.dataset.k] = i.dataset.k === 'amount' ? Math.max(0, num(i.value)) : i.value; save(); });
  $$('[data-g]', el).forEach(i => i.oninput = () => { const g = S.goals.find(x => x.id === i.dataset.g); g[i.dataset.k] = i.dataset.k === 'name' ? i.value : Math.max(0, num(i.value)); save(); });
  $$('[data-c]', el).forEach(i => i.oninput = () => { const c = S.categories.find(x => x.id === i.dataset.c); c[i.dataset.k] = i.value; save(); });
  // a fixed expense that already matched purchases ends this month instead of vanishing, so past months stay as they were
  $$('[data-del-fx]', el).forEach(b => armConfirm(b, () => {
    const id = b.dataset.delFx, used = state.tx.some(t => t.fixedId === id);
    S.fixed = used ? S.fixed.map(x => (x.id === id ? { ...x, until: nowKey() } : x)) : S.fixed.filter(x => x.id !== id);
    persist(); render(el);
  }));
  $$('[data-del-g]', el).forEach(b => armConfirm(b, () => { S.goals = S.goals.filter(x => x.id !== b.dataset.delG); persist(); render(el); }));
  $$('[data-del-c]', el).forEach(b => armConfirm(b, () => {
    const gone = b.dataset.delC, at = S.categories.findIndex(x => x.id === gone), cat = S.categories[at];
    const moved = state.tx.filter(t => t.category === gone).map(t => t.id), rules = Object.entries(S.rules).filter(([, v]) => v === gone);
    S.categories = S.categories.filter(x => x.id !== gone);
    state.tx.forEach(t => { if (t.category === gone) t.category = 'other'; });
    for (const [k] of rules) delete S.rules[k];
    persist(); render(el);
    toast('הקטגוריה נמחקה. הקניות שלה עברו ל"שונות".', { label: 'ביטול', fn: () => {
      S.categories.splice(at, 0, cat); const ids = new Set(moved);
      state.tx.forEach(t => { if (ids.has(t.id)) t.category = gone; });
      for (const [k, v] of rules) S.rules[k] = v;
      persist(); changed('settings');
    } });
  }, 'לחיצה נוספת למחיקה'));
  $$('[data-dep]', el).forEach(b => b.onclick = () => {
    if (b.disabled) return; b.disabled = true;
    const g = S.goals.find(x => x.id === b.dataset.dep), before = g.saved;
    g.saved = Math.round((g.saved + g.monthly) * 100) / 100; persist(); render(el);
    toast(`₪${fmt0(g.monthly)} נוספו ל"${g.name || 'היעד'}"`, { label: 'ביטול', fn: () => { g.saved = before; persist(); changed('settings'); } });
  });
  $('#fx-add', el).onclick = () => { const f = { id: uid(), name: '', amount: 0, keyword: '' }; S.fixed.push(f); persist(); render(el); $('#fx-n-' + f.id).focus(); };
  $('#g-add', el).onclick = () => { const g = { id: uid(), name: '', target: 0, monthly: 0, saved: 0 }; S.goals.push(g); persist(); render(el); $('#g-n-' + g.id).focus(); };
  let icon = CAT_ICONS[CAT_ICONS.length - 1];
  $$('[data-ico]', el).forEach(b => b.onclick = () => { icon = b.dataset.ico; $$('[data-ico]', el).forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', x === b); }); });
  $('#nc-add', el).onclick = () => {
    const name = $('#nc-n', el).value.trim(); if (!name) { toast('חסר שם'); return; }
    addCategory(name, icon); render(el); toast('הקטגוריה נוספה');
  };
}
