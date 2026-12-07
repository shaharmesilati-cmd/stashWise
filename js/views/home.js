// Home: one calm screen. The big number is what you can safely spend today.
// Below it: ONE next step, the savings goal with your streak, top categories, last purchases.
// Everything else (charts, comparisons) lives behind "ניתוח החודש".
import { state, catById, upsertTx, persist, changed, addCategory, monthSalary, setMonthSalary } from '../store.js';
import { monthSummary, shiftKey, normMerchant, dailyBank, isoOf, periodOf, budgetKeyOf } from '../calc.js';
import { $, $$, esc, ic, money, fmt0, MONTHS, openSheet, toast, shortDate } from '../util.js';
import { txRow, catIcon } from './parts.js';
import { monthInsights, needsCategory, isGenericMerchant, catBreakdown, carryMonths } from '../insights.js';
import { sameBusiness } from '../categorize.js';

const R = 52, CIRC = 2 * Math.PI * R;

export function render(el) {
  const S = state.settings, key = state.ui.curKey;
  const C = monthSummary(S, state.tx, key);
  const parts = [];
  const past = C.daysLeft === 0, future = C.elapsed === 0;


  // first run: two steps. The first one asks only for the salary, right here.
  if (!state.tx.length) {
    const done1 = S.income > 0;
    parts.push(`<section class="card welcome">
      <ol class="wsteps">
        <li class="${done1 ? 'done' : 'now'}"><button type="button" class="wstep" id="w-income"><span class="st-n">${done1 ? ic('check') : '1'}</span><span class="st-t">כמה נכנס לי בחודש</span>${done1 ? `<b class="st-v num">${money(S.income)}</b>` : ic('caret-left', 'go')}</button></li>
        <li class="${done1 ? 'now' : 'next'}"><a class="wstep" href="#add"><span class="st-n">2</span><span class="st-t">הוספת ההוצאות</span>${ic('caret-left', 'go')}</a></li>
      </ol></section>`);
    if (!done1) { el.innerHTML = parts.join(''); wireWelcome(el); return; }
  }

  if (!C.isCurrent && !C.inPeriod.length) {
    parts.push(`<section class="card empty-month">${ic('calendar', 'big')}<h2>אין נתונים ל${past ? 'חודש הזה' : 'חודש שעוד לא התחיל'}</h2>
      <p>${past ? 'אפשר להוסיף הוצאות של החודש הזה מקובץ, מצילום או ידנית.' : 'כשהחודש יתחיל, כאן יופיע כמה אפשר להוציא בכל יום.'}</p>
      ${past ? `<a class="btn small primary" href="#add">${ic('plus')}הוספת הוצאות</a>` : ''}</section>`);
    el.innerHTML = parts.join(''); return;
  }

  const B = dailyBank(S, state.tx, key);
  if (B) {
    // today: one big number. Underneath: where it comes from (daily + saved)
    const base = B.morning - (B.lockUsedToday || 0); // money moved to savings is not "used up" money
    const over = B.balance < 0, left = base > 0 ? Math.min(1, Math.max(0, B.balance) / base) : 0;
    const savedNow = savedLeft(B), monthVault = vaultMonth(S, C);
    // "כסף נצבר" (only an account that chose it): the money that came from earlier months is already inside the daily
    const carryMode = !!S.carryOver, carry = Math.round(C.carry || 0);
    const inVault = carryMode ? carry : vaultTotal(S);
    // a big overspend is not shown as a big scary minus: the big number becomes tomorrow's money
    const calmOver = over && B.tomorrow != null && -B.balance > B.daily;
    const bigV = calmOver ? Math.max(0, B.tomorrow) : Math.abs(B.balance), bigL = calmOver ? 'מחר אפשר להוציא' : over ? 'עברת היום ב-' : 'אפשר להוציא היום';
    parts.push(`<section class="hero2 ${over ? 'watch' : 'good'}">
      <button type="button" id="why" class="ring-wrap" aria-label="${bigL} ${fmt0(bigV)} שקלים. לחיצה מראה את החישוב">
        ${ringSvg(calmOver ? 0 : left)}
        <span class="ring-in"><span class="h-lbl">${bigL}</span><b class="h-big${money(bigV).length > 8 ? ' long' : ''}" data-count="${Math.round(bigV)}">${money(bigV)}</b>
          ${carryMode && carry !== 0 && !calmOver ? `<span class="h-carry ${carry < 0 ? 'neg' : ''}">${carry > 0 ? `כולל ${money(carry)} שנצבר` : `פחות ${money(-carry)} מהחודש הקודם`}</span>` : `<span class="h-why">${ic('question')}</span>`}</span>
      </button>
      <div class="h-parts">${calmOver ? `<span class="hp warn-soft">עברת היום ב-${money(-B.balance)}</span>`
        : over ? `<span class="hp">${ic('sun')}מחר ${money(B.tomorrow ?? 0)}</span>`
        // one calm line, no sums: what was saved and what went out today. The full calculation is behind the "?".
        : `${B.saved >= 1 ? `<span class="hp gold">${money(B.saved)} שחסכת</span>` : ''}${B.spentToday > 0 ? `<span class="hp">יצאו היום ${money(B.spentToday)}</span>` : ''}`}</div>
    </section>`);
    if (state.tx.length) parts.push(nextStep(S, C, key, B)); // a brand-new user already has the two steps above
    // the month and the savings, side by side
    const pool = C.available - C.locked - C.untracked; // the month's spending money (without what went to savings)
    const monthPct = pool > 0 ? Math.max(0, Math.min(1, C.remaining / pool)) : 0, timePct = C.daysLeft / C.total;
    parts.push(`<section class="duo">
      <button type="button" class="mtile month-tile" id="month-math" aria-label="נשאר עד סוף החודש ${fmt0(C.remaining)} שקלים, ${C.daysLeft} ימים. לחיצה מראה את החישוב">
        <span class="t-lbl">נשאר החודש</span><b class="t-big num">${money(C.remaining)}</b>
        <span class="t-bar" title="כסף מול זמן"><i style="width:${(monthPct * 100).toFixed(1)}%"></i><em style="inset-inline-start:${((1 - timePct) * 100).toFixed(1)}%"></em></span>
        <span class="t-sub">${C.daysLeft === 1 ? 'יום אחרון' : `${C.daysLeft} ימים`}${C.incomeSource === 'estimate' ? ' · משכורת משוערת' : ''}</span></button>
      <button type="button" class="mtile save-tile${inVault > 0 ? '' : ' empty'}" id="piggy" aria-label="${carryMode ? 'כסף נצבר' : 'בחיסכון'} ${fmt0(inVault)} שקלים">
        <span class="coins" id="piggy-anim" aria-hidden="true" data-fill="${coinFill(Math.max(0, inVault), B.base * 2).toFixed(3)}"></span>
        <span class="t-lbl">${carryMode ? 'כסף נצבר' : 'בחיסכון'}</span><b class="t-big num" id="saved-n" data-count="${Math.round(Math.abs(inVault))}">${inVault < 0 ? '−' : ''}${money(Math.abs(inVault))}</b>
        ${carryMode ? `<span class="t-sub ${carry > 0 ? 'good' : ''}">${carry > 0 ? 'בתוך היומי' : carry < 0 ? 'חריגה מהחודש הקודם' : 'עוד ריק'}</span>`
        : `<span class="t-sub ${monthVault ? 'good' : savedNow >= 10 ? 'gold' : ''}">${monthVault ? `+${money(monthVault)} החודש` : savedNow >= 10 ? `להעביר ${money(Math.floor(savedNow))}` : inVault ? '&nbsp;' : 'עוד ריק'}</span>`}</button>
    </section>`);
  } else {
    // past or future month, or the month is already over budget: the month is the story
    const left = C.available > 0 ? (C.remaining < 0 ? Math.min(1, -C.remaining / C.available) : C.remaining / C.available) : 0;
    const label = C.remaining < 0 ? 'חרגת החודש ב-' : past ? 'נשאר בסוף החודש' : future ? 'אפשר להוציא החודש' : 'נשאר עד סוף החודש';
    parts.push(`<section class="hero2 ${C.status}"><div class="ring-wrap">${ringSvg(left)}
      <span class="ring-in"><span class="h-lbl">${label}</span><b class="h-big${money(Math.abs(C.remaining)).length > 8 ? ' long' : ''}" data-count="${Math.round(Math.abs(C.remaining))}">${money(Math.abs(C.remaining))}</b></span></div></section>`);
    parts.push(monthStrip(C, key));
  }

  // one next step (with today's money it already sits under the big number)
  if (!B) parts.push(nextStep(S, C, key, null));

  // savings goal
  const g = S.goals.find(x => x.target > x.saved) || S.goals[0];
  if (g) {
    const p = g.target ? Math.min(100, g.saved / g.target * 100) : 0;
    parts.push(`<section class="card save-card">
      <div class="goal-hero"><div class="gh-top"><span class="gh-ic">${ic('piggy')}</span><div class="grow2"><b>${esc(g.name || 'יעד החיסכון')}</b><small>${money(g.saved)} מתוך ${money(g.target)}</small></div><b class="gh-pct num">${Math.round(p)}%</b></div>
        <div class="gold-bar"><i style="width:${p.toFixed(1)}%"></i></div>
        ${g.monthly ? `<button class="btn small gold" id="dep" type="button">${ic('plus')}הפקדתי ₪${fmt0(g.monthly)}</button>` : ''}</div>
    </section>`);
  }

  // where the money goes: biggest categories first
  const CB = catBreakdown(S, state.tx, key);
  const cats = CB.rows;
  if (CB.total > 0) {
    parts.push(`<section class="card spend"><div class="card-h"><h2>לאן הולך הכסף</h2><button class="link" id="all-cats" type="button">הכל (${cats.filter(r => r.sp > 0).length})</button></div>
      ${spendBar(CB)}
      <div class="sp-list">${cats.filter(r => r.sp > 0).slice(0, 5).map(r => spendRow(r, cats[0].sp, CB.isCurrent)).join('')}</div></section>`);
  }

  // last purchases
  const recent = C.inPeriod.slice().sort((a, b) => b.date.localeCompare(a.date) || b.added - a.added).slice(0, 3);
  if (recent.length) parts.push(`<section class="card"><div class="card-h"><h2>אחרונות</h2><a class="link" href="#expenses">כל התנועות</a></div><div class="tx-list">${recent.map(t => txRow(t)).join('')}</div></section>`);

  parts.push(`<button class="analysis-btn" id="analysis" type="button">${ic('sparkle')}<span><b>ניתוח החודש</b></span>${ic('caret-left')}</button>`);

  el.innerHTML = `<div class="h-brand" aria-hidden="true"><span class="logo">${ic('wallet')}</span><span>Stashwise</span></div>` + parts.join('');
  wireWelcome(el);
  wire(el, cats);
  wireBank(el, B, C);
  enter(el);
  countUp(el);
  if (state.ui.justLocked) { state.ui.justLocked = 0; requestAnimationFrame(() => flyCoins($('.h-big', el) || $('#why', el), $('#piggy', el))); }
}

const WD = ['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ש'];
const wdOf = iso => WD[new Date(iso + 'T12:00').getDay()];
const daysWord = n => (n === 1 ? 'יום אחד' : `${n} ימים`);
const vaultTotal = S => (S.locks || []).reduce((a, l) => a + l.amount, 0);
/** What is left of "saved" right now: money moved to savings today comes out of it, and so does spending beyond today's amount. */
const savedLeft = B => Math.max(0, B.saved - B.lockedToday - Math.max(0, B.spentToday - B.daily));
/** Money moved to the vault this month (it counts as saved, not as spent). */
const vaultMonth = (S, C) => (C.locks || []).reduce((a, l) => a + l.amount, 0);
const ringSvg = left => `<svg class="ring" viewBox="0 0 120 120" aria-hidden="true"><defs><linearGradient id="rg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="var(--rc1)"/><stop offset="1" stop-color="var(--rc2)"/></linearGradient></defs>
  <circle class="ring-bg" cx="60" cy="60" r="${R}"></circle>
  <circle class="ring-fg" cx="60" cy="60" r="${R}" stroke="url(#rg)" stroke-dasharray="${CIRC.toFixed(1)}" stroke-dashoffset="${(CIRC * (1 - left)).toFixed(1)}" data-off="${(CIRC * (1 - left)).toFixed(1)}"></circle></svg>`;
const buzz = ms => { try { if (navigator.vibrate) navigator.vibrate(ms); } catch { } };

/* ---------- the coin stack (Lottie animation, stored inside the app) ---------- */
// The stack grows with what was saved: a full stack = five days of the daily amount. It animates from the old height to the new one.
const COIN_END = 104; // the frame where the tallest stack has landed
const coinFill = (saved, base) => (saved <= 0 || !(base > 0) ? 0 : Math.max(0.28, Math.min(1, saved / (base * 5))));
let lottieLib = null, coinData = null;
function loadLottie() {
  if (lottieLib) return lottieLib;
  lottieLib = new Promise((res, rej) => {
    if (window.lottie) { res(window.lottie); return; }
    const sc = document.createElement('script'); sc.src = 'js/lib/lottie_light.min.js';
    sc.onload = () => (window.lottie ? res(window.lottie) : rej(new Error('lottie'))); sc.onerror = rej;
    document.head.appendChild(sc);
  });
  return lottieLib;
}
const loadCoins = () => coinData || (coinData = fetch('assets/anim/coins.json').then(r => r.json()));
/** Shows the coin stack at `fill` (0..1). With `from`, the coins stack up from that height to `fill`. */
let homeAnim = null; // the home screen's coin stack; released before a new one is drawn
async function coins(box, fill, from = null) {
  if (!box) return null;
  try {
    const [L, data] = await Promise.all([loadLottie(), loadCoins()]);
    if (!box.isConnected) return null;
    box.innerHTML = '';
    if (box.id === 'piggy-anim' && homeAnim) { try { homeAnim.destroy(); } catch { } homeAnim = null; }
    if (!(fill > 0) && from == null) { box.classList.add('static'); box.innerHTML = ic('coins'); return null; }
    const a = L.loadAnimation({ container: box, renderer: 'svg', loop: false, autoplay: false, animationData: JSON.parse(JSON.stringify(data)), rendererSettings: { preserveAspectRatio: 'xMidYMax meet' } });
    box._anim = a; box._fill = fill;
    if (box.id === 'piggy-anim') homeAnim = a;
    const to = Math.round(fill * COIN_END);
    a.addEventListener('DOMLoaded', () => {
      if (from != null && !calm() && to > from * COIN_END + 2) { a.setSpeed(1.5); a.playSegments([Math.round(from * COIN_END), to], true); }
      else a.goToAndStop(to, true);
    });
    return a;
  } catch { box.classList.add('static'); box.innerHTML = ic('coins'); return null; }
}
/** Tap: the stack rebuilds quickly from the bottom. */
const replayCoins = box => { const a = box && box._anim; if (a && !calm() && box._fill > 0) { a.setSpeed(1.8); a.playSegments([0, Math.round(box._fill * COIN_END)], true); buzz(10); } };

/** Did the saved amount grow since the person last looked? */
let seenSaved = null;
function savedGrew(B, S, C) {
  const now = Math.round(vaultTotal(S)), k = 'all'; let prev = null;
  prev = seenSaved; seenSaved = { k, v: now }; // in memory only: an amount of money is never stored unencrypted
  return { grew: !!prev && prev.k === k && now > prev.v, from: prev && prev.k === k ? prev.v : 0 };
}

function wireBank(el, B, C) {
  const why = $('#why', el); if (why && B) why.onclick = () => openWhy(B, C);
  const tile = $('#piggy', el); if (!tile || !B) return;
  const S = state.settings, box = $('#piggy-anim', tile), g = savedGrew(B, S, C);
  if (g.grew) $('#saved-n', tile).dataset.from = g.from;
  coins(box, +box.dataset.fill, g.grew ? coinFill(g.from, B.base * 2) : null);
  tile.onclick = () => { replayCoins(box); setTimeout(() => (S.carryOver ? openCarry(B, C) : openVault(B, C)), calm() ? 0 : 450); };
}

/** "How is today's number calculated?" - the sum as a picture, the last days, and a what-if slider. */
function openWhy(B, C) {
  const row = (label, val, cls = '') => `<div class="eq ${cls}"><span>${label}</span><b class="num">${val}</b></div>`;
  const days = B.days.slice(-7), top = Math.max(...days.map(d => Math.max(d.allow, d.spent)), 1);
  const max = Math.max(50, Math.ceil(Math.max(B.balance, B.daily) * 1.5 / 10) * 10);
  /** Tomorrow if I spend `v` more today: what is left is saved; going over first uses saved, then lowers the daily amount. */
  const tomorrowIf = v => { const left = B.balance - v; return left >= 0 ? B.daily + left : (B.daysLeft > 1 ? B.daily + left / (B.daysLeft - 1) : 0); };
  openSheet('איך המספר מחושב', `<div class="eqs">
      ${row('היומי שלך', money(B.daily))}${B.saved >= 1 ? row('חסכת מימים קודמים', '+' + money(B.saved), 'plus') : ''}
      ${B.spentToday ? row('הוצאת היום', '-' + money(B.spentToday, 'auto'), 'minus') : ''}${B.lockedToday ? row('העברת לחיסכון', '-' + money(B.lockedToday), 'minus') : ''}
      ${row(B.balance >= 0 ? 'אפשר להוציא היום' : 'עברת היום ב-', money(Math.abs(B.balance)), 'total')}</div>
    <p class="why-note good">${ic('coins')}מה שלא יוצא היום עובר למחר.</p>
    <p class="why-note soft">${ic('hand-coins')}${C.incomeBase ? `משכורת לתכנון ${money(C.income)} · בכרית ${money(C.cushion || 0)}` : `לפי ${C.incomeSource === 'actual' ? 'המשכורת שנכנסה' : C.incomeSource === 'estimate' ? 'משכורת משוערת' : 'המשכורת הרגילה'}: ${money(C.income)}`}</p>
    ${C.carry ? `<p class="why-note ${C.carry > 0 ? 'good' : ''}">${ic('coins')}${C.carry > 0 ? `כולל ${money(C.carry)} שנצבר מחודשים קודמים.` : `פחות ${money(-C.carry)} שחרגו בחודש הקודם.`}</p>` : ''}
    ${C.untracked > 0 ? `<p class="why-note soft">${ic('calendar')}החודש הראשון נספר מהיום שבו התחלת לרשום.</p>` : ''}
    ${B.daily < B.base - 0.5 ? `<p class="why-note">${ic('info')}הוצאת יותר ממה שחסכת, אז היומי ירד מ-${money(B.base)} ל-${money(B.daily)} עד סוף החודש.</p>` : ''}
    <div class="bk-days">${days.map((d, i) => {
      const today = i === days.length - 1, cls = !d.spent ? 'zero' : d.left >= 0 ? 'under' : 'over';
      return `<button type="button" class="bk-day ${cls}${today ? ' is-today' : ''}" data-day="${d.iso}" aria-label="יום ${wdOf(d.iso)} ${shortDate(d.iso)}: יצאו ${fmt0(d.spent)} מתוך ${fmt0(d.allow)} שקלים">
        <span class="bk-col"><i style="--h:${Math.max(6, Math.min(100, d.spent / top * 100)).toFixed(0)}%;--i:${i}"></i><em style="bottom:${Math.min(100, d.allow / top * 100).toFixed(0)}%"></em></span>
        <small>${today ? 'היום' : wdOf(d.iso) + "'"}</small></button>`; }).join('')}</div>
    <p class="bk-info" id="bk-info" aria-live="polite">עמודה = כמה יצא · קו = כמה היה אפשר</p>
    ${B.tomorrow != null ? `<div class="bk-sim"><label for="bk-range">ואם אוציא היום ${B.spentToday ? 'עוד ' : ''}<b id="bk-x" class="num">₪0</b>?</label>
      <input type="range" id="bk-range" min="0" max="${max}" step="5" value="0" style="--f:0%">
      <p id="bk-out" class="bk-out"></p></div>` : ''}`, sh => {
    const info = $('#bk-info', sh);
    sh.querySelectorAll('[data-day]').forEach(b => b.onclick = () => {
      const d = B.days.find(x => x.iso === b.dataset.day); if (!d) return;
      sh.querySelectorAll('.bk-day').forEach(x => x.classList.toggle('sel', x === b));
      info.innerHTML = `<b>${b.classList.contains('is-today') ? 'היום' : `יום ${wdOf(d.iso)}' ${shortDate(d.iso)}`}</b> · יצאו ${money(d.spent, 'auto')} מתוך ${money(d.allow)}${d.left > 0 && !b.classList.contains('is-today') ? ` · ${money(d.left)} נחסכו` : ''}`;
    });
    const r = $('#bk-range', sh); if (!r) return;
    const out = $('#bk-out', sh), x = $('#bk-x', sh);
    const show = () => {
      const v = +r.value, today = B.balance - v, tom = tomorrowIf(v);
      r.style.setProperty('--f', (v / +r.max * 100).toFixed(1) + '%');
      x.textContent = '₪' + fmt0(v);
      out.className = 'bk-out ' + (v === 0 ? 'good' : today < 0 ? 'warn' : '');
      out.innerHTML = `<span><small>היום נשאר</small><b class="num">${today >= 0 ? money(today) : '-' + money(-today)}</b></span><span><small>מחר</small><b class="num">${money(Math.max(0, tom))}</b></span>`;
    };
    r.oninput = show; show();
  });
}

/** "כסף נצבר": how much came from earlier months, what each month added or took, and that it is inside the daily. */
function openCarry(B, C) {
  const S = state.settings, carry = Math.round(C.carry || 0), months = carryMonths(S, state.tx, state.ui.curKey);
  const row = (label, v) => `<div class="aside-row"><span>${label}</span><b class="num ${v < 0 ? 't-bad' : ''}">${v < 0 ? '−' : '+'}${money(Math.abs(v))}</b></div>`;
  openSheet('כסף נצבר', `<div class="vault-big"><span class="coins big" id="vs-coins" aria-hidden="true"></span><div><small class="muted">${carry < 0 ? 'חריגה מחודשים קודמים' : 'נצבר מחודשים קודמים'}</small><b class="num">${carry < 0 ? '−' : ''}${money(Math.abs(carry))}</b></div></div>
    ${months.length ? `<div class="aside-rows">${months.map(m => row(monthLabel(m.key), m.own)).join('')}</div>` : ''}
    <p class="hint">${ic('info')} מה שנשאר בסוף כל חודש מצטרף לחודש הבא ונכנס ליומי. אפשר לשנות בתקציב.</p>`, sh => { coins($('#vs-coins', sh), coinFill(Math.max(0, carry), B ? B.base * 2 : 1), 0); });
}

/** Savings: what was saved this month, how much more is possible, and moving it to real savings. */
function openVault(B, C) {
  const S = state.settings, total = vaultTotal(S), savedNow = B ? savedLeft(B) : 0, can = Math.floor(savedNow);
  const month = (C ? vaultMonth(S, C) : 0) + savedNow;
  // what the month can still end with: if every day from now is like the average day so far, and if no more is spent
  const pace = C && C.elapsed > 0 ? Math.max(0, C.projectedEnd) : 0, best = B ? Math.max(0, B.remaining) : 0;
  openSheet('החיסכון שלי', `<div class="vault-big"><span class="coins big" id="vs-coins" aria-hidden="true"></span><div><small class="muted">בחיסכון</small><b class="num">${money(total)}</b></div></div>
    ${B && B.tomorrow != null && C && C.elapsed - C.skipDays >= 5 ? `<div class="more-save">
      <div class="ms-row"><span>${ic('trend-up')}בקצב שלך, בסוף החודש</span><b class="num">${money(pace + (C ? vaultMonth(S, C) : 0))}</b></div>
      <div class="ms-row"><span>${ic('sparkle')}בלי הוצאות נוספות</span><b class="num">${money(best + (C ? vaultMonth(S, C) : 0))}</b></div>
      <div class="ms-row soft"><span>ליום בלי הוצאות</span><b class="num">+${money(B.daily)}</b></div></div>` : ''}
    ${can >= 10 ? `<button class="btn gold wide" id="vs-lock" type="button">${ic('lock-key')}להעביר ${money(can)} לחיסכון</button>
      <p class="hint">הכסף יוצא מהיומי. כדאי להעביר אותו גם בבנק.</p>` : ''}
    <button class="btn wide ghost" id="vs-carry" type="button">${ic('coins')}שמה שנשאר יצטבר לחודש הבא</button>
    ${(S.locks || []).length ? `<div class="vl-list">${S.locks.slice(-4).reverse().map(l => `<div class="vl-row"><span>${shortDate(l.date)}</span><b class="num">₪${fmt0(l.amount)}</b><button class="btn small ghost" type="button" data-unlock="${esc(l.id)}">${budgetKeyOf(l.date, S.startDay || 1) === state.ui.curKey ? 'החזרה ליומי' : 'ביטול'}</button></div>`).join('')}</div>` : ''}`, (sh, close) => {
    coins($('#vs-coins', sh), coinFill(total, B ? B.base * 2 : 1), 0);
    $('#vs-carry', sh).onclick = () => { S.carryOver = true; persist(); close(); changed('settings'); toast('מעכשיו מה שנשאר בסוף החודש מצטרף לחודש הבא'); };
    const lk = $('#vs-lock', sh);
    if (lk) lk.onclick = () => {
      const id = 'l' + Date.now().toString(36);
      lk.disabled = true; celebrate(lk);
      setTimeout(() => { close(); moveToSavings(can); }, calm() ? 0 : 260);
    };
    sh.querySelectorAll('[data-unlock]').forEach(b => b.onclick = () => {
      const l = S.locks.find(x => x.id === b.dataset.unlock); if (!l) return;
      const k = budgetKeyOf(l.date, S.startDay || 1), mine = k === state.ui.curKey;
      S.locks = S.locks.filter(x => x.id !== l.id);
      if (!mine && S.closed === k) S.closed = ''; // the month-end card of that month can show again
      persist(); close(); changed('settings'); toast(mine ? 'הוחזר ליומי' : 'בוטל');
    });
  });
}

/** One bar made of all the categories, in their colors: the whole month at a glance. */
function spendBar(CB) {
  const top = CB.rows.filter(r => r.sp > 0), main = top.slice(0, 6), rest = top.slice(6).reduce((a, r) => a + r.sp, 0);
  return `<div class="sp-bar" role="img" aria-label="חלוקת ההוצאות לפי קטגוריה">${main.map((r, i) => `<i style="width:${(r.sp / CB.total * 100).toFixed(2)}%;background:${r.c.color};--i:${i}"></i>`).join('')}${rest > 0 ? `<i style="width:${(rest / CB.total * 100).toFixed(2)}%;background:#D5DCE6;--i:6"></i>` : ''}</div>`;
}
/** Change vs the same point last month: up in soft orange, down in green. Small changes are not shown. */
const hasPast = () => { const k = state.ui.curKey; return state.tx.some(t => t.date && t.date < k + '-01'); };
function deltaChip(r) {
  if (!r.prev) return r.sp > 0 && hasPast() ? '<span class="dl new">חדש</span>' : '';
  if (Math.abs(r.delta) < Math.max(20, r.prev * 0.08)) return '<span class="dl same">כמו קודם</span>';
  return `<span class="dl ${r.delta > 0 ? 'up' : 'down'}">${ic(r.delta > 0 ? 'arrow-up' : 'arrow-down')}${money(Math.abs(r.delta))}</span>`;
}
function spendRow(r, max, cur, full = false) {
  return `<button type="button" class="sp-row" data-catd="${esc(r.c.id)}">${catIcon(r.c)}
    <span class="sp-mid"><span class="sp-top"><b class="sp-n">${esc(r.c.name)}</b><b class="sp-v num">${money(r.sp)}</b></span>
      <span class="sp-line"><i style="width:${max > 0 ? Math.max(2, r.sp / max * 100).toFixed(1) : 0}%;background:${r.c.color}"></i></span>
      <span class="sp-meta"><span>${Math.round(r.share * 100)}%${full && r.count ? ` · ${r.count === 1 ? "קנייה אחת" : r.count + " קניות"}` : ""}${full && r.avg ? ` · ממוצע ${money(r.avg)}` : ''}</span>${deltaChip(r)}</span></span></button>`;
}
function openAllCats() {
  const S = state.settings, key = state.ui.curKey, CB = catBreakdown(S, state.tx, key), max = CB.rows[0] ? CB.rows[0].sp : 0;
  openSheet('לאן הולך הכסף', `<div class="sp-head"><b class="num">${money(CB.total)}</b><small class="muted">הוצאות משתנות · ${monthLabel(key)}</small></div>
    ${spendBar(CB)}
    <div class="sp-list">${CB.rows.map(r => spendRow(r, max, CB.isCurrent, true)).join('')}</div>
    ${CB.fixed ? `<div class="sp-fixed"><span>${ic('calendar')}הוצאות קבועות</span><b class="num">${money(CB.fixed)}</b></div>` : ''}
    <p class="hint">${CB.isCurrent ? 'החצים: מול אותה נקודה בחודש שעבר.' : 'החצים: מול החודש שלפניו.'}</p>`, (sh, close) => {
    $$('[data-catd]', sh).forEach(b => b.onclick = () => { close(); setTimeout(() => openCategory(b.dataset.catd), 220); });
  });
}
const monthLabel = k => `${MONTHS[+k.slice(5) - 1]} ${k.slice(0, 4)}`;

/** The salary, asked in one field. */
/** The salary of one month, typed in one field. Replaces what was typed before for that month. */
function openSalary(key) {
  const cur = monthSalary(key);
  openSheet(`משכורת ${monthLabel(shiftKey(key, -1)).split(' ')[0]} · ל${monthLabel(key).split(' ')[0]}`, `<div class="money-in"><span>₪</span><input id="sal-in" type="text" inputmode="numeric" value="${cur ? fmt0(cur) : ''}" aria-label="המשכורת של החודש, נטו" placeholder="${fmt0(state.settings.income || 0)}"></div>
    <button class="btn primary wide" id="sal-ok" type="button">${ic('check')}שמירה</button>`, (sh, close) => {
    const inp = $('#sal-in', sh); setTimeout(() => inp.focus(), 250);
    inp.oninput = () => { const d = inp.value.replace(/[^\d]/g, ''); inp.value = d ? Number(d).toLocaleString('en-US') : ''; };
    const ok = () => {
      const v = Math.round(parseFloat(inp.value.replace(/[^\d.]/g, '')));
      if (!(v > 0)) { inp.classList.remove('shake'); void inp.offsetWidth; inp.classList.add('shake'); inp.focus(); return; }
      setMonthSalary(key, v); close(); changed('settings'); toast(`משכורת ${monthLabel(shiftKey(key, -1)).split(' ')[0]}: ${money(v).replace(/<[^>]+>/g, '')}`);
    };
    $('#sal-ok', sh).onclick = ok; inp.onkeydown = e => { if (e.key === 'Enter') ok(); };
  });
}
function wireWelcome(el) {
  const b = $('#w-income', el); if (!b) return;
  b.onclick = () => openSheet('כמה נכנס לי בחודש', `<div class="money-in"><span>₪</span><input id="w-inc" type="text" inputmode="numeric" pattern="[0-9]*" value="${state.settings.income || ''}" aria-label="המשכורת בחודש, נטו" placeholder="0"></div>
    <button class="btn primary wide" id="w-ok" type="button">${ic('check')}שמירה</button>`, (sh, close) => {
    const inp = $('#w-inc', sh); setTimeout(() => inp.focus(), 250);
    const ok = () => { const v = Math.round(parseFloat(inp.value.replace(/[^\d.]/g, ''))); if (!(v > 0)) { inp.focus(); inp.classList.add('shake'); setTimeout(() => inp.classList.remove('shake'), 400); return; } state.settings.income = v; persist(); close(); changed('settings'); };
    $('#w-ok', sh).onclick = ok; inp.onkeydown = e => { if (e.key === 'Enter') ok(); };
    inp.oninput = () => { const d = inp.value.replace(/[^\d]/g, ''); inp.value = d ? Number(d).toLocaleString('en-US') : ''; };
  });
}

function nextStep(S, C, key, B) {
  const pend = needsCategory(S, state.tx, key);
  if (pend.length) {
    const t = pend[0];
    const usage = {};
    for (const x of state.tx) if (x.kind === 'expense' && x.category && x.category !== 'other') usage[x.category] = (usage[x.category] || 0) + 1;
    const quick = S.categories.filter(c => c.id !== 'other').sort((a, b) => (usage[b.id] || 0) - (usage[a.id] || 0)).slice(0, 5);
    return `<section class="card next ask" data-ib="${esc(t.id)}">
      <div class="nx-h"><span class="nx-ic">${ic('sparkle')}</span><b>לאן זה שייך?</b><span class="nx-count">${pend.length > 1 ? `1 מתוך ${pend.length}` : ''}</span></div>
      <div class="ib-top"><b><bdi>${esc(t.merchant)}</bdi></b><b>${money(t.amount, 'auto')}</b></div>
      <div class="ib-meta">${shortDate(t.date)}${t.time ? ' · ' + esc(t.time) : ''}${t.place ? ' · ' + esc(t.place) : ''} · <a href="https://www.google.com/search?q=${encodeURIComponent(t.merchant)}" target="_blank" rel="noopener noreferrer">מה זה?</a></div>
      <div class="chips">${quick.map(c => `<button type="button" class="qchip" data-cat="${esc(c.id)}" style="--c:${c.color}">${ic(c.icon)}${esc(c.name)}</button>`).join('')}
        <button type="button" class="qchip more" data-more="1">${ic('dots')}כל הקטגוריות</button><button type="button" class="qchip keep" data-keep="1">אחר כך</button></div></section>`;
  }
  if (C.isCurrent && C.gapDays >= 3)
    return `<a class="card next addx" href="#add"><div class="nx-h"><span class="nx-ic">${ic('plus')}</span><b>הוספת ההוצאות</b>${ic('caret-left', 'go')}</div></a>`;
  if (C.isCurrent && C.remaining < 0) {
    const top = catBreakdown(S, state.tx, key).rows.find(r => r.sp > 0);
    if (top) return `<button type="button" class="card next overc" data-catd="${esc(top.c.id)}"><div class="nx-h">${catIcon(top.c)}<b>${esc(top.c.name)}</b><b class="num">${money(top.sp)}</b>${ic('caret-left', 'go')}</div></button>`;
  }
  // the first days of a month: how the last one ended, and one tap to put what was left aside
  const P = !S.carryOver && C.isCurrent && C.elapsed <= 3 && S.closed !== shiftKey(key, -1) ? monthSummary(S, state.tx, shiftKey(key, -1)) : null;
  const justMoved = Date.now() - (state.ui.movedAt || 0) < 4000;
  if (P && P.inPeriod.length && P.remaining >= 10 && !justMoved)
    return `<section class="card next monthend"><div class="nx-h"><span class="nx-ic">${ic('coins')}</span><b>${monthLabel(shiftKey(key, -1)).split(' ')[0]} נגמר עם ${money(P.remaining)}</b></div>
      <div class="btn-row"><button class="btn small gold" type="button" data-close-month="${Math.floor(P.remaining)}">${ic('lock-key')}להעביר לחיסכון</button><button class="btn small ghost" type="button" data-close-month="0">לא עכשיו</button></div></section>`;
  // evening: what is left of today can go to savings in one tap
  if (!S.carryOver && B && C.isCurrent && new Date().getHours() >= 20 && B.balance >= 10 && !justMoved)
    return `<section class="card next evening"><div class="nx-h"><span class="nx-ic">${ic('piggy')}</span><b>נשארו היום ${money(B.balance)}</b></div>
      <button class="btn small gold" type="button" data-close-day="${Math.round(B.balance)}">${ic('lock-key')}להעביר לחיסכון</button></section>`;
  const hasSlip = C.incomeSource === 'actual'; // the salary of this month already came in (slip or bank)
  const newUser = !state.tx.some(t => t.date && t.date < isoOf(C.start)); // first month: no reminders yet
  // a past month without its salary: one tap to type it (every month can have a different salary)
  if (!C.isCurrent && C.elapsed > 0 && !hasSlip && C.inPeriod.length && key >= shiftKey(budgetKeyOf(isoOf(new Date()), S.startDay || 1), -2))
    return `<section class="card next slip"><div class="nx-h"><span class="nx-ic">${ic('hand-coins')}</span><b>חסרה המשכורת של ${monthLabel(shiftKey(key, -1)).split(' ')[0]}</b></div>
      <div class="btn-row"><button class="btn small gold" type="button" data-salary="${key}">${ic('pencil')}הזנת משכורת</button></div></section>`;
  if (C.isCurrent && !hasSlip && !newUser && new Date().getDate() >= 5)
    return `<section class="card next slip"><div class="nx-h"><span class="nx-ic">${ic('hand-coins')}</span><b>נכנסה המשכורת?</b></div><div class="btn-row"><button class="btn small gold" type="button" data-salary="${key}">${ic('pencil')}הזנה</button><a class="btn small" href="#add" data-go="payslip">${ic('scan')}תלוש</a></div></section>`;
  const days = S.lastBackup ? (Date.now() - S.lastBackup) / 86400000 : Infinity;
  const since = state.tx.length ? (Date.now() - Math.min(...state.tx.map(t => t.added || Date.now()))) / 86400000 : 0;
  if (days >= 7 && (state.tx.length >= 30 || (state.tx.length >= 5 && since >= 7)))
    return `<section class="card next backup"><div class="nx-h"><span class="nx-ic">${ic('shield')}</span><b>${S.lastBackup ? `עברו ${Math.floor(days)} ימים מהגיבוי האחרון` : 'עוד לא גיבית'}</b></div>
      <a class="btn small" href="#more">${ic('download')}לגבות עכשיו</a></section>`;
  const I = monthInsights(S, state.tx, key);
  const good = B && B.balance < 0 ? null : I.list.find(x => x.tone === 'good' || x.tone === 'tip'); // never upbeat on a bad day
  if (good) return `<section class="card next goodc"><div class="nx-h"><span class="nx-ic">${ic(good.icon)}</span><b>${good.tone === 'tip' ? 'רעיון לחיסכון' : 'יפה מאוד'}</b></div><p>${esc(good.text)}</p></section>`;
  return '';
}

function classify(id, catId, skipped = false) {
  const t = state.tx.find(x => x.id === id); if (!t) return;
  const generic = isGenericMerchant(t.merchant);
  const n = normMerchant(t.merchant);
  // "כסף שחזר" is about this one purchase - never spread to other purchases or learned for the shop
  const one = generic || catId === 'refund';
  const list = one ? [t] : state.tx.filter(x => x.kind === 'expense' && (x.id === t.id || ((x.category || 'other') === 'other' && !x.confirmed && sameBusiness(x.merchant, t.merchant))));
  if (!one && catId !== 'other') { state.settings.rules[n] = catId; persist(); }
  upsertTx(list.map(x => ({ ...x, category: catId, confirmed: true })));
  changed();
  toast(skipped ? 'נשאר בשונות' : catId === 'other' ? 'סווג ל"שונות"' : catId === 'refund' ? `סומן ככסף שחזר. ₪${fmt0(t.amount)} לא נספרים יותר כהוצאה.` : `סווג ל"${catById(catId).name}"${list.length > 1 ? ` (${list.length} קניות)` : ''}${generic ? '' : ' · נלמד לפעם הבאה'}`);
}

function wire(el, cats) {
  const ask = $('.next.ask', el);
  if (ask) {
    const id = ask.dataset.ib;
    ask.querySelectorAll('[data-cat]').forEach(b => b.onclick = () => classify(id, b.dataset.cat));
    ask.querySelector('[data-keep]').onclick = () => classify(id, 'other', true);
    ask.querySelector('[data-more]').onclick = () => {
      openSheet('בחירת קטגוריה', `<div class="chips big">${state.settings.categories.map(c => `<button type="button" class="qchip" data-c="${esc(c.id)}" style="--c:${c.color}">${ic(c.icon)}${esc(c.name)}</button>`).join('')}<button type="button" class="qchip new" data-new style="--c:#3D7BFA">${ic('plus')}קטגוריה חדשה</button></div>
        <div class="nc-inline" hidden><input type="text" maxlength="40" placeholder="שם הקטגוריה, למשל: כרטיס נטען" aria-label="שם הקטגוריה החדשה"><button class="btn small primary" type="button" data-nc-ok>הוספה וסיווג</button></div>`, (sh, close) => {
        sh.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { close(); classify(id, b.dataset.c); });
        const box = sh.querySelector('.nc-inline'), inp = box.querySelector('input');
        sh.querySelector('[data-new]').onclick = () => { box.hidden = false; inp.focus(); };
        const add = () => { const nid = addCategory(inp.value); if (!nid) { inp.focus(); return; } close(); classify(id, nid); };
        box.querySelector('[data-nc-ok]').onclick = add; inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); add(); } };
      });
    };
  }
  const bindCats = root => $$('[data-catd]', root).forEach(r => {
    const open = () => openCategory(r.dataset.catd);
    r.onclick = open; r.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } };
  });
  bindCats(el);
  const all = $('#all-cats', el);
  if (all) all.onclick = () => openAllCats();
  const cd = $('[data-close-day]', el);
  if (cd) cd.onclick = () => { if (cd.disabled) return; cd.disabled = true; celebrate(cd); moveToSavings(+cd.dataset.closeDay); };
  $$('[data-close-month]', el).forEach(b => b.onclick = () => {
    if (b.disabled) return; $$('[data-close-month]', el).forEach(x => { x.disabled = true; });
    const S = state.settings, prev = shiftKey(state.ui.curKey, -1), amt = +b.dataset.closeMonth, was = S.closed;
    S.closed = prev; persist();
    if (amt > 0) moveToSavings(amt, isoOf(periodOf(prev, S.startDay || 1).end), () => { S.closed = was; });
    else changed('settings');
  });
  $$('[data-salary]', el).forEach(b => b.onclick = () => openSalary(b.dataset.salary));
  const go = $('[data-go="payslip"]', el);
  if (go) go.onclick = () => { state.ui.addMode = 'payslip'; };
  const dep = $('#dep', el);
  if (dep) dep.onclick = () => {
    if (dep.disabled) return; dep.disabled = true; // one tap = one deposit
    const g = state.settings.goals.find(x => x.target > x.saved) || state.settings.goals[0];
    const before = g.saved;
    g.saved = Math.round((g.saved + g.monthly) * 100) / 100; persist();
    if (!calm()) buzz(30);
    celebrate(dep);
    toast(g.target && g.saved >= g.target ? `הגעת ליעד "${g.name || 'היעד'}"` : `₪${fmt0(g.monthly)} נוספו ל"${g.name || 'היעד'}"`,
      { label: 'ביטול', fn: () => { g.saved = before; persist(); changed('settings'); } });
    setTimeout(changed, 650);
  };
  $('#analysis', el).onclick = openAnalysis;
  const asideBtn = $('#ms-aside', el); if (asideBtn) asideBtn.onclick = openAside;
  const mm = $('#month-math', el); if (mm) mm.onclick = openAside;
}

/**
 * The month at a glance: what came in (tap to set the salary), what is set aside (fixed + saving), what was spent, what is left.
 * The four numbers add up: in - set aside - spent = left.
 */
/** The label says only what is really in the number (no "חיסכון" when nothing is saved). */
function asideLabel(C) {
  const p = [C.fixedTotal > 0 && 'קבוע', (C.savings > 0 || C.locked > 0) && 'חיסכון'].filter(Boolean);
  if (C.untracked > 0) return p.length ? 'בצד' : 'לפני שהתחלת';
  return p.length ? p.join('+') : 'קבוע+חיסכון';
}
/** How much money there really is this month: one column, top to bottom, ending in what is left. */
function openAside() {
  const S = state.settings, C = monthSummary(S, state.tx, state.ui.curKey), carry = C.carry || 0;
  const rows = [
    [C.incomeSource === 'estimate' ? 'משכורת (משוערת)' : 'נכנס', C.income, true],
    [carry < 0 ? 'חריגה מהחודש הקודם' : 'כסף נצבר', carry],
    ['הוצאות קבועות', -C.fixedTotal], ['חיסכון חודשי', -C.savings], ['הועבר לחיסכון', -C.locked],
    ['ימים בלי רישומים', -C.untracked], ['הוצאות החודש', -C.spent, true],
  ].filter(r => r[2] || Math.abs(r[1]) >= 1);
  const line = ([l, v]) => `<div class="aside-row"><span>${l}</span><b class="num">${v < 0 ? '−' : ''}${money(Math.abs(v))}</b></div>`;
  openSheet('כמה כסף יש החודש', `<div class="aside-rows">${rows.map(line).join('')}
      <div class="aside-row total ${C.remaining < 0 ? 'bad' : ''}"><span>${C.remaining < 0 ? 'חריגה' : 'נשאר'}</span><b class="num">${money(Math.abs(C.remaining))}</b></div></div>
    ${C.isCurrent && C.daysLeft > 0 && C.remaining > 0 ? `<p class="muted am-day">${money(C.remaining / C.daysLeft)} ליום, ל-${C.daysLeft} הימים שנשארו</p>` : ''}
    ${C.untracked >= 1 ? `<p class="hint">${ic('calendar')} ימים בחודש הראשון שאין עליהם רישומים לא נספרים. רשמת הכל? אפשר לספור את כל החודש.</p>
      <button class="btn wide primary" id="as-full" type="button">${ic('check')}רשמתי הכל</button>` : ''}
    <a class="btn wide" href="#budget">${ic('sliders')}לשינוי בתקציב</a>`, (sh, close) => {
    sh.querySelector('a').onclick = () => close();
    const f = $('#as-full', sh); if (f) f.onclick = () => { S.fullMonth = true; persist(); close(); changed('month'); toast('מעכשיו כל החודש נספר'); };
  });
}
function monthStrip(C, key) {
  const aside = C.fixedTotal + C.savings + C.locked + C.untracked, over = C.remaining < 0;
  const guess = C.incomeSource !== 'actual' && C.incomeSource !== 'fixed';
  return `<section class="mstrip" aria-label="החודש במספרים">
    <button type="button" class="ms-cell" data-salary="${key}"><small>${C.carry ? 'נכנס+נצבר' : 'נכנס'}</small><b class="num">${money(C.income + (C.carry || 0))}</b>${guess ? '<em>משוער</em>' : ''}</button>
    <button type="button" class="ms-cell" id="ms-aside"><small>${asideLabel(C)}</small><b class="num">${money(aside)}</b></button>
    <div class="ms-cell"><small>הוצאות</small><b class="num">${money(C.spent)}</b></div>
    <div class="ms-cell ${over ? 'over' : 'left'}"><small>${over ? 'חריגה' : 'נשאר'}</small><b class="num">${money(Math.abs(C.remaining))}</b></div>
  </section>`;
}
/** Moves money to savings (a record only - the bank is not touched), then the coins fly into the jar. */
function moveToSavings(amount, date = isoOf(new Date()), onUndo = null) {
  const S = state.settings; if (!(amount > 0)) return;
  const id = 'l' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  S.locks.push({ id, date, amount }); persist();
  if (!calm()) buzz([12, 40, 18]);
  state.ui.justLocked = amount;
  state.ui.movedAt = Date.now(); // right after a move, no other "move" card takes the same spot (a second tap would hit it)
  changed('settings');
  toast(`₪${fmt0(amount)} בחיסכון`, { label: 'ביטול', fn: () => { S.locks = S.locks.filter(l => l.id !== id); onUndo && onUndo(); persist(); changed('settings'); } });
}
/** Gold coins fly from the big number into the savings jar, which answers with a small bounce and a few sparks. */
function flyCoins(from, to) {
  if (!from || !to || calm() || !document.body.animate) return;
  const a = from.getBoundingClientRect(), b = to.getBoundingClientRect();
  const layer = document.createElement('div'); layer.className = 'fly-layer'; layer.setAttribute('aria-hidden', 'true');
  document.body.append(layer);
  const n = 7, dur = 640, gap = 45, r = () => Math.random() - 0.5;
  for (let i = 0; i < n; i++) {
    const c = document.createElement('span'); c.className = 'fly-coin'; c.textContent = '₪'; layer.append(c);
    const x0 = a.left + a.width / 2 + r() * 50, y0 = a.top + a.height / 2 + r() * 20;
    const x1 = b.left + b.width / 2 + r() * 24, y1 = b.top + b.height * 0.42;
    const mx = (x0 + x1) / 2 + r() * 90, my = Math.min(y0, y1) - 50 - Math.random() * 50;
    c.animate([
      { transform: `translate(${x0}px,${y0}px) scale(.5)`, opacity: 0 },
      { transform: `translate(${x0}px,${y0 - 14}px) scale(1.05)`, opacity: 1, offset: 0.14 },
      { transform: `translate(${mx}px,${my}px) scale(1) rotate(160deg)`, offset: 0.55 },
      { transform: `translate(${x1}px,${y1}px) scale(.75) rotate(340deg)`, opacity: 1, offset: 0.9 },
      { transform: `translate(${x1}px,${y1 + 6}px) scale(.4) rotate(360deg)`, opacity: 0 },
    ], { duration: dur, delay: i * gap, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'both' });
  }
  const land = dur + (n - 1) * gap - 120;
  setTimeout(() => {
    to.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.06)' }, { transform: 'scale(.98)' }, { transform: 'scale(1)' }], { duration: 380, easing: 'cubic-bezier(.34,1.56,.64,1)' });
    const cx = b.left + b.width / 2, cy = b.top + b.height * 0.4, colors = ['#F6B829', '#FFD866', '#22B573', '#FF8A4C'];
    for (let i = 0; i < 12; i++) {
      const p = document.createElement('i'); p.className = 'spark'; p.style.background = colors[i % colors.length]; layer.append(p);
      const ang = (i / 12) * Math.PI * 2 + r(), dist = 34 + Math.random() * 26;
      p.animate([{ transform: `translate(${cx}px,${cy}px) scale(1)`, opacity: 1 },
        { transform: `translate(${cx + Math.cos(ang) * dist}px,${cy + Math.sin(ang) * dist}px) scale(.3) rotate(200deg)`, opacity: 0 }],
        { duration: 520, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'forwards' });
    }
  }, land);
  setTimeout(() => layer.remove(), land + 700);
}

/* motion helpers (all respect reduced motion) */
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** A small, soft "well done" pulse on the element that was tapped. */
function celebrate(el) { if (!el || calm() || !el.animate) return; el.animate([{ transform: 'scale(1)' }, { transform: 'scale(.94)' }, { transform: 'scale(1.04)' }, { transform: 'scale(1)' }], { duration: 420, easing: 'cubic-bezier(.34,1.56,.64,1)' }); buzz(15); }
/** Soft entrance when you arrive at the screen (not on every small update). */
let entering = true;
addEventListener('hashchange', () => { entering = true; });
function enter(el) {
  const ring = $('.ring-fg', el);
  if (!entering || calm()) return;
  entering = false;
  el.classList.remove('enter'); void el.offsetWidth; el.classList.add('enter');
  if (ring) { const off = ring.dataset.off; ring.style.transition = 'none'; ring.setAttribute('stroke-dashoffset', CIRC.toFixed(1)); void ring.getBoundingClientRect(); ring.style.transition = ''; requestAnimationFrame(() => ring.setAttribute('stroke-dashoffset', off)); }
}
/* the big number counts up once per screen visit */
let lastShown = null;
let lastCounted = null;
function countUp(el) {
  const sv = $('#saved-n', el);
  if (sv && sv.dataset.from != null && !calm()) { const to = +sv.dataset.count, fr = +sv.dataset.from, t0 = performance.now(); const st = now => { const p = Math.min(1, (now - t0 - 500) / 700); if (p < 0) { requestAnimationFrame(st); return; } const e = 1 - Math.pow(1 - p, 4); sv.innerHTML = money(Math.round(fr + (to - fr) * e)); if (p < 1) requestAnimationFrame(st); else sv.classList.add('pop'); }; requestAnimationFrame(st); }
  const b = $('.h-big', el); if (!b || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const target = +b.dataset.count, sig = state.ui.curKey + ':' + target;
  const from = b.dataset.from != null ? +b.dataset.from : lastShown && lastShown.key === state.ui.curKey ? lastShown.v : 0;
  lastShown = { key: state.ui.curKey, v: target };
  if (lastCounted === sig || target === from || calm()) return; lastCounted = sig;
  const t0 = performance.now(), dur = 650;
  const step = now => { const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 5); b.innerHTML = money(Math.round(from + (target - from) * e)); if (p < 1) requestAnimationFrame(step); else { b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop'); } };
  requestAnimationFrame(step);
}

function openCategory(id) {
  const S = state.settings, c = catById(id), key = state.ui.curKey, C = monthSummary(S, state.tx, key);
  const known = new Set(S.categories.map(x => x.id)), catOf = t => (t.category && known.has(t.category) ? t.category : 'other');
  const list = C.variable.filter(t => catOf(t) === c.id).sort((a, b) => b.date.localeCompare(a.date) || b.amount - a.amount);
  const sp = list.reduce((a, t) => a + t.amount, 0);
  const keys = Array.from({ length: 6 }, (_, i) => shiftKey(key, i - 5));
  const hist = keys.map(k => ({ k, v: monthSummary(S, state.tx, k).variable.filter(t => catOf(t) === c.id).reduce((a, t) => a + t.amount, 0) }));
  const past = hist.slice(0, 5).filter(h => h.v > 0), avg = past.length ? past.reduce((a, h) => a + h.v, 0) / past.length : 0, top = Math.max(...hist.map(h => h.v), 1);
  openSheet(c.name, `<div class="cat-head">${catIcon(c)}<div><b class="num">${money(sp)}</b><span class="muted"> · ${list.length === 1 ? "קנייה אחת" : list.length + " קניות"}</span></div></div>
    ${past.length ? `<div class="cat-months">${hist.map((h, i) => `<div class="cm ${h.k === key ? 'cur' : ''}"><span class="cm-v num">${h.v ? fmt0(h.v) : ''}</span><span class="cm-bar"><i style="height:${Math.max(h.v ? 4 : 0, h.v / top * 100).toFixed(0)}%;background:${c.color};--i:${i}"></i></span><span class="cm-l">${MONTHS[+h.k.slice(5) - 1].slice(0, 3)}</span></div>`).join('')}</div>
      <p class="hint">בממוצע ${money(avg)} בחודש</p>` : ''}
    <div class="tx-list">${list.map(t => txRow(t)).join('') || '<p class="muted">אין קניות בקטגוריה הזו החודש.</p>'}</div>`, (sh, close) => {
    sh.addEventListener('click', e => { if (e.target.closest('[data-tx]')) close(); }, true);
  });
}

/** Charts and comparisons, on demand only. */
function openAnalysis() {
  const S = state.settings, key = state.ui.curKey, C = monthSummary(S, state.tx, key), I = monthInsights(S, state.tx, key);
  const parts = [];
  const base = Math.max(C.income, C.fixedTotal + C.savings + Math.max(0, C.spent), 1);
  const segs = [['קבועות', C.fixedTotal, 'var(--lilac)'], ['חיסכון', C.savings, 'var(--yellow)'], ['הוצאות', Math.max(0, C.spent), C.remaining < 0 ? '#E2702F' : 'var(--orange)'], ['נשאר', Math.max(0, C.remaining), 'var(--green)']];
  parts.push(`<h3>חלוקת ההכנסה · ${money(C.income)}</h3><div class="split">${segs.map(s => s[1] > 0 ? `<i style="width:${(s[1] / base * 100).toFixed(2)}%;background:${s[2]}"></i>` : '').join('')}</div>
    <div class="legend">${segs.map(s => `<span><i class="dot" style="background:${s[2]}"></i>${s[0]} ${money(s[1])}</span>`).join('')}</div>`);
  if (I.stats) parts.push(`<div class="tiles"><div class="tile t-orange"><span>${ic('receipt')}הקנייה הגדולה</span><b>${money(I.stats.biggest.amount)}</b><small>${esc(I.stats.biggest.merchant)}</small></div>
    <div class="tile t-blue"><span>${ic('coins')}הקטגוריה הגדולה</span><b>${money(I.stats.topCat.amount)}</b><small>${esc(I.stats.topCat.name)}</small></div>
    <div class="tile t-green"><span>${ic('calendar')}ליום</span><b>${money(I.stats.perDay)}</b><small>${I.stats.count} קניות</small></div></div>`);
  if (C.refunded > 0) parts.push(`<div class="ins good">${ic('arrow-u-up-left')}<p>חזרו לך החודש ${money(C.refunded, 'auto')} (${C.refundCount === 1 ? 'קנייה אחת' : C.refundCount + ' קניות'}). הן מופיעות ברשימה אבל לא נספרות כהוצאה.</p></div>`);
  if (I.list.length) parts.push(`<h3>שמנו לב</h3><div class="insights">${I.list.map(x => `<div class="ins ${x.tone}">${ic(x.icon)}<p>${esc(x.text)}</p></div>`).join('')}</div>`);
  const slices = S.categories.map(c => ({ c, v: Math.max(0, C.byCat[c.id] || 0) })).filter(x => x.v > 0).sort((a, b) => b.v - a.v);
  const tot = slices.reduce((a, x) => a + x.v, 0);
  if (tot > 0) {
    const Rr = 15.9155; let off = 25;
    const arcs = slices.map(x => { const p = x.v / tot * 100; const s = `<circle r="${Rr}" cx="21" cy="21" fill="none" stroke="${x.c.color}" stroke-width="5" stroke-dasharray="${Math.max(0, p - .6).toFixed(3)} ${(100 - p + .6).toFixed(3)}" stroke-dashoffset="${off.toFixed(3)}" stroke-linecap="round"></circle>`; off -= p; return s; }).join('');
    parts.push(`<h3>לאן הלך הכסף</h3><div class="donut-wrap"><svg class="donut" viewBox="0 0 42 42" role="img" aria-label="הוצאות לפי קטגוריה">${arcs}<text x="21" y="19.6" text-anchor="middle" class="d-k">הוצאות</text><text x="21" y="25" text-anchor="middle" class="d-v">₪${fmt0(tot)}</text></svg>
      <div class="dlist">${slices.slice(0, 7).map(x => `<div><i class="dot" style="background:${x.c.color}"></i><span class="grow">${esc(x.c.name)}</span><span class="muted num">${Math.round(x.v / tot * 100)}%</span>${money(x.v)}</div>`).join('')}</div></div>`);
  }
  const keys = Array.from({ length: 6 }, (_, i) => shiftKey(key, i - 5));
  const hist = keys.map(k => { const m = monthSummary(S, state.tx, k); return { k, spent: Math.max(0, m.spent), avail: Math.max(0, m.available), has: m.inPeriod.length > 0 }; });
  if (hist.filter(h => h.has).length >= 2) {
    const max = Math.max(...hist.map(h => Math.max(h.spent, h.avail)), 1);
    parts.push(`<h3>חצי שנה אחרונה</h3><div class="months">${hist.map(h => `<div class="mcol ${h.k === key ? 'cur' : ''}"><div class="mbar-wrap"><i class="mbar-b" style="height:${(h.avail / max * 100).toFixed(1)}%"></i><i class="mbar ${h.spent > h.avail && h.avail ? 'over' : ''}" style="height:${(h.spent / max * 100).toFixed(1)}%"></i></div>
      <span class="mlbl">${MONTHS[+h.k.slice(5) - 1].slice(0, 3)}</span><span class="mval num">${h.spent ? '₪' + fmt0(h.spent) : '–'}</span></div>`).join('')}</div>`);
  }
  openSheet('ניתוח החודש', `<div class="analysis">${parts.join('') || '<p class="muted">עוד אין מספיק נתונים לחודש הזה.</p>'}</div>`);
}
