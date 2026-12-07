// Pure budget math. No DOM, no storage - tested in tests/calc.test.mjs.

export const pad = n => String(n).padStart(2, '0');
export const isoOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const DAY = 86400000;

export function keyOf(y, m) {
  const d = new Date(y, m - 1, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}
export function shiftKey(key, n) {
  const [y, m] = key.split('-').map(Number);
  return keyOf(y, m + n);
}
/** Budget month a date belongs to, when the budget month starts on `startDay`. */
export function budgetKeyOf(iso, startDay = 1) {
  const [y, m, d] = iso.split('-').map(Number);
  return d >= startDay ? keyOf(y, m) : keyOf(y, m - 1);
}
export function periodOf(key, startDay = 1) {
  const [y, m] = key.split('-').map(Number);
  return { start: new Date(y, m - 1, startDay), end: new Date(y, m, startDay - 1) };
}
export function savingsAmount(settings, income) {
  const s = settings.savings || { mode: 'percent', value: 0 };
  return s.mode === 'percent' ? Math.round(income * (Number(s.value) || 0) / 100) : (Number(s.value) || 0);
}
/** "כסף שחזר": a purchase whose money came back (a return, a refund). It stays in the list but is not counted as spent. */
export const REFUND = 'refund';
export const isRefund = t => t.category === REFUND && t.kind !== 'income' && t.kind !== 'card-payment';
/** A credit-card purchase (it is paid on next month's charge day). */
export const isCardTx = t => t.kind === 'expense' && (/^\d{4}$/.test(t.card || '') || ['shots', 'screenshot', 'card', 'pdf', 'paste'].includes(t.source));
/** The budget month a transaction counts in. With "byCharge", card purchases count when the card is charged. */
/** A salary-size income (or a salary slip). It funds the month it arrives for, even if it came a few days early. */
export const isSalary = (t, settings = {}) => t.kind === 'income' && (t.source === 'payslip' || t.source === 'salary' || Number(t.amount) >= Math.max(1500, (Number(settings.income) || 0) * 0.4));
export function txKey(t, settings = {}) {
  const sd = settings.startDay || 1;
  // the salary of the 1st sometimes lands on the 28th-31st (weekends, holidays): it still belongs to the month it is for
  if (t.date && isSalary(t, settings)) {
    const k = budgetKeyOf(t.date, sd), { end } = periodOf(k, sd);
    const daysToEnd = Math.round((end - new Date(t.date + 'T00:00')) / DAY);
    if (daysToEnd <= 3) return shiftKey(k, 1); // came 1-4 days before the month it is for (weekend, holiday)
    return k;
  }
  if (settings.byCharge && isCardTx(t)) return t.chargeDate ? budgetKeyOf(t.chargeDate, sd) : shiftKey(budgetKeyOf(t.date, sd), 1);
  return budgetKeyOf(t.date, sd);
}
export const isCounted = t => !t.ignored && t.kind !== 'income' && t.kind !== 'card-payment' && t.category !== REFUND;
const sum = (list, f = t => t.amount) => list.reduce((a, t) => a + (Number(f(t)) || 0), 0);

/**
 * The salary a month is built on. Salaries change a little every month, so:
 *   - once this month's salary is known (a salary slip, or income of at least half the usual salary), it is used as is;
 *   - before that, the estimate is the LOWEST salary of the last 3 months (so there is never a nasty surprise),
 *     plus any smaller income that already came in. When the real salary arrives and it is higher,
 *     the extra is simply added to the days that are left.
 *   - with no history yet, the salary typed in the budget screen is used.
 * Returns { income, source: 'actual' | 'estimate' | 'planned' | 'fixed', estimate }. 'fixed' = the user marked the salary as fixed.
 */
/** The salary rows of a month: salary-size, typed, from a slip, or an income that comes back every month (a second earner). */
export function salaryRows(settings, allTx, key) {
  const incomeIn = k => allTx.filter(t => t.kind === 'income' && !t.ignored && t.date && txKey(t, settings) === k);
  const pastAll = [1, 2, 3].map(n => incomeIn(shiftKey(key, -n)));
  const recurs = a => a >= 1500 && pastAll.filter(l => l.some(t => Math.abs(t.amount - a) <= a * 0.15)).length >= 2;
  return incomeIn(key).filter(t => isSalary(t, settings) || recurs(Number(t.amount)));
}
/**
 * A changing salary, the calm way (on when settings.smooth): every month plans with a cautious BASE salary
 * (typed in the budget screen, or the lowest of the last 3 salaries). A salary higher than the base fills a CUSHION
 * (up to one base salary; beyond that the extra is the month's to spend). A lower salary takes the gap from the cushion,
 * and only an empty cushion makes the month smaller. Spending is never touched. Returns incomeRaw's fields plus
 * { base, cushion } - cushion = what is in it after this month.
 */
export function incomeOf(settings, allTx, key) {
  const parts = {}, raw = incomeRaw(settings, allTx, key, parts);
  // a fixed salary: every month is planned with it, no guess and no cushion; a salary that really came in still counts
  if (settings.fixedSalary && Number(settings.income) > 0) return raw;
  if (!settings.smooth) return raw;
  const salIn = k => sum(salaryRows(settings, allTx, k));
  const baseOf = k => {
    if (Number(settings.baseIncome) > 0) return Number(settings.baseIncome);
    const past = [1, 2, 3].map(n => salIn(shiftKey(k, -n))).filter(v => v > 0);
    return past.length ? Math.min(...past) : (Number(settings.income) || 0);
  };
  // the cushion as it stood when this month began: every earlier month with a salary added or took from it
  let c = 0;
  for (let n = 24; n >= 1; n--) {
    const k = shiftKey(key, -n), a = salIn(k); if (!(a > 0)) continue;
    const b = baseOf(k);
    if (a >= b) c = Math.min(b, c + a - b); else c -= Math.min(c, b - a);
  }
  const b = baseOf(key), other = parts.other || 0;
  if (!(b > 0)) return { ...raw, base: 0, cushion: c };
  if (raw.source !== 'actual') return { ...raw, income: b + other, base: b, cushion: c }; // not here yet: plan with the base
  const a = parts.got;
  if (a >= b) { const room = Math.max(0, b - c), keep = Math.min(a - b, room); return { ...raw, income: b + (a - b - keep) + other, base: b, cushion: c + keep }; }
  const take = Math.min(c, b - a);
  return { ...raw, income: a + take + other, base: b, cushion: c - take };
}
function incomeRaw(settings, allTx, key, parts = null) {
  const incomeIn = k => allTx.filter(t => t.kind === 'income' && !t.ignored && t.date && txKey(t, settings) === k);
  // a "salary" is salary-size, or an income of 1500+ that comes back (about the same amount) in 2 of the last 3 months:
  // the salary of a second earner. A one-off transfer is neither, so it is simply added on top.
  const pastAll = [1, 2, 3].map(n => incomeIn(shiftKey(key, -n)));
  const recurs = a => a >= 1500 && pastAll.filter(l => l.some(t => Math.abs(t.amount - a) <= a * 0.15)).length >= 2;
  const sal = t => isSalary(t, settings) || recurs(Number(t.amount));
  const planned = Number(settings.income) || 0;
  const fixed = !!settings.fixedSalary && planned > 0;
  // only salary-size income counts as "the salary": a month with just a small transfer is not "the lowest salary"
  const past = pastAll.map(l => l.filter(sal)).filter(l => l.length);
  const estimate = fixed ? planned : past.length ? Math.min(...past.map(l => sum(l))) : planned;
  const count = past.length ? Math.min(...past.map(l => l.length)) : 1; // how many salaries a month usually has (two earners = 2)
  const now = incomeIn(key), salNow = now.filter(sal), got = sum(salNow), other = sum(now.filter(t => !sal(t)));
  const slip = salNow.some(t => t.source === 'payslip');
  const typed = salNow.some(t => t.source === 'salary'); // the user typed this month's salary: that is the answer
  const arrived = fixed ? typed || slip || got >= planned * 0.5
    : past.length
    ? typed || (salNow.length >= count && got >= estimate * 0.5) || got >= estimate || (slip && count <= 1)
    : typed || slip || (planned > 0 ? got >= planned * 0.5 : got > 0);
  if (parts) { parts.got = got; parts.other = other; }
  if (arrived) return { income: got + other, source: 'actual', estimate };
  // still waiting: the cautious estimate (a salary that already came is part of it), plus any small extra income
  return { income: Math.max(estimate, got) + other, source: fixed ? 'fixed' : past.length ? 'estimate' : 'planned', estimate };
}

/** The day a payment of an installment purchase is charged: payment k of n comes k-1 months after the purchase. */
export function installmentDate(date, installment, chargeDate) {
  const k = parseInt(String(installment || '').split('/')[0], 10);
  if (!date || !(k > 1)) return date; // a normal purchase keeps the day it was bought (the charge date is kept apart)
  if (chargeDate) return chargeDate;
  const [y, m, d] = date.split('-').map(Number);
  const last = new Date(y, m - 1 + k, 0).getDate(); // last day of the target month
  return isoOf(new Date(y, m - 1 + k - 1, Math.min(d, last)));
}

/**
 * Everything the screens need about one budget month.
 * income  = this month's salary (see incomeOf)
 * remaining = income - fixed - savings - variable spending
 */
// The home screen asks for the same month many times per render. The answer is remembered until the data changes:
// store.js calls dataChanged() on every save and every change event.
let GEN = 0;
const memo = new WeakMap();
export const dataChanged = () => { GEN++; };
export function monthSummary(settings, allTx, key, today = new Date()) {
  const mk = `${GEN}|${key}|${today.getFullYear()}-${today.getMonth()}-${today.getDate()}|${allTx.length}|${settings.startDay}|${settings.byCharge}`;
  let bySet = memo.get(allTx); if (!bySet) memo.set(allTx, bySet = new WeakMap());
  let m = bySet.get(settings); if (!m) bySet.set(settings, m = new Map());
  if (m.has(mk)) return m.get(mk);
  if (m.size > 60) m.clear();
  const r = computeMonth(settings, allTx, key, today);
  m.set(mk, r);
  return r;
}
function computeMonth(settings, allTx, key, today) {
  const sd = settings.startDay || 1;
  const inPeriod = allTx.filter(t => t.date && txKey(t, settings) === key);
  const counted = inPeriod.filter(isCounted);
  // fixed expenses of this month: one that was deleted later still counts in the months before (its "until")
  const fixedNow = (settings.fixed || []).filter(f => !f.until || key <= f.until);
  const ended = new Set((settings.fixed || []).filter(f => f.until && key > f.until).map(f => f.id));
  // a charge matched to a fixed expense is part of that fixed amount - unless the fixed expense had already ended
  const variable = counted.filter(t => !t.fixedId || ended.has(t.fixedId));
  const actualIncome = sum(inPeriod.filter(t => t.kind === 'income' && !t.ignored));
  const plannedIncome = Number(settings.income) || 0;
  const inc = incomeOf(settings, allTx, key), income = inc.income;
  const fixedTotal = sum(fixedNow);
  const savings = savingsAmount(settings, income);
  // "כסף נצבר" (only in an account that chose it): what the last recorded month ended with joins this month's money
  const carry = settings.carryOver ? carryIn(settings, allTx, key, today) : 0;
  const available = income - fixedTotal - savings + carry;
  const spent = sum(variable);
  // money the user locked into the vault this month: it is no longer spendable, but it is not an expense
  const locks = (settings.locks || []).filter(l => l.date && budgetKeyOf(l.date, sd) === key);
  const locked = sum(locks);

  const { start, end } = periodOf(key, sd);
  const t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const total = Math.round((end - start) / DAY) + 1;
  let elapsed, daysLeft;
  if (t0 > end) { elapsed = total; daysLeft = 0; }
  else if (t0 < start) { elapsed = 0; daysLeft = total; }
  else { elapsed = Math.round((t0 - start) / DAY) + 1; daysLeft = total - elapsed + 1; }

  // A new user who starts in the middle of the month: the days before his first recorded purchase are not counted
  // as days he "did not spend". His money for the month is spread only over the days from then on.
  // "History" = purchases on 3+ days before this month, or one at least two weeks before. A salary that landed early,
  // or one stray purchase from the last days of the previous month, is not history.
  const startIso = isoOf(start), histIso = isoOf(new Date(start.getFullYear(), start.getMonth(), start.getDate() - 14));
  const before = allTx.filter(t => t.date && t.date < startIso && t.kind !== 'income' && !t.ignored);
  const hasHistory = before.some(t => t.date <= histIso) || new Set(before.map(t => t.date)).size >= 3;
  let skipDays = 0;
  if (!hasHistory && elapsed > 0) {
    const lastIso = isoOf(t0 > end ? end : t0);
    const firstIso = inPeriod.filter(t => t.kind !== 'income').reduce((m, t) => (t.date < m ? t.date : m), lastIso);
    skipDays = Math.max(0, Math.min(elapsed - 1, Math.round((new Date(firstIso + 'T12:00') - new Date(startIso + 'T12:00')) / DAY)));
  }
  // Days since the last recorded purchase. In the first month a gap of 3+ days usually means the list is not complete
  // yet (a screenshot covers a few days), so those days are not counted as "saved" either.
  const isCur = elapsed > 0 && daysLeft > 0;
  const exps = inPeriod.filter(t => t.kind !== 'income' && !t.ignored).map(t => t.date).sort();
  const todayIso = isoOf(t0);
  const lastExp = exps.filter(d => d <= todayIso).pop() || null;
  const gapDays = isCur && lastExp ? Math.max(0, Math.round((t0 - new Date(lastExp + 'T00:00')) / DAY) - 1) : 0;
  let tailFrom = 0, tailDays = 0;
  if (!hasHistory && isCur && lastExp && gapDays >= 3) {
    tailDays = gapDays; tailFrom = elapsed - gapDays; // day numbers tailFrom .. elapsed-1
  }
  // Days with no records are not lost money and not "saved" money either: the whole month's money stays, and it is
  // spread over the days that do count. So a month that started being recorded on the 7th has all of it for the rest.
  const countDays = Math.max(1, total - skipDays - tailDays);
  const remaining = available - spent - locked;

  const daily = daysLeft > 0 ? remaining / daysLeft : 0;
  const weekly = daysLeft >= 7 ? daily * 7 : remaining;
  const expectedByNow = available * Math.max(0, elapsed - skipDays - tailDays) / countDays;
  const isCurrent = elapsed > 0 && daysLeft > 0;
  let status = 'good';
  if (remaining < 0) status = 'over';
  else if (isCurrent && available > 0 && spent > expectedByNow * 1.15 && spent - expectedByNow > 50) status = 'watch';
  // big one-off purchases (a quarter of the month's money or more) are not projected forward
  const oneOff = available > 0 ? variable.filter(t => t.amount >= available * 0.25).reduce((a, t) => a + t.amount, 0) : 0;
  const tracked = elapsed - skipDays - tailDays;
  const projectedSpend = isCurrent && tracked >= 5 ? oneOff + (spent - oneOff) / tracked * countDays : spent;
  const projectedEnd = available - projectedSpend - locked;

  const byCat = {};
  const known = new Set((settings.categories || []).map(c => c.id));
  const catOf = t => (t.category && (!known.size || known.has(t.category)) ? t.category : 'other');
  for (const t of variable) byCat[catOf(t)] = (byCat[catOf(t)] || 0) + t.amount;
  const fixedSeen = new Set(counted.filter(t => t.fixedId).map(t => t.fixedId));
  const back = inPeriod.filter(t => isRefund(t) && !t.ignored);
  const refunded = sum(back.filter(t => t.amount > 0));

  return {
    key, carry, inPeriod, variable, plannedIncome, actualIncome, income, incomeSource: inc.source, incomeEstimate: inc.estimate, incomeBase: inc.base, cushion: inc.cushion, fixedTotal, savings, available, spent, remaining, locked, locks,
    start, end, total, elapsed, daysLeft, skipDays, tailFrom, tailDays, gapDays, countDays, daily, weekly, expectedByNow, status, isCurrent, projectedEnd,
    byCat, fixedSeen, refunded, refundCount: back.length,
  };
}

/**
 * The money a month starts with from before ("כסף נצבר", settings.carryOver only): what the last earlier month with
 * records ended with - leftover adds, an overspend takes away. It already holds what came into that month from before.
 * Months with no records at all are skipped (no records is not the same as no spending), and only 36 months back count.
 */
export function carryIn(settings, allTx, key, today = new Date()) {
  let k = key;
  for (let n = 0; n < 36; n++) {
    k = shiftKey(k, -1);
    if (allTx.some(t => t && t.date && t.kind === 'expense' && txKey(t, settings) === k)) return Math.round(monthSummary(settings, allTx, k, today).remaining * 100) / 100;
  }
  return 0;
}

/**
 * The daily money, the way people think about it:
 *   - every day has a daily amount (the month's spending money / days in the month);
 *   - what you did not spend goes into "saved" and is yours to use on any later day:
 *       today you can = today's daily amount + saved;
 *   - spending more than today's amount takes from "saved" first. Only if "saved" runs out, the rest is spread
 *     over the days that are left (the daily amount gets a little smaller) - so there is never a big scary minus.
 * Money locked into the vault leaves "saved" the same way spending does (it is not an expense).
 * The sum always matches the month: saved + daily x days left = what is left for the month.
 * Returns null when the month is not the current one, or there is no money left for the month.
 */
export function dailyBank(settings, allTx, key, today = new Date()) {
  const C = monthSummary(settings, allTx, key, today);
  if (!C.isCurrent || !(C.available > 0) || C.remaining < 0) return null;
  const base0 = C.available / C.total;
  const startIso = isoOf(C.start), todayIso = isoOf(new Date(today.getFullYear(), today.getMonth(), today.getDate()));
  const clamp = d => (d < startIso ? startIso : d > todayIso ? todayIso : d); // charge-month mode / future dates sit on the nearest passed day
  const byDay = {}, byLock = {};
  for (const t of C.variable) { const d = clamp(t.date); byDay[d] = (byDay[d] || 0) + t.amount; }
  for (const l of C.locks) { const d = clamp(l.date); byLock[d] = (byLock[d] || 0) + l.amount; }
  const r2 = v => Math.round(v * 100) / 100;
  /** One day: returns the saved amount and daily amount for the next day. */
  const close = (saved, daily, out, daysAfter) => {
    let s = saved + daily - out;
    if (s >= 0 || daysAfter <= 0) return { saved: s, daily };
    return { saved: 0, daily: daily + s / daysAfter }; // s < 0: what "saved" could not cover is spread over the days after
  };
  const days = []; let saved = 0, daily = base0, zeroDays = 0;
  for (let i = 1; i <= C.elapsed; i++) {
    const iso = isoOf(new Date(C.start.getFullYear(), C.start.getMonth(), C.start.getDate() + i - 1));
    // a day with no records (first month: before the first record, or a gap not recorded yet) is neither saved nor
    // lost: its money moves to the days after it, so the daily grows
    if (i <= C.skipDays || (C.tailDays && i >= C.tailFrom && i < C.elapsed)) { if (C.total - i > 0) daily += daily / (C.total - i); continue; }
    const spent = byDay[iso] || 0, locked = byLock[iso] || 0, out = spent + locked;
    const allow = daily + saved;
    // money moved to savings uses only what was really free that day; if later imports show it was already spent,
    // the gap is spread over the coming days (like overspending) instead of showing "you went over today"
    const lockUsed = Math.min(locked, Math.max(0, allow - spent));
    days.push({ iso, spent: r2(spent), locked: r2(locked), lockUsed: r2(lockUsed), daily: r2(daily), saved: r2(saved), allow: r2(allow), left: r2(allow - spent - lockUsed) });
    if (iso === todayIso || i === C.elapsed) break;
    if (!spent) zeroDays++;
    ({ saved, daily } = close(saved, daily, out, C.total - i));
  }
  const t = days[days.length - 1];
  const next = C.daysLeft > 1 ? close(saved, daily, t.spent + t.locked, C.daysLeft - 1) : null;
  return {
    base: r2(base0),                 // the daily amount at the start of the month
    daily: t.daily,                  // today's daily amount (smaller than base only after overspending)
    saved: t.saved,                  // saved from earlier days, before today
    morning: t.allow,                // today you can = daily + saved
    spentToday: t.spent, lockedToday: t.locked, lockUsedToday: t.lockUsed,
    balance: t.left,                 // still possible today (negative = over today's amount)
    tomorrow: next ? r2(next.saved + next.daily) : null,
    tomorrowSaved: next ? r2(next.saved) : null, tomorrowDaily: next ? r2(next.daily) : null,
    lockable: Math.max(0, Math.floor(t.saved)),
    zeroDays, days, daysLeft: C.daysLeft, day: C.elapsed, total: C.total, remaining: r2(C.remaining), maxEnd: r2(C.remaining),
  };
}

const BANK_STEPS = [250, 500, 1000, 1500, 2000, 3000, 4000, 5000, 7500, 10000, 15000, 20000, 30000, 50000];
/** The next round number the bank can reach, and how far along it is. */
export function bankMilestone(balance, maxEnd, base) {
  const next = BANK_STEPS.find(s => s > balance) || null;
  const prev = [...BANK_STEPS].reverse().find(s => s <= balance) || 0;
  const pct = next ? Math.max(0, Math.min(1, (balance - prev) / (next - prev))) : 1;
  return { prev, next, pct, reachable: next != null && next <= maxEnd + 0.5, days: next && base > 0 ? Math.ceil((next - balance) / base) : null };
}

/** Split `available` across categories by their weights, in round tens; the rounding rest goes to `other`. */
export function autoSplit(categories, available) {
  if (!(available > 0)) return categories.map(c => ({ ...c }));
  let w = categories.map(c => (c.id === REFUND ? 0 : Number(c.weight) || 0));
  let W = w.reduce((a, b) => a + b, 0);
  if (!W) { w = categories.map(c => (c.id === REFUND ? 0 : 1)); W = w.reduce((a, b) => a + b, 0) || 1; }
  const out = categories.map((c, i) => ({ ...c, budget: Math.floor(available * w[i] / W / 10) * 10 }));
  const used = out.reduce((a, c) => a + c.budget, 0);
  const rest = out.find(c => c.id === 'other') || out[out.length - 1];
  rest.budget += Math.round(available - used);
  return out;
}

export const normMerchant = s => String(s || '').toLowerCase().replace(/[\s"'`׳״.,\-_*()\/\\|#]/g, '');
export const dupKey = t => `${t.date}|${normMerchant(t.merchant)}|${Number(t.amount).toFixed(2)}`;
