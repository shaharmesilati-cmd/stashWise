// Run: node tests/calc.test.mjs
import assert from 'node:assert/strict';
import { monthSummary, budgetKeyOf, autoSplit, dupKey } from '../js/calc.js';
import { guessCategory, looksLikeCardPayment, matchFixed } from '../js/categorize.js';
import { toISODate, toAmount, detectColumns, rowsToTx, parseCSV, extractRows } from '../js/importers.js';
import { parsePastedText } from '../js/paste.js';

const S = { income: 12000, startDay: 1, savings: { mode: 'percent', value: 10 }, fixed: [{ id: 'f1', amount: 4000, keyword: 'נטפליקס' }],
  categories: [{ id: 'super', budget: 3000, weight: 30 }, { id: 'other', budget: 0, weight: 70 }] };
const today = new Date(2026, 10, 15);
const tx = [
  { date: '2026-11-03', merchant: 'שופרסל', amount: 1500, kind: 'expense', category: 'super' },
  { date: '2026-11-05', merchant: 'פז', amount: 500, kind: 'expense', category: 'other' },
  { date: '2026-11-06', merchant: 'נטפליקס', amount: 50, kind: 'expense', category: 'other', fixedId: 'f1' },
  { date: '2026-11-10', merchant: 'ישראכרט', amount: 9000, kind: 'card-payment' },
  { date: '2026-10-10', merchant: 'old', amount: 999, kind: 'expense' },
];
const C = monthSummary(S, tx, '2026-11', today);
assert.equal(C.available, 6800);
assert.equal(C.spent, 2000);
assert.equal(C.remaining, 4800, 'remaining = 12000-4000-1200-2000');
assert.equal(C.total, 30); assert.equal(C.elapsed, 15); assert.equal(C.daysLeft, 16);
assert.equal(Math.round(C.daily), 300);
assert.equal(C.fixedSeen.size, 1);
// income from the bank larger than planned wins
const C2 = monthSummary(S, [...tx, { date: '2026-11-09', merchant: 'משכורת', amount: 13000, kind: 'income' }], '2026-11', today);
assert.equal(C2.income, 13000);
// budget month starting on the 10th
assert.equal(budgetKeyOf('2026-11-09', 10), '2026-10');
assert.equal(budgetKeyOf('2026-11-10', 10), '2026-11');
assert.equal(budgetKeyOf('2026-01-05', 10), '2025-12');
// past / future months
assert.equal(monthSummary(S, tx, '2026-10', today).daysLeft, 0);
assert.equal(monthSummary(S, tx, '2026-12', today).elapsed, 0);
// auto split sums exactly
const split = autoSplit(S.categories, 6800);
assert.equal(split.reduce((a, c) => a + c.budget, 0), 6800);
assert.equal(split[0].budget, 2040);
// categorize
assert.equal(guessCategory('שופרסל דיל ת"א'), 'super');
assert.equal(guessCategory('WOLT'), 'food');
assert.equal(guessCategory('NETFLIX.COM'), 'subs');
assert.equal(guessCategory('משהו לא מוכר'), 'other');
assert.equal(guessCategory('משהו לא מוכר', { 'משהולאמוכר': 'fun' }), 'fun');
assert.ok(looksLikeCardPayment('ישראכרט בע"מ'));
assert.equal(matchFixed('NETFLIX נטפליקס', S.fixed)?.id, 'f1');
assert.equal(dupKey({ date: '2026-11-01', merchant: 'A B', amount: 5 }), dupKey({ date: '2026-11-01', merchant: 'ab', amount: 5.0 }));
// importers
assert.equal(toISODate('03/11/2026'), '2026-11-03');
assert.equal(toISODate('3.11.26'), '2026-11-03');
assert.equal(toISODate(46329), '2026-11-03');
assert.equal(toAmount('₪1,234.50'), 1234.5);
assert.equal(toAmount('50.00-'), -50);
const cardHeader = ['תאריך רכישה', 'שם בית עסק', 'סכום עסקה', 'מטבע עסקה', 'סכום חיוב', 'מטבע חיוב', "מס' שובר", 'פירוט נוסף'];
const m = detectColumns(cardHeader);
assert.equal(m.date, 0); assert.equal(m.merchant, 1); assert.equal(m.amount, 4); assert.equal(m.details, 7); assert.equal(m.type, 'card');
const sheet = [['פירוט עסקאות'], [], cardHeader,
  ['01/11/2026', 'שופרסל דיל', 214.9, '₪', 214.9, '₪', '123', ''],
  ['02/11/2026', 'איקאה', 1200, '₪', 400, '₪', '124', 'תשלום 1 מתוך 3'],
  ['', 'סה"כ', '', '', 614.9]];
const ex = extractRows([sheet]);
const card = rowsToTx(ex.rows);
assert.equal(card.length, 2); assert.equal(card[1].amount, 400); assert.equal(card[1].installment, '1/3');
const bank = parseCSV('תאריך,הפעולה,חובה,זכות,יתרה\n01/11/2026,משכורת,,13000,20000\n10/11/2026,ישראכרט,9000,,11000\n');
const bx = extractRows(bank); assert.equal(bx.mapping.type, 'bank');
const bt = rowsToTx(bx.rows);
assert.deepEqual(bt.map(t => [t.kind, t.amount]), [['income', 13000], ['expense', 9000]]);
// pasted screenshot text, different layouts
const p1 = parsePastedText('עסקאות אחרונות\nשופרסל דיל\n03.11.26\n₪214.90\nפז אקספרס\n02.11.26\n₪150.00\n', today);
assert.deepEqual(p1.map(r => [r.merchant, r.date, r.amount]), [['שופרסל דיל', '2026-11-03', 214.9], ['פז אקספרס', '2026-11-02', 150]]);
const p2 = parsePastedText('03.11\nארומה תל אביב 32.00 ₪\nוולט 89.90 ₪\nתשלום 2 מתוך 6\nאיקאה ₪300.00\n', today);
assert.equal(p2.length, 3); assert.equal(p2[1].date, '2026-11-03'); assert.equal(p2[1].installment, '2/6'); assert.equal(p2[2].amount, 300);
console.log('all tests passed');

// ---- v1.1: sensitive data, time/place, duplicates across screenshots ----
const { redactSensitive, cleanField } = await import('../js/sanitize.js');
const { parseStatement } = await import('../js/paste.js');
const { markDuplicates, similarity } = await import('../js/dedupe.js');
const red = redactSensitive('כרטיס 4580 1234 5678 9012\n**** 4321\nויזה המסתיים ב 1234\nתוקף 09/28\nCVV 123\nת.ז. 012345678\nמס׳ אישור 556677\nמסגרת 20,000 ₪\nשופרסל 03.11.26 ₪214.90');
assert.ok(!/4580|5678|09\/28|123\b|012345678|556677|20,000/.test(red.text), 'sensitive removed: ' + red.text);
assert.deepEqual(red.cards.sort(), ['1234', '4321', '9012'], 'only last 4 digits kept');
assert.ok(/שופרסל 03\.11\.26 ₪214\.90/.test(red.text), 'purchase kept');
assert.ok(red.removed >= 5, "removed " + red.removed);
assert.equal(cleanField('סופר 4580123456789012 רמת גן'), 'סופר רמת גן');
const st = parseStatement('14:16\nעסקאות אחרונות\nשופרסל דיל רמת גן\n03.11.26 18:42\n₪214.90\nכרטיס 4580-1234-5678-9012\nפז יילו חיפה\n02.11.26 07:05\n₪180.00', today);
assert.deepEqual(st.rows.map(r => [r.merchant, r.date, r.time, r.place, r.amount]),
  [['שופרסל דיל רמת גן', '2026-11-03', '18:42', 'רמת גן', 214.9], ['פז יילו חיפה', '2026-11-02', '07:05', 'חיפה', 180]]);
assert.equal(st.removed, 1);
assert.deepEqual(st.rows.map(r => r.card), ['9012', '9012'], 'card from the screenshot applies to its purchases');
const { cardOf } = await import('../js/sanitize.js');
assert.equal(cardOf('פירוט עסקאות לכרטיס 1234'), '1234');
assert.equal(cardOf('הזמנה 12345678'), '');
assert.ok(similarity('שופרסל דיל', 'שופרסל דיל.') === 1 && similarity('שופרסל דיל', 'שופרסל דול') > 0.55 && similarity('שופרסל', 'פז') < 0.3);
const g1 = [{ date: '2026-11-03', merchant: 'ארומה', amount: 18 }, { date: '2026-11-03', merchant: 'ארומה', amount: 18 }, { date: '2026-11-02', merchant: 'פז', amount: 180 }];
const g2 = [{ date: '2026-11-02', merchant: 'פז.', amount: 180 }, { date: '2026-11-01', merchant: 'וולט', amount: 60 }];
const saved = [{ date: '2026-11-01', merchant: 'WOLT וולט', amount: 60 }];
const all = markDuplicates([g1, g2], saved);
assert.deepEqual(all.map(r => r.dup), [null, null, null, 'batch', 'saved'], 'two coffees kept, overlap and saved removed');
console.log('v1.1 tests passed');

// ---- v1.2: salary slip, insights, inbox ----
const { parsePayslip } = await import('../js/payslip.js');
const ps = parsePayslip('טכנו-סופט בע"מ\nתלוש שכר לחודש 10/2026\nת.ז. 012345678 בנק 12 סניף 345 חשבון 1234567\nשכר יסוד 15,000.00\nסה"כ תשלומים 16,200.00\nברוטו למס 16,200.00\nנטו לתשלום 12,345.67', new Date(2026, 10, 8));
assert.deepEqual([ps.net, ps.gross, ps.monthKey, ps.employer], [12345.67, 16200, '2026-10', 'טכנו-סופט בע"מ']);
assert.ok(ps.removed >= 2);
const ps2 = parsePayslip('משכורת אוקטובר 2026\nשכר נטו\n9,870', new Date(2026, 10, 8));
assert.deepEqual([ps2.net, ps2.monthKey], [9870, '2026-10']);
const { monthInsights, needsCategory, isGenericMerchant } = await import('../js/insights.js');
const S2 = { income: 10000, startDay: 1, savings: { mode: 'fixed', value: 0 }, fixed: [], goals: [{ name: 'חופשה', target: 5000, saved: 0, monthly: 300 }],
  categories: [{ id: 'food', name: 'אוכל בחוץ', budget: 300 }, { id: 'super', name: 'סופר', budget: 2000 }, { id: 'other', name: 'שונות', budget: 0 }] };
const T2 = [
  { date: '2026-10-03', merchant: 'שופרסל', amount: 900, kind: 'expense', category: 'super' },
  { date: '2026-10-05', merchant: 'וולט', amount: 100, kind: 'expense', category: 'food' },
  { date: '2026-11-02', merchant: 'שופרסל', amount: 500, kind: 'expense', category: 'super' },
  { date: '2026-11-03', merchant: 'וולט', amount: 420, kind: 'expense', category: 'food' },
  { date: '2026-11-04', merchant: 'BIT העברה', amount: 50, kind: 'expense', category: 'other' },
  { date: '2026-11-04', merchant: 'מוכר', amount: 70, kind: 'expense', category: 'other', confirmed: true },
];
const MI = monthInsights(S2, T2, '2026-11', new Date(2026, 10, 8));
assert.ok(MI.list.some(x => x.tone === 'alert' && x.text.includes('אוכל בחוץ')), 'over budget alert');
assert.ok(MI.list.some(x => x.icon === 'trend-up'), 'increase vs last month');
assert.equal(MI.stats.biggest.amount, 500); assert.equal(MI.stats.topCat.id, 'super');
assert.deepEqual(needsCategory(S2, T2, '2026-11').map(t => t.merchant), ['BIT העברה']);
assert.ok(isGenericMerchant('BIT העברה') && !isGenericMerchant('שופרסל'));
assert.equal(parsePayslip('סה"כ תשלומים 16,200.00\n101 לתשלום 12,345.67').net, 12345.67, 'net found even when the word נטו is misread');
// real Isracard card page layout: totals, section titles, buttons and footer are not purchases
const iz = parseStatement('₪ 5 al 15:12\nQ\nאמריקן אקספרס זהב 4093\nעסקאות שאושרו וטרם נקלטו בארץ ובחו"ל. (?)\nטעינות - חבר של קבע 175.00\n06.11.26\nסה"כ עסקאות שטרם 10777 175.00\nעסקאות למועד חיוב קרוב\nטעינות "חבר" טעמים 70.00\n05.11.26\nטעינות "חבר" טעמים 77.00\n05.11.26\nסה"כ לחיוב החודש בכרטיס: 147.00\nחזרה למעלה 4“\nתנאים משפטיים:\nהנתונים נכונים לתאריך 08/11 ולא סופיים\n5 ₪ o> is', new Date(2026, 10, 8, 15));
assert.deepEqual(iz.rows.map(r => [r.merchant, r.date, r.amount, r.card]), [
  ['טעינות - חבר של קבע', '2026-11-06', 175, '4093'], ['טעינות "חבר" טעמים', '2026-11-05', 70, '4093'], ['טעינות "חבר" טעמים', '2026-11-05', 77, '4093']]);
assert.equal(guessCategory('טעינות "חבר" טעמים'), 'other');
assert.equal(guessCategory('בר יין תל אביב'), 'fun'); assert.equal(guessCategory('מי אביבים'), 'home');
console.log('v1.2 tests passed');
// ---- v2: streak ----
{
  const { budgetStreak } = await import('../js/insights.js');
  const S3 = { income: 3000, startDay: 1, savings: { mode: 'fixed', value: 0 }, fixed: [], goals: [], categories: [{ id: 'other', budget: 0 }] }; // 100/day in Nov
  const T3 = [{ date: '2026-11-03', merchant: 'a', amount: 250, kind: 'expense' }, { date: '2026-11-05', merchant: 'b', amount: 80, kind: 'expense' }, { date: '2026-11-07', merchant: 'c', amount: 99, kind: 'expense' }];
  assert.equal(budgetStreak(S3, T3, new Date(2026, 10, 8)), 4, 'Nov 4-7 within 100/day, Nov 3 was over');
  assert.equal(budgetStreak(S3, [], new Date(2026, 10, 8)), 0);
    const sep = parseStatement('15:12\nאמריקן אקספרס זהב\n4093\nעסקאות למועד חיוב קרוב\nסופר יודה 120.00\n06.11.26', new Date(2026, 10, 8, 15));
  assert.deepEqual(sep.rows.map(r => r.card), ['4093'], 'card digits on their own line at the top');
  const nick = parseStatement('הכרטיס של שחר 7781\nקפה 18.00\n06.11.26', new Date(2026, 10, 8, 15));
  assert.deepEqual(nick.rows.map(r => [r.merchant, r.card]), [['קפה', '7781']], 'any card nickname ending in 4 digits');
  assert.deepEqual(parseStatement('נובמבר 2026\nקפה 18.00\n06.11.26', new Date(2026, 10, 8, 15)).rows.map(r => r.card), [null], 'a month heading is not a card');
    {
    const { markDuplicates } = await import('../js/dedupe.js');
    const a = [{ date: '2026-11-05', merchant: 'טעינות חבר', amount: 70, card: '4093' }];
    const b = [{ date: '2026-11-05', merchant: 'טעינות חבר', amount: 70, card: '5512' }, { date: '2026-11-05', merchant: 'טעינות חבר', amount: 70, card: '4093' }];
    assert.deepEqual(markDuplicates([a, b], []).map(r => r.dup), [null, null, 'batch'], 'same purchase on another card is not a duplicate');
    const saved = [{ id: 's1', date: '2026-11-05', merchant: 'טעינות חבר', amount: 70, card: '4093' }];
    const again = markDuplicates([[{ date: '2026-11-05', merchant: 'טעינות חבר', amount: 70, card: '4098' }]], saved);
    assert.deepEqual([again[0].dup, again[0].dupOf], ['saved', 's1'], 'saved purchase with a misread card is matched so its card can be fixed');
    const noCard = markDuplicates([[{ date: '2026-11-05', merchant: 'טעינות חבר', amount: 70, card: '5512' }]], [{ ...saved[0], card: null }]);
    assert.equal(noCard[0].dup, 'saved', 'a saved purchase without a card gets the card from the screenshot');
    assert.equal(markDuplicates([[{ date: '2026-11-05', merchant: 'טעינות חבר', amount: 70, card: '5512' }]], saved)[0].dup, null, 'the same shop and amount on another card is another purchase');
  }
  {
    const { classify, sameBusiness, brandOf } = await import('../js/categorize.js');
    const { normMerchant } = await import('../js/calc.js');
    const ids = new Set(['super', 'food', 'shopping', 'fun', 'other']);
    assert.equal(brandOf('טעינות - חבר של קבע'), 'חבר');
    const rules = { [normMerchant('טעינות - חבר של קבע')]: 'shopping' };
    assert.deepEqual([classify('טעינות "חבר" טעמים', { rules, ids }).cat, classify('טעינות "חבר" טעמים', { rules, ids }).why], ['shopping', 'similar'], 'same brand word -> same category');
    assert.equal(classify('שופרסל דיל רמת גן', { ids }).cat, 'super');
    assert.equal(classify('קפה גרג בע"מ', { ids }).cat, 'food');
    assert.equal(classify('נגריית יוסי', { ids, history: [{ merchant: 'נגריית יוסי בעמ', category: 'fun', confirmed: true }] }).cat, 'fun', 'similar name in history');
    assert.equal(classify('BIT העברה', { rules, ids }).conf, 0, 'payment apps are always asked');
    assert.equal(classify('מספרת דנה', { ids }).cat, 'other', 'unknown -> ask');
    assert.ok(sameBusiness('טעינות - חבר של קבע', 'טעינות "חבר" טעמים') && !sameBusiness('שופרסל', 'רמי לוי'));
  }
  {
    const { cleanField } = await import('../js/sanitize.js');
    for (const n of ['Shopping Mall', 'Spinneys', 'Pinkberry', 'מסגרת תמונות', "Gold's Gym 2024"]) assert.equal(cleanField(n), n, 'shop names are kept: ' + n);
    assert.equal(toAmount('1.234,56'), 1234.56); assert.equal(toAmount('(123.45)'), -123.45);
    assert.deepEqual(parseStatement('קפה ג\'ו 15.10\n06.11.26', new Date(2026, 10, 8)).rows.map(r => [r.amount, r.date]), [[15.1, '2026-11-06']], 'a d.mm number after a name is a price');
    const { normalizeTx } = await import('../js/store.js').catch(() => ({}));
  }
  console.log('v2 tests passed');
}

// v2.6 - nothing that could open an account survives (bank PDFs, transfers, IBAN)
{
  const { parseStatement } = await import('../js/paste.js');
  const { cleanField, redactSensitive } = await import('../js/sanitize.js');
  const today = new Date(2026, 9, 20);
  const BAD = /\d{5,}|\d{2,3}-\d{3}-\d{4,}|\d{4}[ -]\d{4}[ -]\d{4}/;
  const samples = ['IBAN IL62 0108 0000 0009 9999 999', 'IL620108000000099999999', 'העברה ל 12-645-123456 15/10/26 500.00',
    'העברה מ-10-800-12345678 01/10/26 ₪1,200.00', 'בנק 12 סניף 645 ח-ן 123456', "מס' לקוח 9876543 שופרסל 05/10/26 120.50",
    'כרטיס 4580-1234-5678-9012 רמי לוי 03/10/26 89.90', 'ת.ז 012345678', '4580 1234 5678 9012 תוקף 12/28 cvv 123',
    'שובר 77812345 פז 02/10/26 210.00', 'חיוב בנקאי מחשבון 123-456789 08/10/26 99.00', 'bit העברה 054-1234567 07/10/26 50.00'];
  for (const s of samples) {
    const rows = JSON.stringify(parseStatement(s, today).rows.map(r => [r.merchant, r.place, r.card]));
    assert.ok(!BAD.test(redactSensitive(s).text.replace(/⟦C\d{4}⟧/g, '')), 'redacted: ' + s);
    assert.ok(!BAD.test(cleanField(s)), 'field: ' + s);
    assert.ok(!BAD.test(rows), 'rows: ' + s);
  }
  assert.equal(parseStatement('כרטיס 4580-1234-5678-9012 רמי לוי 03/10/26 89.90', today).rows[0].card, '9012', 'a dashed card keeps its last 4');
  assert.equal(parseStatement('העברה 01/10/26 ₪1,200.00', today).rows[0].amount, 1200, '₪ before the number');
  assert.ok(redactSensitive('פגישה 15-10-2026 ב-14:00').text.includes('15-10-2026'), 'a dashed date is not an account');
  console.log('v2.6 privacy tests passed');
}

// v2.7 - "כסף שחזר": stays in the list, not counted as spent, never learned for the shop
{
  const { monthSummary, isCounted, autoSplit } = await import('../js/calc.js');
  const { normalizeSettings, defaultSettings } = await import('../js/store.js').catch(() => ({}));
  const { classify, historyOf } = await import('../js/categorize.js');
  const S = { income: 10000, startDay: 1, savings: { mode: 'fixed', value: 0 }, fixed: [], categories: [{ id: 'shopping', budget: 0, weight: 1 }, { id: 'refund', budget: 0, weight: 0 }, { id: 'other', budget: 0, weight: 1 }] };
  const tx = [
    { id: 'a', date: '2026-11-03', merchant: 'זארה', amount: 400, kind: 'expense', category: 'shopping' },
    { id: 'b', date: '2026-11-04', merchant: 'זארה', amount: 250, kind: 'expense', category: 'refund' },
  ];
  const C = monthSummary(S, tx, '2026-11', new Date(2026, 10, 10));
  assert.equal(C.spent, 400, 'a refunded purchase is not spent');
  assert.equal(C.refunded, 250); assert.equal(C.refundCount, 1);
  assert.equal(C.inPeriod.length, 2, 'it stays in the month');
  assert.equal(C.byCat.refund, undefined, 'no category total for refunds');
  assert.equal(isCounted(tx[1]), false);
  const split = autoSplit(S.categories, 1000);
  assert.equal(split.find(c => c.id === 'refund').budget, 0, 'auto split gives refund nothing');
  assert.equal(split.reduce((a, c) => a + c.budget, 0), 1000);
  const r = classify('זארה', { rules: { 'זארה': 'refund' }, ids: new Set(['shopping', 'refund', 'other']), history: historyOf(tx) });
  assert.notEqual(r.cat, 'refund', 'refund is never guessed automatically');
  if (normalizeSettings) {
    const old = normalizeSettings({ categories: [{ id: 'super', name: 'סופר', icon: 'shopping-cart' }, { id: 'other', name: 'שונות', icon: 'dots-circle' }] });
    assert.deepEqual(old.categories.map(c => c.id), ['super', 'refund', 'other'], 'existing users get the new category before שונות');
    assert.equal(old.categories[1].icon, 'arrow-u-up-left');
  }
  console.log('v2.7 refund tests passed');
}

// v2.8 - screenshots: limit lines, card titles, "טרם נקלט", garbled names, unread dates
{
  const { parseStatement } = await import('../js/paste.js');
  const { markDuplicates } = await import('../js/dedupe.js');
  const today = new Date(2026, 10, 10, 16, 30);
  const gold = parseStatement('16:28\nגולד - מסטרקארד 3314\nWINN מסגרת של: 30,000\nיתרה פנויה: 29,606.98\nעם שירות אשראי מתגלגל אפשר\nלקבוע את סכום החיוב החודשי,\nעסקאות שאושרו וטרם נקלטו\nטעינות - חבר של קבע 175.00\n10.11.26\nסה"כ עסקאות שטרם נקלטו 175.00\nמתנה קסומה 218.00\n08.11.26', today).rows;
  assert.deepEqual(gold.map(r => [r.card, r.merchant, r.amount]), [['3314', 'טעינות - חבר של קבע', 175], ['3314', 'מתנה קסומה', 218]], 'no credit limit, no card title as a shop');
  const fly = parseStatement('3315 CARD FLY\nטרם נקלט 150.00\n10.11.26\nספק משיכות atm 508.90\n10.11.26\nביטוח ישיר-חיים 136.25\n26 הוראת קבע\nTD YELLOW-N\'yj7\'79N 278.01\n07.11.26\nחוף המגדלור בע"מ 12.00\n07.11.26', today).rows;
  assert.ok(fly.every(r => r.card === '3315'), 'card digits read before the card name');
  const { normalizeTx } = await import('../js/store.js');
  const saved = fly.map((r, i) => normalizeTx({ ...r, id: 's' + i, kind: 'expense' }));
  assert.equal(saved[2].dateGuessed, true, 'an unread date is remembered as a guess');
  // next day: the pending one got its name, names read differently, the date of the insurance was read this time
  const next = parseStatement('3315 CARD FLY\nשופרסל דיל 150.00\n10.11.26\nספק משיכות atm 508.90\n10.11.26\nביטוח ישיר-חיים 136.25\n08.11.26 הוראת קבע\nפז אפליקצית-YELLOW 278.01\n07.11.26\nחוף המגדלור בע"מ 12.00\n07.11.26\nקפה ג\'ו 12.00\n07.11.26', new Date(2026, 10, 11)).rows;
  const rows = markDuplicates([next], saved);
  assert.deepEqual(rows.map(r => r.dup ? 'dup' : 'new'), ['dup', 'dup', 'dup', 'dup', 'dup', 'new'], 'only the really new purchase is new');
  assert.equal(rows[0].dupOf, 's0', '"טרם נקלט" matched to its real name');
  console.log('v2.8 screenshot tests passed');
}

// v2.9 - prepaid cards, charge month, new categories, several files
{
  const { classify } = await import('../js/categorize.js');
  const { monthSummary, txKey } = await import('../js/calc.js');
  const { detectColumns, rowsToTx } = await import('../js/importers.js');
  const cats = [{ id: 'super', name: 'סופר' }, { id: 'pp', name: 'כרטיס נטען' }, { id: 'other', name: 'שונות' }];
  const ids = new Set(cats.map(c => c.id));
  assert.equal(classify('טעינות - חבר של קבע', { ids, cats }).cat, 'pp', 'a Hever load goes to the user\'s prepaid category');
  assert.equal(classify('חבר כללי', { ids, cats }).cat, 'pp');
  assert.equal(classify('טעינות - חבר של קבע', { ids, cats, rules: { 'טעינותחברשלקבע': 'super' } }).cat, 'super', 'the user\'s own rule wins');
  assert.notEqual(classify('טעינות - חבר של קבע', { ids: new Set(['super', 'other']), cats: cats.filter(c => c.id !== 'pp') }).cat, 'pp');
  // charge month
  const card = { date: '2026-10-28', kind: 'expense', card: '3314', amount: 100 };
  const cash = { date: '2026-10-28', kind: 'expense', source: 'manual', amount: 50 };
  assert.equal(txKey(card, { startDay: 1 }), '2026-10');
  assert.equal(txKey(card, { startDay: 1, byCharge: true }), '2026-11', 'a card purchase counts when it is charged');
  assert.equal(txKey({ ...card, chargeDate: '2026-12-02' }, { startDay: 1, byCharge: true }), '2026-12', 'the file\'s charge date wins');
  assert.equal(txKey(cash, { startDay: 1, byCharge: true }), '2026-10', 'cash stays in its month');
  const S = { income: 0, startDay: 1, savings: { mode: 'fixed', value: 0 }, fixed: [], categories: [], byCharge: true };
  assert.equal(monthSummary(S, [card, cash], '2026-11', new Date(2026, 10, 5)).spent, 100);
  // Excel with a charge date column
  const map = detectColumns(['תאריך רכישה', 'שם בית עסק', 'סכום חיוב', 'תאריך חיוב']);
  assert.equal(map.chargeDate, 3);
  const tx = rowsToTx([{ row: ['28/10/2026', 'זארה', '120.00', '10/11/2026'], map }]);
  assert.equal(tx[0].chargeDate, '2026-11-10');
  console.log('v2.9 tests passed');
}

// v3.0 - daily money: what you do not spend is saved and adds to the next days
{
  const { dailyBank, monthSummary } = await import('../js/calc.js');
  const S = { income: 1200, startDay: 1, savings: { mode: 'fixed', value: 0 }, fixed: [], categories: [] }; // November: 30 days -> 40 a day
  const H = [{ date: '2026-09-01', amount: 1, kind: 'expense' }]; // an old purchase: not a first month
  const at = d => new Date(2026, 10, d, 9);
  const ex = (d, a) => ({ date: `2026-11-${String(d).padStart(2, '0')}`, amount: a, kind: 'expense' });
  let B = dailyBank(S, [...H], '2026-11', at(1));
  assert.deepEqual([B.base, B.daily, B.saved, B.morning, B.tomorrow], [40, 40, 0, 40, 80]);
  // the owner's example: 40 today, nothing spent -> tomorrow 40 + the 40 that was saved
  B = dailyBank(S, [...H], '2026-11', at(2));
  assert.deepEqual([B.daily, B.saved, B.morning], [40, 40, 80], 'yesterday\'s 40 was saved');
  B = dailyBank(S, [...H], '2026-11', at(5));
  assert.deepEqual([B.saved, B.morning, B.zeroDays], [160, 200, 4]);
  // spent 25 of 40 -> 15 saved
  B = dailyBank(S, [...H, ex(1, 25)], '2026-11', at(2));
  assert.deepEqual([B.saved, B.morning], [15, 55]);
  // spending today: what is left today, and tomorrow = daily + what is left today
  B = dailyBank(S, [...H, ex(1, 25), ex(2, 30)], '2026-11', at(2));
  assert.deepEqual([B.balance, B.tomorrow, B.tomorrowSaved], [25, 65, 25]);
  // spending more than today's amount takes from saved first
  B = dailyBank(S, [...H, ex(3, 100)], '2026-11', at(4));
  assert.deepEqual([B.saved, B.daily, B.morning], [20, 40, 60], 'saved 80, the extra 60 came from saved');
  // overspending beyond saved: spread over the days left, never a big minus
  B = dailyBank(S, [...H, ex(1, 400)], '2026-11', at(2));
  assert.equal(B.saved, 0); assert.equal(B.daily, 27.59, '360 extra / 29 days = 12.41 less a day');
  assert.equal(B.morning, 27.59);
  assert.ok(Math.abs(B.saved + B.daily * B.daysLeft - monthSummary(S, [...H, ex(1, 400)], '2026-11', at(2)).remaining) < 0.2, 'the sum matches the month');
  // the owner's -1,500 case: never a big minus while the month still has money
  const S2 = { ...S, income: 9000 }; // 300 a day
  B = dailyBank(S2, [...H, ex(1, 2600), ex(3, 1200), ex(8, 700)], '2026-11', at(12));
  assert.ok(B.morning > 0, 'positive while money is left for the month');
  assert.ok(Math.abs(B.saved + B.daily * B.daysLeft - monthSummary(S2, [...H, ex(1, 2600), ex(3, 1200), ex(8, 700)], '2026-11', at(12)).remaining) < 0.3);
  // over today's amount shows a small minus for today only, and tomorrow is recalculated
  B = dailyBank(S, [...H, ex(1, 70)], '2026-11', at(1));
  assert.equal(B.balance, -30); assert.equal(B.tomorrowSaved, 0); assert.ok(B.tomorrow > 0 && B.tomorrow < 40);
  // invariant on every day of a messy month: saved + daily x days left = what was left this morning
  const messy = [ex(1, 10), ex(2, 95), ex(4, 0.5), ex(6, 300), ex(9, 12), ex(10, 180), ex(15, 60)];
  for (let d = 1; d <= 30; d++) {
    const known = [...H, ...messy.filter(t => +t.date.slice(8) <= d)]; // what was recorded by that day
    const b = dailyBank(S, known, '2026-11', at(d)), C = monthSummary(S, known, '2026-11', at(d));
    assert.ok(b, 'day ' + d);
    assert.ok(Math.abs(b.saved + b.daily * b.daysLeft - (C.remaining + b.spentToday)) < 0.3, 'day ' + d);
    assert.ok(b.morning > 0, 'day ' + d + ' positive');
  }
  // last day: everything left is today's
  B = dailyBank(S, [...H, ex(2, 60), ex(3, 20)], '2026-11', at(30));
  assert.equal(B.balance, monthSummary(S, [...H, ex(2, 60), ex(3, 20)], '2026-11', at(30)).remaining); assert.equal(B.tomorrow, null);
  assert.equal(dailyBank(S, [...H], '2026-10', at(4)), null, 'only for the current month');
  assert.equal(dailyBank({ ...S, income: 0 }, [], '2026-11', at(4)), null);
  assert.equal(dailyBank(S, [...H, ex(2, 1500)], '2026-11', at(4)), null, 'month overspent: the month view takes over');
  // refunds and fixed expenses do not touch it
  B = dailyBank(S, [...H, { ...ex(1, 500), category: 'refund' }, { ...ex(1, 500), fixedId: 'f1' }], '2026-11', at(2));
  assert.equal(B.morning, 80);
  // money moved to the vault leaves "saved" (it is not an expense)
  const L = { ...S, locks: [{ date: '2026-11-04', amount: 100 }] };
  B = dailyBank(L, [...H], '2026-11', at(4));
  assert.deepEqual([B.saved, B.lockedToday, B.balance], [120, 100, 60]);
  B = dailyBank(L, [...H], '2026-11', at(5));
  assert.equal(B.saved, 60);
  const C = monthSummary(L, [...H], '2026-11', at(4));
  assert.equal(C.spent, 0); assert.equal(C.locked, 100); assert.equal(C.remaining, 1100);
  console.log('v3.0 daily money tests passed');
}

// v3.1 - bank milestones and what the app remembers about the bank
{
  const { bankMilestone, dailyBank } = await import('../js/calc.js');
  const { normalizeSettings } = await import('../js/store.js');
  let M = bankMilestone(620, 3000, 100);
  assert.deepEqual([M.prev, M.next, M.reachable, M.days], [500, 1000, true, 4]);
  assert.equal(Math.round(M.pct * 100), 24);
  assert.equal(bankMilestone(620, 900, 100).reachable, false, 'a milestone the month cannot reach is not promised');
  assert.equal(bankMilestone(-50, 900, 100).prev, 0);
  const B = dailyBank({ income: 3000, startDay: 1, savings: { mode: 'fixed', value: 0 }, fixed: [], categories: [] }, [{ date: '2026-09-01', amount: 1, kind: 'expense' }], '2026-11', new Date(2026, 10, 4, 9));
  assert.equal(B.maxEnd, 3000, 'without spending, the whole month stays');
  const s = normalizeSettings({ bank: { key: '2026-11', best: 620, hit: [250, 500, 'x'], pledge: '2026-11-10', wins: 2 }, wish: { name: ' אוזניות ', price: '600' } });
  // v3.9: the pledge and the wish were removed (owner's decision), so they are no longer kept in the data
  assert.equal(s.bank, undefined); assert.equal(s.wish, undefined);
  assert.deepEqual(normalizeSettings({ locks: [{ id: 'a', date: '2026-11-04', amount: '120.4' }, { date: 'x', amount: 5 }, { date: '2026-11-05', amount: -3 }] }).locks, [{ id: 'a', date: '2026-11-04', amount: 120 }]);
  assert.equal(normalizeSettings({ wish: { name: 'x', price: 0 } }).wish, undefined);
  console.log('v3.1 bank extras tests passed');
}

// v3.2 - red team findings
{
  const { markDuplicates, samePurchase } = await import('../js/dedupe.js');
  const { budgetStreak } = await import('../js/insights.js');
  const row = (m, a, extra = {}) => ({ date: '2026-11-05', merchant: m, amount: a, ...extra });
  // the same purchase in three overlapping screenshots is imported once
  let r = markDuplicates([[row('שופרסל', 50)], [row('שופרסל', 50)], [row('שופרסל', 50)]], []);
  assert.deepEqual(r.map(x => x.dup), [null, 'batch', 'batch']);
  // two identical purchases inside one screenshot are both real, also when a second screenshot repeats them
  r = markDuplicates([[row('קפה', 12), row('קפה', 12)], [row('קפה', 12), row('קפה', 12)]], []);
  assert.deepEqual(r.map(x => x.dup), [null, null, 'batch', 'batch']);
  // different shops with the same .90 price on the same day are two purchases
  assert.equal(samePurchase(row('שופרסל דיל', 19.9), row('רמי לוי', 19.9)), false);
  assert.equal(samePurchase(row('סופר פארם', 19.9), row('שופרסל', 19.9)), false);
  // a mangled reading of the same purchase still matches
  assert.equal(samePurchase(row("TD YELLOW-N'yj7'79N", 278.01, { card: '3315' }), row('פז אפליקצית-YELLOW', 278.01, { card: '3315' })), true);
  // against saved purchases: a different card is a different purchase, a missing or misread card is not
  assert.equal(samePurchase(row('קפה ג׳ו', 30, { card: '2222' }), row('קפה ג׳ו', 30, { card: '1111' }), true), false);
  assert.equal(samePurchase(row('קפה ג׳ו', 30, { card: '3314' }), row('קפה ג׳ו', 30, { card: '3814' }), true), true);
  assert.equal(samePurchase(row('קפה ג׳ו', 30), row('קפה ג׳ו', 30, { card: '1111' }), true), true);
  // money that came back does not break the streak
  const S = { income: 10000, startDay: 1, savings: { mode: 'fixed', value: 0 }, fixed: [], categories: [] };
  const base = [{ date: '2026-11-01', amount: 10, kind: 'expense' }];
  const today = new Date(2026, 10, 11, 9);
  assert.equal(budgetStreak(S, [...base, { date: '2026-11-09', amount: 900, kind: 'expense', category: 'refund' }], today), budgetStreak(S, base, today));
  console.log('v3.2 red team tests passed');
}

// v3.3 - cleaning duplicates that were saved before the filters improved
{
  const { findSavedDuplicates } = await import('../js/dedupe.js');
  const t0 = 1700000000000, H = 3600000;
  const tx = [
    { id: 'a', date: '2026-11-05', merchant: 'שופרסל דיל', amount: 214.9, kind: 'expense', card: '3314', added: t0 },
    { id: 'b', date: '2026-11-05', merchant: 'קפה גו', amount: 12, kind: 'expense', added: t0 + 1 },
    { id: 'c', date: '2026-11-05', merchant: 'קפה גו', amount: 12, kind: 'expense', added: t0 + 2 },      // two coffees in the same upload: real
    { id: 'd', date: '2026-11-05', merchant: 'שופרסל דיל', amount: 214.9, kind: 'expense', card: '3314', added: t0 + 5 * H }, // saved again later
    { id: 'e', date: '2026-11-05', merchant: 'קפה גו', amount: 12, kind: 'expense', added: t0 + 5 * H + 1 },
    { id: 'f', date: '2026-11-05', merchant: 'קפה גו', amount: 12, kind: 'expense', added: t0 + 5 * H + 2 },
    { id: 'g', date: '2026-11-05', merchant: 'שופרסל דיל', amount: 214.9, kind: 'expense', card: '5512', added: t0 + 6 * H }, // other card: real
    { id: 'h', date: '2026-11-05', merchant: 'משכורת', amount: 9000, kind: 'income', added: t0 + 6 * H },
  ];
  const d = findSavedDuplicates(tx);
  assert.deepEqual(d.map(x => x.keep.id + '>' + x.drop.id).sort(), ['a>d', 'b>e', 'c>f']);
  console.log('v3.3 saved duplicates tests passed');
}

// v3.4 - a salary that changes a little every month
{
  const { incomeOf, monthSummary } = await import('../js/calc.js');
  const S = { income: 10000, startDay: 1, savings: { mode: 'percent', value: 10 }, fixed: [], categories: [] };
  const sal = (m, a, extra = {}) => ({ date: `2026-${m}-02`, amount: a, kind: 'income', merchant: 'משכורת', ...extra });
  // no history: the salary typed in the budget screen
  assert.deepEqual(incomeOf(S, [], '2026-11'), { income: 10000, source: 'planned', estimate: 10000 });
  // history, salary not here yet: the lowest of the last 3 months
  const hist = [sal('08', 11800), sal('09', 12400), sal('10', 12100)];
  let r = incomeOf(S, hist, '2026-11');
  assert.deepEqual([r.income, r.source], [11800, 'estimate']);
  // a small transfer before the salary is added on top, not taken as the salary
  r = incomeOf(S, [...hist, { date: '2026-11-01', amount: 150, kind: 'income', merchant: 'bit' }], '2026-11');
  assert.deepEqual([r.income, r.source], [11950, 'estimate']);
  // the salary arrived: exactly what came in, higher or lower than usual
  r = incomeOf(S, [...hist, sal('11', 12650)], '2026-11');
  assert.deepEqual([r.income, r.source], [12650, 'actual']);
  r = incomeOf(S, [...hist, sal('11', 11200)], '2026-11');
  assert.deepEqual([r.income, r.source], [11200, 'actual'], 'a lower salary is not hidden by the usual one');
  // a salary slip counts as arrived even when it is small
  r = incomeOf(S, [...hist, sal('11', 3000, { source: 'payslip' })], '2026-11');
  assert.equal(r.source, 'actual');
  // savings in percent follow the salary
  const C = monthSummary(S, [...hist, sal('11', 12650)], '2026-11', new Date(2026, 10, 5));
  assert.equal(C.savings, 1265); assert.equal(C.incomeSource, 'actual');
  console.log('v3.4 changing salary tests passed');
}

// v3.5 - the salary of the 1st funds the month it arrives for
{
  const { incomeOf, txKey, monthSummary } = await import('../js/calc.js');
  const S = { income: 18000, startDay: 1, savings: { mode: 'fixed', value: 0 }, fixed: [], categories: [] };
  const sal = (date, a, extra = {}) => ({ date, amount: a, kind: 'income', merchant: 'משכורת', ...extra });
  // 1.10: 18,000 -> October is built on it (not September)
  assert.equal(txKey(sal('2026-10-01', 18000), S), '2026-10');
  assert.equal(incomeOf(S, [sal('2026-10-01', 18000)], '2026-10').income, 18000);
  assert.equal(incomeOf(S, [sal('2026-10-01', 18000)], '2026-09').source, 'planned', 'September does not get it');
  // the 1st was a Saturday, the salary came on 29.9: still October's
  assert.equal(txKey(sal('2026-09-29', 17600), S), '2026-10');
  const r = incomeOf(S, [sal('2026-09-29', 17600)], '2026-10');
  assert.deepEqual([r.income, r.source], [17600, 'actual']);
  // a small transfer at the end of the month stays in its own month
  assert.equal(txKey({ date: '2026-09-29', amount: 200, kind: 'income', merchant: 'bit' }, S), '2026-09');
  // a salary slip is always treated as the salary
  assert.equal(txKey(sal('2026-09-30', 900, { source: 'payslip' }), S), '2026-10');
  // expenses are not moved
  assert.equal(txKey({ date: '2026-09-29', amount: 20000, kind: 'expense' }, S), '2026-09');
  assert.equal(monthSummary(S, [sal('2026-09-29', 17600)], '2026-10', new Date(2026, 9, 5)).income, 17600);
  console.log('v3.5 salary of the 1st tests passed');
}

// v3.6 - where the money goes, by category
{
  const { catBreakdown } = await import('../js/insights.js');
  const S = { income: 10000, startDay: 1, savings: { mode: 'fixed', value: 0 }, fixed: [{ amount: 3000 }], categories: [{ id: 'super', name: 'סופר' }, { id: 'food', name: 'אוכל' }, { id: 'u1', name: 'כרטיס נטען' }, { id: 'other', name: 'שונות' }] };
  const ex = (d, a, c) => ({ date: d, amount: a, kind: 'expense', category: c });
  const tx = [ex('2026-11-02', 400, 'super'), ex('2026-11-05', 175, 'u1'), ex('2026-11-06', 90, 'food'), ex('2026-11-07', 30, 'gone'),
    ex('2026-10-03', 300, 'super'), ex('2026-10-20', 500, 'super'), ex('2026-10-04', 120, 'food')];
  const B = catBreakdown(S, tx, '2026-11', new Date(2026, 10, 10, 9));
  assert.deepEqual(B.rows.map(r => r.c.id), ['super', 'u1', 'food', 'other'], 'biggest first, the user\'s own category included, a deleted category counts as שונות');
  assert.equal(B.total, 695); assert.equal(Math.round(B.rows[0].share * 100), 58);
  assert.equal(B.rows[0].prev, 300, 'compared with the same point last month (the 20.10 purchase is later)');
  assert.equal(B.rows[0].delta, 100); assert.equal(B.rows[1].delta, 175);
  assert.equal(B.rows[0].avg, 267, 'average of the 3 months before');
  assert.equal(B.fixed, 3000);
  // a past month is compared with the whole month before
  const P = catBreakdown(S, tx, '2026-10', new Date(2026, 10, 10, 9));
  assert.equal(P.rows[0].sp, 800);
  console.log('v3.6 category breakdown tests passed');
}

// v3.7 - a new user who starts in the middle of the month
{
  const { dailyBank, monthSummary } = await import('../js/calc.js');
  const S = { income: 3000, startDay: 1, savings: { mode: 'fixed', value: 0 }, fixed: [], categories: [] }; // 100 a day
  const at = d => new Date(2026, 10, d, 9);
  // joins on the 20th with nothing recorded: no "saved" from days he was not here
  let B = dailyBank(S, [], '2026-11', at(20));
  // v3.14.2 (owner's decision): the month's money is not lost either - it is spread over the 11 days from today
  assert.deepEqual([B.saved, B.morning, B.daily], [0, 272.73, 272.73], 'the whole month over the days that count');
  let C = monthSummary(S, [], '2026-11', at(20));
  assert.equal(C.remaining, 3000, 'nothing recorded = nothing spent'); assert.equal(C.skipDays, 19);
  // the next day, after spending 30: the rest of yesterday's amount is saved
  B = dailyBank(S, [{ date: '2026-11-20', amount: 30, kind: 'expense' }], '2026-11', at(21));
  assert.deepEqual([B.saved, B.morning], [242.73, 515.45]);
  // he uploads the whole month's card statement: the month counts from its first purchase
  const statement = [{ date: '2026-11-02', amount: 400, kind: 'expense' }, { date: '2026-11-15', amount: 900, kind: 'expense' }];
  C = monthSummary(S, statement, '2026-11', at(20));
  assert.equal(C.skipDays, 1); assert.equal(C.tailDays, 4, '16-19 not recorded yet'); assert.equal(C.remaining, 3000 - 400 - 900);
  // someone with earlier months is never cut
  C = monthSummary(S, [{ date: '2026-10-05', amount: 50, kind: 'expense' }], '2026-11', at(20));
  assert.equal(C.skipDays, 0); assert.equal(C.remaining, 3000);
  console.log('v3.7 new user mid-month tests passed');
}

// v3.8 - a misread date must never become an amount and shift the whole list (the 25.11 bug)
{
  const { parseStatement, repairDate, looksLikeDate } = await import('../js/paste.js');
  const { pickReading } = await import('../js/ocr.js');
  const today = new Date(2026, 10, 25, 18);
  const want = 'דודו:60:11-24|ארגון:200:11-24|העברה:65:11-23|ארגון:99:11-23|לאסט:179:11-22|רעננה:18:11-21';
  const shot = d => `3315 CARD FLY\nעסקאות למועד חיוב קרוב\nדודו בר ויין 60.00\n24.11.26\nארגון בוגרי קורס חוב 200.00\n${d}\nהעברה בBIT 65.00\n23.11.26\nארגון בוגרי קורס חוב 99.00\n23.11.26\nלאסט פרייס בע"מ -סופ 179.00\n22.11.26\nרעננה BTW 18.00\n21.11.26`;
  const sig = rows => rows.map(r => `${r.merchant.split(' ')[0]}:${r.amount}:${r.date.slice(5)}`).join('|');
  for (const d of ['24.11.26', '2411.26', '24.1126', '241126', '24,11.26', '24.11,26']) {
    const rows = parseStatement(shot(d), today).rows;
    assert.equal(sig(rows), want, 'date read as ' + d);
    assert.ok(rows.every(r => !r.dateGuessed), 'every date found when read as ' + d);
  }
  // a stray number from a misread time or status line does not shift the amounts either
  assert.equal(sig(parseStatement(shot('24.11.26').replace('\n23.11.26\nארגון', '\n23.11.26\n7.50\nארגון'), today).rows), want);
  assert.equal(repairDate('2411.26', today), '24.11.26'); assert.equal(repairDate('3511.26', today), '3511.26', 'not a real date');
  assert.equal(repairDate('1250.00', today), '1250.00', 'a real amount is left alone');
  assert.equal(looksLikeDate('2411.26', today), true); assert.equal(looksLikeDate('₪2,411.26', today), true); assert.equal(looksLikeDate('412.98', today), false);
  // a date-shaped amount on a shop line is flagged for checking
  assert.equal(parseStatement('העברה בזום 2411.26\n24.11.26', today).rows[0].suspect, true);
  // the sharper digits reading may not erase a separator the first reading had
  assert.equal(pickReading('24.11.26', '2411.26'), '24.11.26');
  assert.equal(pickReading('18:24', '1824'), '18:24');
  assert.equal(pickReading('₪65.00', '6500'), '₪65.00');
  assert.equal(pickReading('2A.11.26', '24.11.26'), '24.11.26', 'a better reading is still taken');
  console.log('v3.8 misread date tests passed');
}

// v3.8 - a partial import must not show the missing days as huge savings (red team #1)
{
  const { dailyBank, monthSummary } = await import('../js/calc.js');
  const S = { income: 3000, startDay: 1, savings: { mode: 'fixed', value: 0 }, fixed: [], categories: [] }; // 100 a day
  const at = d => new Date(2026, 10, d, 9);
  const shot = [{ date: '2026-11-03', amount: 60, kind: 'expense' }, { date: '2026-11-05', amount: 40, kind: 'expense' }];
  let B = dailyBank(S, shot, '2026-11', at(25));
  assert.ok(B.saved <= 3 * 3000 / 28 - 100 + 0.01, 'only the recorded days 3-5 can be saved, got ' + B.saved);
  assert.ok(Math.abs(B.saved + B.daily * B.daysLeft - B.remaining) < 1, 'the month still adds up');
  assert.equal(monthSummary(S, shot, '2026-11', at(25)).gapDays, 19);
  // a gap of 1-2 days is normal and still counts as saved
  B = dailyBank(S, [{ date: '2026-11-03', amount: 60, kind: 'expense' }, { date: '2026-11-22', amount: 40, kind: 'expense' }], '2026-11', at(24));
  assert.equal(monthSummary(S, [{ date: '2026-11-22', amount: 40, kind: 'expense' }], '2026-11', at(24)).tailDays, 0);
  // someone with earlier months who really did not spend keeps his savings
  const old = [{ date: '2026-10-05', amount: 50, kind: 'expense' }, { date: '2026-11-03', amount: 60, kind: 'expense' }];
  assert.equal(monthSummary(S, old, '2026-11', at(25)).tailDays, 0);
  assert.ok(dailyBank(S, old, '2026-11', at(25)).saved > 2000);
  console.log('v3.8 partial import tests passed');
}

// v3.9 - new user can move money to savings; duplicates never swallow real purchases (audit 2026-11)
{
  const { defaultSettings } = await import('../js/store.js');
  assert.ok(Array.isArray(defaultSettings().locks), 'a brand-new user has an empty savings list');
  const { samePurchase, markDuplicates, findSavedDuplicates } = await import('../js/dedupe.js');
  const r = (merchant, amount, x = {}) => ({ date: '2026-11-10', merchant, amount, card: '1234', ...x });
  // different shops, same day, same round amount: two purchases
  assert.equal(samePurchase(r('ארומה תל אביב', 30), r('אגד תל אביב', 30)), false, 'a shared city is not a shared shop');
  assert.equal(samePurchase(r('סופר פארם', 50), r('סופר יודה', 50)), false);
  assert.equal(samePurchase(r('PAYBOX', 100), r('PAYPAL', 100)), false);
  assert.equal(samePurchase(r('ביט', 80), r('ביטוח ישיר', 80)), false, 'a short name inside a longer one is not the same shop');
  // installments, money in vs out, two real cards
  assert.equal(samePurchase(r('איקאה', 400, { installment: '2/3' }), r('איקאה', 400, { installment: '3/3' }), true), false, 'another installment is another payment');
  assert.equal(samePurchase(r('העברה', 100, { kind: 'income' }), r('העברה', 100, { kind: 'expense' })), false);
  assert.equal(samePurchase(r('שופרסל', 50, { card: '4093' }), r('רמי לוי', 50, { card: '4098' }), true), false, 'cards that differ by a digit and different shops');
  // still caught: the same purchase read twice
  assert.equal(samePurchase(r('שופרסל דיל', 214.9), r('שופרסל דיל', 214.9)), true);
  assert.equal(samePurchase(r('שופרסל דיל תל אביב', 214.9), r('שופרסל דיל', 214.9)), true, 'one screenshot shows the city, the other not');
  assert.equal(samePurchase(r('שופרסל דיל', 278.01, { card: '4093' }), r('שופרסל דיל', 278.01, { card: '4098' }), true), true, 'a misread card digit on the same shop');
  // pasting two overlapping screenshots: the same row with the same time is counted once
  const g = [r('קפה גרג', 18, { time: '08:12' }), r('קפה גרג', 18, { time: '08:12' }), r('קפה גרג', 18, { time: '10:40' })];
  markDuplicates([g], []);
  assert.deepEqual(g.map(x => x.dup), [null, 'batch', null], 'same time = the same purchase; another time = a second coffee');
  const twoCoffees = [r('קפה גרג', 18), r('קפה גרג', 18)];
  markDuplicates([twoCoffees], []);
  assert.deepEqual(twoCoffees.map(x => x.dup), [null, null], 'without a time, two coffees in one list stay two');
  // the clean-up tool never pre-selects a purchase from another card
  const saved = [{ id: 'a', date: '2026-11-10', merchant: 'פז', amount: 200, card: '4093', added: 1 }, { id: 'b', date: '2026-11-10', merchant: 'פז', amount: 200, card: '4098', added: 999999 }];
  assert.equal(findSavedDuplicates(saved).length, 0);
  console.log('v3.9 duplicates tests passed');
}

// v3.9 - a failed save is never hidden, and a restore that cannot be saved puts the old data back
{
  const store = await import('../js/store.js');
  store.state.tx = [{ id: 'keep', date: '2026-11-01', merchant: 'x', amount: 5, kind: 'expense' }];
  store.persist(true); // the vault is locked in this test, so the save must fail
  assert.equal(await store.flushNow(), false, 'flushNow reports a failed save');
  assert.equal(store.saveFailed, true);
  await assert.rejects(store.replaceAll({}), e => e.code === 'format', 'an empty backup never replaces the data');
  await assert.rejects(store.replaceAll(null), e => e.code === 'format');
  await assert.rejects(store.replaceAll({ settings: {}, tx: [] }), e => e.code === 'save', 'a restore that is not stored says so');
  assert.equal(store.state.tx[0].id, 'keep', 'and the data that was there is back');
  // rows that cannot be read are kept aside, not deleted
  assert.equal(store.isAppData({ settings: {}, tx: [] }), true);
  const { normalizeSettings } = store;
  assert.doesNotThrow(() => normalizeSettings({ goals: [null], fixed: [null], categories: [null, { id: 'a', name: 'א' }] }), 'a broken entry does not lock the user out');
  console.log('v3.9 save failure tests passed');
}

// v3.9 - salary and month rules (audit 2026-11)
{
  const { incomeOf, monthSummary, txKey, isCardTx, installmentDate } = await import('../js/calc.js');
  const { catBreakdown } = await import('../js/insights.js');
  const { normalizeSettings } = await import('../js/store.js');
  const { samePurchase } = await import('../js/dedupe.js');
  const { parseStatement } = await import('../js/paste.js');
  const { toISODate } = await import('../js/importers.js');
  const { paidOn } = await import('../js/payslip.js');
  const base = { startDay: 1, savings: { mode: 'fixed', value: 0 }, fixed: [], categories: [{ id: 'food' }, { id: 'other' }] };
  const inc = (date, amount, x = {}) => ({ date, amount, kind: 'income', ...x });
  // two incomes: 10000 + 6000 every month
  const two = []; for (const m of ['08', '09', '10']) two.push(inc(`2026-${m}-01`, 10000), inc(`2026-${m}-02`, 6000));
  const S2 = { ...base, income: 16000 };
  assert.equal(incomeOf(S2, [...two, inc('2026-11-02', 6000)], '2026-11').income, 16000, 'only one of two salaries arrived: still the usual 16000, not 22000');
  assert.equal(incomeOf(S2, [...two, inc('2026-11-01', 10000)], '2026-11').income, 16000, 'the bigger one alone does not end the month either');
  assert.equal(incomeOf(S2, [...two, inc('2026-11-01', 10000), inc('2026-11-02', 6500)], '2026-11').income, 16500, 'both arrived: the real total');
  // a single earner whose salary dropped: the real (lower) salary is used once it arrives
  const one = ['08', '09', '10'].map(m => inc(`2026-${m}-01`, 12000));
  assert.equal(incomeOf({ ...base, income: 12000 }, [...one, inc('2026-11-01', 9000)], '2026-11').income, 9000);
  // a small transfer still adds to the estimate; a past month with only a small transfer is not "the lowest salary"
  assert.equal(incomeOf({ ...base, income: 12000 }, [...one, inc('2026-11-03', 200)], '2026-11').income, 12200);
  assert.equal(incomeOf({ ...base, income: 12000 }, [inc('2026-08-01', 12000), inc('2026-09-01', 12000), inc('2026-10-12', 500)], '2026-11').estimate, 12000);
  // first month: a salary that landed on the 29th, or one stray purchase from last month, does not switch the fix off
  const S = { ...base, income: 12000 }, at20 = new Date(2026, 10, 20);
  const nov = [{ date: '2026-11-15', merchant: 'x', amount: 100, kind: 'expense' }];
  const plain = monthSummary(S, nov, '2026-11', at20).remaining;
  assert.equal(monthSummary(S, [...nov, inc('2026-10-29', 12000, { source: 'payslip' })], '2026-11', at20).remaining, plain, 'early salary is not "history"');
  assert.equal(monthSummary(S, [...nov, { date: '2026-10-31', merchant: 'y', amount: 30, kind: 'expense' }], '2026-11', at20).remaining, plain, 'one stray row is not history');
  // pay slip: paid on the 1st of the month after the slip month; slip + bank row are the same salary
  assert.equal(paidOn('2026-10'), '2026-11-01'); assert.equal(paidOn('2026-12'), '2027-01-01');
  assert.equal(samePurchase(inc('2026-11-01', 10500, { source: 'payslip', merchant: 'משכורת' }), inc('2026-10-30', 10500, { source: 'bank', merchant: 'משכורת חברה בעמ' }), true), true);
  assert.equal(samePurchase(inc('2026-11-01', 10500, { source: 'payslip', merchant: 'משכורת' }), inc('2026-11-20', 10500, { source: 'bank', merchant: 'x' }), true), false, 'not three weeks apart');
  // charge month: screenshots count as card purchases
  assert.equal(isCardTx({ kind: 'expense', source: 'screenshot' }), true);
  assert.equal(txKey({ kind: 'expense', date: '2026-10-20', source: 'screenshot', amount: 5 }, { startDay: 1, byCharge: true }), '2026-11');
  // installments: payment k of n is paid k-1 months after the purchase
  assert.equal(installmentDate('2026-09-10', '3/3'), '2026-11-10');
  assert.equal(installmentDate('2026-08-31', '2/3'), '2026-09-30', 'the 31st becomes the last day of a short month');
  assert.equal(installmentDate('2026-09-10', '1/3'), '2026-09-10');
  assert.equal(installmentDate('2026-09-10', '3/3', '2026-11-02'), '2026-11-02', 'a known charge date wins');
  assert.equal(installmentDate('2026-10-02', null, '2026-11-02'), '2026-10-02', 'a normal purchase keeps its own date even when the charge date is known');
  assert.equal(installmentDate('2026-10-02', '1/3', '2026-11-02'), '2026-10-02');
  // same point last month: 15 days against 15 days
  const oct = []; for (let d = 1; d <= 31; d++) oct.push({ date: `2026-10-${String(d).padStart(2, '0')}`, merchant: 'm', amount: 100, kind: 'expense', category: 'food' });
  const cb = catBreakdown(base, [...oct, { date: '2026-11-02', merchant: 'm', amount: 50, kind: 'expense', category: 'food' }], '2026-11', new Date(2026, 10, 15, 10));
  assert.equal(cb.rows.find(r => r.c.id === 'food').prev, 1500);
  // no negative money in the budget screen
  const N = normalizeSettings({ income: -100, savings: { mode: 'percent', value: -50 }, fixed: [{ name: 'a', amount: -4500 }], goals: [{ target: -1, monthly: -5, saved: -2 }] });
  assert.equal(N.income, 0); assert.equal(N.savings.value, 0); assert.equal(N.fixed[0].amount, 0); assert.equal(N.goals[0].monthly, 0);
  assert.equal(normalizeSettings({ savings: { mode: 'percent', value: 250 } }).savings.value, 100);
  // pasted refunds and foreign purchases
  const d20 = new Date(2026, 10, 20);
  assert.equal(parseStatement('זארה\n05.11.26\n₪150.00-', d20).rows[0].amount, -150, 'a trailing minus is a refund');
  assert.equal(parseStatement('זארה זיכוי\n05.11.26\n₪150.00', d20).rows[0].amount, -150, '"זיכוי" on the name line');
  assert.equal(parseStatement('AMAZON\n05.11.26\n$25.00\n₪92.50', d20).rows[0].amount, 92.5, 'the shekel charge, not the dollars');
  assert.equal(parseStatement('קפה גרג\n05.11.26 14.30\n₪18.00', d20).rows[0].amount, 18, 'a time with a dot is a time');
  assert.equal(toISODate('2026/11/05'), '2026-11-05');
  // deleting a fixed expense leaves past months as they were
  const F = { ...base, income: 5000, fixed: [{ id: 'f1', name: 'נטפליקס', amount: 50, until: '2026-10' }] };
  const ftx = [{ date: '2026-10-06', merchant: 'נטפליקס', amount: 50, kind: 'expense', fixedId: 'f1' }, { date: '2026-11-06', merchant: 'נטפליקס', amount: 50, kind: 'expense', fixedId: 'f1' }];
  assert.equal(monthSummary(F, ftx, '2026-10', d20).fixedTotal, 50, 'October still has its fixed expense');
  assert.equal(monthSummary(F, ftx, '2026-11', d20).fixedTotal, 0, 'from the month after it ended, it is gone');
  assert.equal(monthSummary(F, ftx, '2026-11', d20).spent, 50, 'a charge after it ended is counted as normal spending');
  assert.equal(normalizeSettings({ fixed: [{ id: 'f1', amount: 50, until: '2026-10' }] }).fixed[0].until, '2026-10', 'the end month is kept');
  console.log('v3.9 salary and month tests passed');
}

// v3.9 - red team round 2 (regressions found in the new rules)
{
  const { incomeOf, monthSummary, txKey } = await import('../js/calc.js');
  const { samePurchase, markDuplicates } = await import('../js/dedupe.js');
  const { parseStatement } = await import('../js/paste.js');
  const base = { startDay: 1, savings: { mode: 'fixed', value: 0 }, fixed: [], categories: [{ id: 'other' }] };
  const inc = (date, amount, x = {}) => ({ date, amount, kind: 'income', ...x });
  const S = { ...base, income: 10000 };
  const sal = ['08', '09', '10'].map(m => inc(`2026-${m}-01`, 10000));
  // a one-off transfer before the salary is not "the salary": it is added on top of the estimate
  const r1 = incomeOf(S, [...sal, inc('2026-11-10', 3000)], '2026-11');
  assert.equal(r1.income, 13000, 'a transfer of 3000 does not replace the salary'); assert.equal(r1.source, 'estimate');
  // a transfer at the end of the month stays in its month
  assert.equal(txKey(inc('2026-11-27', 3000), S), '2026-11');
  // paid on the 25th/26th every month: always the same month, never twice
  const late = []; for (const m of ['07', '08', '09', '10', '11']) late.push(inc(`2026-${m}-26`, 10000));
  assert.deepEqual(late.map(t => txKey(t, S)), ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11'], 'the 26th stays in its own month');
  assert.equal(txKey(inc('2026-11-28', 10000), S), '2026-12', 'the salary of the 1st that came 3 days early still moves');
  assert.equal(txKey(inc('2026-10-29', 10000), S), '2026-11');
  // the second month of a new user is a normal month
  const startedNov20 = [];
  for (let d = 20; d <= 28; d += 2) startedNov20.push({ date: `2026-11-${d}`, merchant: 'x', amount: 50, kind: 'expense' });
  const dec = [...startedNov20, inc('2026-12-01', 9300), { date: '2026-12-06', merchant: 'y', amount: 100, kind: 'expense' }];
  const D = monthSummary({ ...base, income: 9300 }, dec, '2026-12', new Date(2026, 11, 10));
  assert.equal(D.skipDays + D.tailDays, 0, 'December is not a first month any more'); assert.equal(Math.round(D.remaining), 9200);
  // a price that looks like a time is not lost when the row has no other amount
  const d20 = new Date(2026, 10, 20);
  assert.equal(parseStatement('ארומה\n05.11.26 14.30', d20).rows[0].amount, 14.3);
  const three = parseStatement('ארומה\n05.11.26 12.50\nפז\n06.11.26 230.00\nסופר\n07.11.26 19.45', d20).rows.map(r => r.amount);
  assert.deepEqual(three, [12.5, 230, 19.45], 'all three purchases keep their price');
  // a whole word only: "בית החזרה" is a shop, not a refund
  assert.equal(parseStatement('בית החזרה ₪60.00\n05.11.26', d20).rows[0].amount, 60);
  // generic words do not make two shops "the same"
  const r = (merchant, amount, x = {}) => ({ date: '2026-11-10', merchant, amount, card: '1234', ...x });
  assert.equal(samePurchase(r('סופר יודה', 100), r('סופר דוד', 100)), false);
  assert.equal(samePurchase(r('מסעדת שף', 200), r('מסעדת שגב', 200)), false);
  // the same purchase read with typical OCR slips still matches
  assert.equal(samePurchase(r('GOOGLE', 10), r('G00GLE', 10)), true, 'O read as 0');
  assert.equal(samePurchase(r('שופרסל דיל', 214.9, { time: '14:30' }), r('שופרסל דיל', 214.9, { time: '14:36' })), true, 'a misread minute');
  assert.equal(samePurchase(r('שופרסל דיל', 214.9, { time: '14:30' }), r('שופרסל דיל', 214.9, { time: '18:30' })), false, 'four hours apart is another visit');
  // a pay slip rounded to the shekel still matches the bank row
  assert.equal(samePurchase(inc('2026-11-01', 11850, { source: 'payslip', merchant: 'משכורת' }), inc('2026-10-30', 11849.73, { source: 'bank', merchant: 'משכורת' }), true), true);
  console.log('v3.9 red team round 2 tests passed');
}


// v3.9 - a full card number never survives, whatever separates the digits; amounts next to card words survive
{
  const { redactSensitive, cleanField } = await import('../js/sanitize.js');
  for (const s of ['4580  1234  5678  9012', '4580\u00a01234\u00a05678\u00a09012', '4580.1234.5678.9012', '4580/1234/5678/9012', '4580_1234_5678_9012', '٤٥٨٠ ١٢٣٤ ٥٦٧٨ ٩٠١٢', 'כרטיס 4580 - 1234 - 5678 - 9012']) {
    const out = redactSensitive(s).text;
    assert.ok(!/1234|5678/.test(out.replace(/[^\d]/g, ' ')), 'card leaked: ' + JSON.stringify(s) + ' -> ' + JSON.stringify(out));
    assert.ok(out.includes('⟦C9012⟧'), 'the last 4 are kept: ' + out);
  }
  assert.ok(!/1234|5678/.test(cleanField('שופרסל 4580 1234 5678 9012')), 'a name never keeps a card number');
  // amounts next to a card-like word are not eaten
  assert.ok(redactSensitive('מקס סטוק 1200.00').text.includes('1200.00'));
  assert.ok(redactSensitive('GIFT CARD 2500.00').text.includes('2500.00'));
  // dates and normal amounts stay whole
  assert.ok(redactSensitive('12.11.2025 שופרסל 214.90').text.includes('12.11.2025'));
  assert.ok(redactSensitive('1,234.56').text.includes('1,234.56'));
  console.log('v3.9 card cleaning tests passed');
}


// v3.9 - classification never guesses wrong on its own
{
  const { classify, sameBusiness } = await import('../js/categorize.js');
  const { isGenericMerchant } = await import('../js/insights.js');
  const ids = new Set(['super', 'health', 'food', 'other']);
  assert.equal(classify('סופר פארם', { ids }).cat, 'health', 'a pharmacy chain is not a supermarket');
  assert.notEqual(classify('סופר סל', { rules: { 'סופרפארם': 'health' }, ids }).cat, 'health', 'a learned rule for one shop does not stick to another "סופר"');
  assert.equal(sameBusiness('סופר פארם', 'סופר סל'), false);
  assert.equal(sameBusiness('סופר פארם רמת אביב', 'סופר פארם'), true);
  assert.equal(isGenericMerchant('ביטוח ישיר'), false, 'insurance is not the Bit app');
  assert.equal(isGenericMerchant('ביט'), true); assert.equal(isGenericMerchant('העברה בביט'), true);
  console.log('v3.9 classification tests passed');
}


// v3.9 - money moved to savings is never shown as "you went over today"
{
  const { dailyBank } = await import('../js/calc.js');
  const S = { income: 3000, startDay: 1, savings: { mode: 'fixed', value: 0 }, fixed: [], categories: [] }; // 100 a day
  const ex = (d, a) => ({ date: `2026-11-${String(d).padStart(2, '0')}`, amount: a, kind: 'expense', merchant: 'x' });
  const tx = [1, 2, 3, 4, 5, 6, 7, 8].map(d => ex(d, 50));
  const L = { ...S, locks: [{ id: 'l', date: '2026-11-10', amount: 400 }] };
  // the purchase of yesterday arrives AFTER the money was moved: today is not "over", tomorrow is a bit smaller
  const B = dailyBank(L, [...tx, ex(9, 300)], '2026-11', new Date(2026, 10, 10, 21));
  assert.ok(B.balance >= 0, 'not over today because of the move, got ' + B.balance);
  assert.ok(B.tomorrow < 100, 'the gap is taken from the coming days');
  console.log('v3.9 savings move tests passed');
}


// v3.10 - a different salary every month, typed per month
{
  const store = await import('../js/store.js');
  const { incomeOf, monthSummary } = await import('../js/calc.js');
  store.state.settings = store.normalizeSettings({ smooth: false, income: 10000 });
  store.state.tx = [];
  store.setMonthSalary('2026-09', 9200); store.setMonthSalary('2026-10', 11350); store.setMonthSalary('2026-11', 10100);
  const S = store.state.settings, T = store.state.tx;
  assert.equal(store.monthSalary('2026-10'), 11350);
  assert.equal(incomeOf(S, T, '2026-10').income, 11350, 'October is built on its own salary');
  assert.equal(incomeOf(S, T, '2026-11').source, 'actual');
  assert.equal(incomeOf(S, T, '2026-12').estimate, 9200, 'next month: the lowest of the last 3');
  // changing a month replaces, never adds up
  store.setMonthSalary('2026-10', 11000);
  assert.equal(store.monthSalary('2026-10'), 11000); assert.equal(T.filter(t => t.source === 'salary').length, 3);
  // a month that already has the salary from the bank: what is typed IS the salary (the bank row is set aside, not deleted)
  store.state.tx.push({ id: 'b', date: '2026-08-01', merchant: 'משכורת', amount: 9000, kind: 'income', source: 'bank' });
  store.setMonthSalary('2026-08', 9400);
  assert.equal(store.monthSalary('2026-08'), 9400); assert.equal(store.state.tx.find(t => t.id === 'b').ignored, true);
  store.setMonthSalary('2026-08', 0);
  assert.equal(store.monthSalary('2026-08'), 9000, 'clearing the field brings the bank row back');
  // a typed salary is dated on the first day of the budget month, so it never slides into the month before
  assert.equal(store.state.tx.find(t => t.source === 'salary' && t.amount === 10100).date, '2026-11-01');
  store.state.settings = store.normalizeSettings({ smooth: false, income: 10000, startDay: 10 });
  store.setMonthSalary('2026-11', 8000);
  assert.equal(store.state.tx.find(t => t.source === 'salary' && t.amount === 8000).date, '2026-11-10');
  assert.equal(monthSummary(store.state.settings, store.state.tx, '2026-11', new Date(2026, 10, 20)).income, 8000);
  console.log('v3.10 monthly salary tests passed');
}


// v3.10 - a typed salary is the salary: it ends the waiting, and a real one (slip / bank) replaces it, never adds to it
{
  const store = await import('../js/store.js');
  const { incomeOf } = await import('../js/calc.js');
  const inc = (date, amount, x = {}) => ({ id: 'i' + date + amount, date, amount, kind: 'income', ...x });
  store.state.settings = store.normalizeSettings({ smooth: false, income: 10000 });
  store.state.tx = ['08', '09', '10'].map(m => inc(`2026-${m}-01`, 10000, { source: 'bank' }));
  store.setMonthSalary('2026-11', 4000);
  assert.deepEqual([incomeOf(store.state.settings, store.state.tx, '2026-11').income, incomeOf(store.state.settings, store.state.tx, '2026-11').source], [4000, 'actual'], 'a low typed salary is taken as it is');
  // two earners, typed as one total
  store.state.tx = []; for (const m of ['08', '09', '10']) store.state.tx.push(inc(`2026-${m}-01`, 6000, { source: 'bank' }), inc(`2026-${m}-02`, 5000, { source: 'bank' }));
  store.setMonthSalary('2026-11', 9000);
  assert.equal(incomeOf(store.state.settings, store.state.tx, '2026-11').income, 9000);
  assert.equal(store.monthSalary('2026-10'), 11000, 'the list shows the second earner too');
  // the real salary arrives later: the typed one goes away
  store.dropTypedSalary('2026-11');
  assert.equal(store.state.tx.filter(t => t.source === 'salary').length, 0);
  console.log('v3.10 typed salary tests passed');
}


// v3.10 - a salary never moves expenses; purchases land in the month they happened
{
  const store = await import('../js/store.js');
  const { monthSummary } = await import('../js/calc.js');
  const { parseStatement } = await import('../js/paste.js');
  store.state.settings = store.normalizeSettings({ smooth: false, income: 10000, fixed: [{ id: 'f', name: 'דירה', amount: 3000 }] });
  const ex = (date, amount, x = {}) => ({ id: 'e' + date + amount, date, merchant: 'x', amount, kind: 'expense', ...x });
  store.state.tx = [ex('2026-09-12', 400), ex('2026-10-03', 250), ex('2026-10-28', 90), ex('2026-11-02', 610), ex('2026-11-05', 3000, { fixedId: 'f' })];
  const spentOf = () => ['2026-09', '2026-10', '2026-11'].map(k => monthSummary(store.state.settings, store.state.tx, k, new Date(2026, 10, 20)).spent);
  const before = spentOf();
  store.setMonthSalary('2026-09', 8000); store.setMonthSalary('2026-10', 12500); store.setMonthSalary('2026-11', 9100);
  assert.deepEqual(spentOf(), before, 'typing salaries changes no month\'s spending');
  assert.deepEqual(before, [400, 340, 610], 'each purchase counts only in its own month (the fixed one is not "spending")');
  assert.equal(monthSummary(store.state.settings, store.state.tx, '2026-10', new Date(2026, 10, 20)).fixedTotal, 3000, 'fixed expenses count in every month');
  // screenshots: a date read from the screen always wins; a row without a readable date gets the month chosen for the upload
  const today = new Date(2026, 10, 30);
  const rows = parseStatement('ארומה\n12.10.26\n₪30.00\nקפה גרג\n₪18.00', today, '2026-10-31').rows;
  assert.deepEqual(rows.map(r => r.date), ['2026-10-12', '2026-10-12'], 'the second row takes the date above it');
  const lone = parseStatement('קפה גרג\n₪18.00', today, '2026-10-31').rows;
  assert.equal(lone[0].date, '2026-10-31'); assert.equal(lone[0].dateGuessed, true, 'and it is marked for checking');
  assert.equal(parseStatement('קפה גרג\n₪18.00', today).rows[0].date, '2026-11-30', 'no month chosen: today');
  // a date without a year is never pushed into the future
  assert.equal(parseStatement('ארומה\n28.11\n₪30.00', today).rows[0].date, '2026-11-28');
  assert.equal(parseStatement('ארומה\n02.12\n₪30.00', today).rows[0].date, '2025-12-02', 'December, read in November = last year');
  console.log('v3.10 month placement tests passed');
}


// v3.11 - typing a salary corrects the month, also when a slip or the bank already gave one (lower or higher)
{
  const store = await import('../js/store.js');
  const { incomeOf } = await import('../js/calc.js');
  store.state.settings = store.normalizeSettings({ smooth: false, income: 12000 });
  store.state.tx = [
    { id: 'p1', date: '2026-10-01', merchant: 'משכורת', amount: 12000, kind: 'income', source: 'payslip' },
    { id: 'b1', date: '2026-10-29', merchant: 'משכורת חברה', amount: 11800, kind: 'income', source: 'bank' },
  ];
  const S = () => store.state.settings, T = () => store.state.tx;
  store.setMonthSalary('2026-10', 11350);
  assert.equal(store.monthSalary('2026-10'), 11350, 'lower than the slip'); assert.equal(incomeOf(S(), T(), '2026-10').income, 11350);
  store.setMonthSalary('2026-11', 10900);
  assert.equal(incomeOf(S(), T(), '2026-11').income, 10900, 'lower than an early bank salary');
  store.setMonthSalary('2026-11', 12600);
  assert.equal(incomeOf(S(), T(), '2026-11').income, 12600, 'and higher');
  assert.equal(T().filter(t => t.source === 'salary').length, 2, 'one typed row per month');
  assert.equal(T().length, 4, 'nothing is deleted');
  store.setMonthSalary('2026-10', 0);
  assert.equal(incomeOf(S(), T(), '2026-10').income, 12000, 'clearing brings the slip back');
  console.log('v3.11 salary correction tests passed');
}


// v3.11 - a changing salary: every month plans with a cautious BASE; a higher salary fills a CUSHION, a lower one takes from it
{
  const { incomeOf, monthSummary } = await import('../js/calc.js');
  const { normalizeSettings } = await import('../js/store.js');
  const S = { income: 10000, startDay: 1, savings: { mode: 'fixed', value: 0 }, fixed: [], categories: [], smooth: true, baseIncome: 10000 };
  const sal = (date, amount) => ({ id: 's' + date, date, amount, kind: 'income', source: 'bank', merchant: 'משכורת' });
  // Sep 11,000 (+1,000 to the cushion), Oct 10,500 (+500), Nov 9,000 (-1,000 from the cushion)
  const T = [sal('2026-09-01', 11000), sal('2026-10-01', 10500), sal('2026-11-01', 9000)];
  let r = incomeOf(S, T, '2026-09'); assert.deepEqual([r.income, r.cushion], [10000, 1000], 'a higher salary: the month plans with the base, the extra is set aside');
  r = incomeOf(S, T, '2026-10'); assert.deepEqual([r.income, r.cushion], [10000, 1500]);
  r = incomeOf(S, T, '2026-11'); assert.deepEqual([r.income, r.cushion], [10000, 500], 'a lower salary: the gap comes from the cushion');
  // December's salary has not arrived yet: the month still plans with the base (no waiting, no surprise)
  r = incomeOf(S, T, '2026-12'); assert.deepEqual([r.income, r.source, r.cushion], [10000, 'estimate', 500]);
  // a low salary with too little in the cushion: the month gets what there is
  r = incomeOf(S, [...T, sal('2026-12-01', 8000)], '2026-12'); assert.deepEqual([r.income, r.cushion], [8500, 0]);
  // the cushion holds up to one base salary; beyond that the extra is the month's to spend
  const rich = [sal('2026-08-01', 16000), sal('2026-09-01', 16000), sal('2026-10-01', 16000)];
  r = incomeOf(S, rich, '2026-09'); assert.deepEqual([r.income, r.cushion], [12000, 10000], 'the cushion is full: the rest is spendable');
  // small extra income is still added on top
  r = incomeOf(S, [...T, { id: 'x', date: '2026-11-12', amount: 300, kind: 'income', merchant: 'ביט' }], '2026-11'); assert.equal(r.income, 10300);
  // no base typed: the base is the lowest salary of the last 3 months
  const auto = { ...S, baseIncome: 0 };
  assert.equal(incomeOf(auto, T, '2026-12').base, 9000);
  // spending is never touched by any of this
  const withSpend = [...T, { id: 'e', date: '2026-11-05', amount: 700, kind: 'expense', merchant: 'x' }];
  assert.equal(monthSummary(S, withSpend, '2026-11', new Date(2026, 10, 20)).spent, 700);
  // the setting: on by default in the app; off keeps the old rule (each month = its own salary)
  assert.equal(normalizeSettings({}).smooth, true); assert.equal(normalizeSettings({ smooth: false }).smooth, false);
  assert.equal(normalizeSettings({ baseIncome: '9500' }).baseIncome, 9500);
  assert.equal(incomeOf({ ...S, smooth: false }, T, '2026-09').income, 11000);
  console.log('v3.11 base and cushion tests passed');
}

// v3.12 - the Isracard monthly PDF is read by its own table layout (not by the screenshot reader)
{
  const { parseIsracardStatement, isIsracardStatement, branchCategory } = await import('../js/isracard.js');
  const text = [
    'לוגו קבוצת ישראכרט . טלפון 6272 *',
    'פרוט פעולותיך לתאריך: 02/11/26',
    'סוג כרטיס: פלטינה מאסטרקארד | כרטיס שמסתיים בספרות: 1234 | מספר חשבון לחיוב במטבע ישראלי:',
    '12-345-6789012/100',
    'רכישות בחו"ל',
    'תאריך שם בית העסק סכום מקורי סכום ב-$ תאריך המרה שער סכום עמלה סכום החיוב',
    '02/10/26 ל HTTPS://WWW.TICKET € 02/10/26 3.4419 2.07 84.68',
    'TRENTO',
    '**פ . עמלה: %עמלה: 2.500 I עמלה ברוטו: 2.07 ₪ I %הנחה : 0.00 I סך הנחה : 0.00 ₪',
    '02/10/26 א PAYPAL *SHOPNAME ₪ 36.16',
    'סה"כ עמלות : 119.26 ₪ . מע"מ בשיעור 0% : 0 ₪ . סה"כ כולל מע"מ 119.26 ₪ .',
    'עמוד 2 מתוך 4',
    'עסקות שחויבו / זוכו - בארץ',
    'תאריך כרטיס שם בית עסק ענף סכום סכום פירוט נוסף',
    '02/10/26 תש . נייד טיב טעם ארלוזרוב ת"א מכולת/סופר 52.43 52.43',
    '03/10/26 תש . נייד מתחת לעץ בעמ שונות 15.00 -15.00 זיכוי',
    '04/10/26 לא הוצג WOLT מסעדות/קפה 72.87 72.87',
    '07/10/26 לא הוצג עירית חיפה תש\' רשויות 100.00 100.00',
    '21/10/26 תש . נייד מרחבים טל בע"מ שירותי רכב 100.00 100.00',
    '22/10/26 תש . נייד איקאה נתניה ריהוט 1,200.00 400.00 תשלום 1 מתוך 3',
    '02/11/26 4,925.43',
    'דמי כרטיס /הנפקה 16.86 ₪',
    '19.90 סה"כ כולל מע"מ',
    'סה"כ חיוב לתאריך 02/11/26 4,925.43',
    'לשלם מהטלפון הנייד זה בטוח, מהיר ונוח וגם בלי קוד סודי .',
  ].join('\n');
  assert.equal(isIsracardStatement(text), true);
  const { rows, chargeDate } = parseIsracardStatement(text);
  assert.equal(chargeDate, '2026-11-02');
  assert.equal(parseIsracardStatement(text).statementTotal, 4925.43, 'the total the statement prints');
  const sig = rows.map(r => `${r.date}|${r.merchant}|${r.amount}|${r.foreign ? 'fx' : ''}|${r.installment || ''}`);
  assert.deepEqual(sig, [
    '2026-10-02|HTTPS://WWW.TICKET|84.68|fx|', '2026-10-02|PAYPAL *SHOPNAME|36.16|fx|',
    '2026-10-02|טיב טעם ארלוזרוב ת"א|52.43||', '2026-10-03|מתחת לעץ בעמ|-15||', '2026-10-04|WOLT|72.87||',
    '2026-10-07|עירית חיפה תש\'|100||', '2026-10-21|מרחבים טל בע"מ|100||', '2026-10-22|איקאה נתניה|400||1/3',
    '2026-11-02|דמי כרטיס|19.9||',
  ], 'every purchase once, the charge amount, no fee lines, no totals, no "תש . נייד" in names');
  assert.ok(rows.every(r => r.card === '1234'), 'the card of the statement');
  assert.ok(!JSON.stringify(rows).includes('6789012'), 'no account number');
  assert.equal(branchCategory('מכולת/סופר'), 'super'); assert.equal(branchCategory('מסעדות/קפה'), 'food'); assert.equal(branchCategory('שונות'), null);
  console.log('v3.12 Isracard statement tests passed');
}

// v3.12.1: the "change code" screen counts wrong codes like the lock screen (it could be used to guess the code)
{
  const { afterTry } = await import('../js/vault.js');
  const now = 1_000_000;
  let m = { fails: 0, lockUntil: 0 };
  for (let i = 1; i <= 4; i++) { m = afterTry(m, false, now); assert.equal(m.fails, i); assert.equal(m.lockUntil, 0, 'no wait before 5 wrong codes'); }
  m = afterTry(m, false, now); assert.equal(m.lockUntil, now + 30000, '5th wrong code: wait 30 seconds');
  m = afterTry(m, false, now); assert.equal(m.lockUntil, now + 60000, 'the wait doubles');
  for (let i = 0; i < 20; i++) m = afterTry(m, false, now);
  assert.equal(m.lockUntil, now + 3600000, 'never more than an hour');
  m = afterTry({ ...m, salt: 'x' }, true, now); assert.equal(m.fails, 0); assert.equal(m.lockUntil, 0); assert.equal(m.salt, 'x', 'the rest of meta is kept');
  const src = (await import('node:fs')).readFileSync(new URL('../js/vault.js', import.meta.url), 'utf8');
  const cp = src.slice(src.indexOf('export async function changePass'), src.indexOf('export function lock()'));
  assert.ok(cp.includes('tryCode('), 'changePass goes through the same brake as unlock');
  console.log('v3.12.1 change-code brake tests passed');
}

// v3.13: Isracard app screenshots - the date sits UNDER the shop line, next to a label ("01.12.26 אתר חו"ל").
// Texts below are the real on-device OCR output of the user's two screenshots (Dec 2026).
{
  const { parseStatement, repairDate } = await import('../js/paste.js');
  const today = new Date('2026-12-03T12:00');
  const shot2 = 'מבר דצמבר ינואר 27 פברואר Yn\nכרטיס 3315 FLYCARD\n833.39 חיוב קרוב ב-02.01\n,\nמתוך מסגרת של: 48,000\nיתרה פנויה: ו6.ו₪47,54\n...\nעסקאות למועד חיוב קרוב\nANTHROPIC 33.39\n01.12.26 אתר חו"ל\nחזרה למעלה 4\nרת א 1 וטיים 6\nהנתונים נכונים 7תאריך 03/ ולא סופיים';
  const shot3 = 'Q\n3315 CARD FLY\nany | עסקאות למועד חיוב\nANTHROPIC 33.39\n0112.26 אתר חו"ל\nחזרה למעלה A\n4 כ ®';
  for (const [name, text] of [['shot2', shot2], ['shot3', shot3]]) {
    const rows = parseStatement(text, today).rows;
    assert.equal(rows.length, 1, name + ': one purchase, no fake rows ("חיוב קרוב", "אתר חו"ל" 112.26)');
    assert.deepEqual([rows[0].merchant, rows[0].amount, rows[0].date, rows[0].dateGuessed, rows[0].card], ['ANTHROPIC', 33.39, '2026-12-01', false, '3315'], name);
    assert.equal(rows[0].suspect, false, name + ': nothing to check');
  }
  // the same layout with several purchases: each date goes to the purchase above it
  const many = parseStatement('ארומה תל אביב ₪30.00\n28.11.26 תל אביב\nANTHROPIC ₪33.39\n01.12.26 אתר חו"ל\nשופרסל ₪120.50\n02.12.26 תשלום 1 מתוך 3', today).rows;
  assert.deepEqual(many.map(r => [r.merchant, r.amount, r.date]), [['ארומה תל אביב', 30, '2026-11-28'], ['ANTHROPIC', 33.39, '2026-12-01'], ['שופרסל', 120.5, '2026-12-02']]);
  assert.equal(many[2].installment, '1/3');
  // the older layout (date line, then shop + amount) still works
  const old = parseStatement('28.11.26\nארומה ₪30.00\n01.12.26\nקפה גרג ₪18.00', today).rows;
  assert.deepEqual(old.map(r => [r.merchant, r.date]), [['ארומה', '2026-11-28'], ['קפה גרג', '2026-12-01']]);
  // a dot-less date at the start of a line of words is repaired; a price after a name is not touched
  assert.equal(repairDate('0112.26 אתר חו"ל', today), '01.12.26 אתר חו"ל');
  assert.equal(repairDate('קפה 2411.26', today), 'קפה 2411.26');
  assert.equal(repairDate('1530.00 ארומה ₪', today), '1530.00 ארומה ₪');
  console.log('v3.13 Isracard app screenshot tests passed');
}

// ---- v3.14 shared accounts: three-way join and the locked box ----
{
  const { mergeData, pick, sameShared } = await import('../js/merge.js');
  const { syncOnce, newRoom, inviteOf, parseInvite, seal, open } = await import('../js/sync.js');
  const t = (id, amount, extra = {}) => ({ id, date: '2026-12-01', merchant: 'm' + id, amount, kind: 'expense', category: 'other', ...extra });
  const base = { settings: { income: 10000, rules: { a: 'super' }, goals: [{ id: 'g1', saved: 0 }], autoLockMin: 5 }, tx: [t('1', 10), t('2', 20), t('3', 30)] };
  const mine = { settings: { income: 10000, rules: { a: 'super', b: 'food' }, goals: [{ id: 'g1', saved: 100 }], autoLockMin: 1 }, tx: [t('1', 11), t('2', 20), t('4', 40)] }; // edit 1, delete 3, add 4
  const hers = { settings: { income: 12000, rules: { a: 'fun' }, goals: [{ id: 'g1', saved: 0 }, { id: 'g2', saved: 5 }], autoLockMin: 30 }, tx: [t('1', 10), t('3', 33), t('5', 50)] }; // delete 2, edit 3, add 5
  const m = mergeData(base, mine, hers);
  const byId = Object.fromEntries(m.tx.map(x => [x.id, x.amount]));
  assert.deepEqual(byId, { '1': 11, '3': 33, '4': 40, '5': 50 }, 'my edit + her edit + both adds; her delete of 2 counts; my delete of 3 loses to her edit');
  assert.equal(m.settings.income, 12000, 'only she changed the income');
  assert.deepEqual(m.settings.rules, { a: 'fun', b: 'food' }, 'learned shops join');
  assert.deepEqual(m.settings.goals, [{ id: 'g1', saved: 100 }, { id: 'g2', saved: 5 }]);
  assert.equal(m.settings.autoLockMin, 1, "one phone's lock timer never comes from the other");
  assert.equal(pick(1, 2, 3), 2, 'a real clash keeps this phone');
  // first join (no base): nothing is lost from either side, and an empty new account takes everything
  assert.equal(mergeData(null, mine, hers).tx.length, 5);
  assert.deepEqual(mergeData(null, null, hers).settings, { ...hers.settings, autoLockMin: undefined } && Object.fromEntries(Object.entries(hers.settings).filter(([k]) => k !== 'autoLockMin')));
  assert.ok(sameShared({ settings: { a: 1, autoLockMin: 1 }, tx: [] }, { settings: { a: 1, autoLockMin: 30 }, tx: [] }));

  // invite codes
  const r = newRoom(), code = inviteOf(r);
  assert.deepEqual(parseInvite(`הזמנה לחשבון "דירה"\nמדביקים\n${code}\n`), r, 'the code is found inside a whole message');
  assert.equal(parseInvite('SW1-abc'), null);
  // the box opens only with its own key, and only for its own id
  const blob = await seal(r, { data: { x: 1 } });
  assert.ok(!blob.includes('"x"'), 'the server sees no data');
  assert.deepEqual(await open(r, blob), { data: { x: 1 } });
  await assert.rejects(open({ ...newRoom(), room: r.room }, blob), 'another key cannot open it');
  await assert.rejects(open({ ...r, room: newRoom().room }, blob), 'a box moved to another id does not open');

  // two phones and a fake server, including a write race
  const store = new Map();
  const srv = {
    async get(id) { return store.get(id) ? { ...store.get(id) } : null; },
    async put(id, secret, ver, b) {
      const cur = store.get(id);
      if (ver === 0) { if (cur) return -1; store.set(id, { ver: 1, blob: b, secret }); return 1; }
      if (!cur || cur.secret !== secret || cur.ver !== ver) return -1;
      store.set(id, { ver: ver + 1, blob: b, secret }); return ver + 1;
    },
  };
  const phone = data => { const p = { data, base: null }; p.io = o => ({ ...o, meta: { name: 'דירה', icon: 'house-line' }, local: async () => p.data, base: async () => p.base, save: async d => { p.data = d; }, saveBase: async d => { p.base = JSON.parse(JSON.stringify(d)); } }); return p; };
  const A = phone({ v: 1, settings: { income: 9000 }, tx: [t('a1', 100)] });
  const B = phone(null);
  await syncOnce(r, A.io({}), srv);                         // A creates the box
  const jb = await syncOnce(r, B.io({ joining: true }), srv); // B joins
  assert.equal(jb.meta.name, 'דירה');
  assert.deepEqual(B.data.tx.map(x => x.id), ['a1']); assert.equal(B.data.settings.income, 9000);
  A.data = { ...A.data, tx: [...A.data.tx, t('a2', 5)] };
  B.data = { ...B.data, tx: [...B.data.tx.filter(x => x.id !== 'a1'), t('b1', 7)] };
  // B writes between A's read and A's write: A must read again and join again
  const realPut = srv.put; let raced = false;
  srv.put = async (...args) => { if (!raced) { raced = true; await syncOnce(r, B.io({ hadRemote: true }), { get: srv.get, put: realPut }); } return realPut(...args); };
  await syncOnce(r, A.io({ hadRemote: true }), srv); srv.put = realPut;
  await syncOnce(r, B.io({ hadRemote: true }), srv);
  const ids = p => p.data.tx.map(x => x.id).sort().join();
  assert.equal(ids(A), 'a2,b1', 'A: B deleted a1 and added b1, A added a2');
  assert.equal(ids(B), ids(A), 'both phones end the same');
  // a wrong write code cannot overwrite the box
  assert.equal(await srv.put(r.room, 'wrong', store.get(r.room).ver, 'x'), -1);
  // the other phone stopped sharing: nothing here is deleted
  store.clear();
  assert.deepEqual(await syncOnce(r, A.io({ hadRemote: true }), srv), { gone: true });
  assert.equal(ids(A), 'a2,b1');
  assert.deepEqual(await syncOnce(newRoom(), B.io({ joining: true }), srv), { gone: true }, 'a code with no box');
  // red team fixes: an old box is never used to delete; a newer app version's box is not joined
  const R2 = newRoom(); store.clear();
  const C = phone({ v: 1, settings: {}, tx: [t('c1', 1)] });
  await syncOnce(R2, C.io({}), srv);
  const oldBlob = store.get(R2.room).blob;
  C.data = { ...C.data, tx: [...C.data.tx, t('c2', 2)] }; await syncOnce(R2, C.io({ hadRemote: true }), srv);
  store.set(R2.room, { ...store.get(R2.room), blob: oldBlob }); // the server goes back in time
  await assert.rejects(syncOnce(R2, C.io({ hadRemote: true }), srv), e => e.code === 'old');
  assert.equal(ids(C), 'c1,c2', 'nothing deleted by an old box');
  store.set(R2.room, { ...store.get(R2.room), blob: await seal(R2, { fmt: 99, n: 50, data: {} }) });
  await assert.rejects(syncOnce(R2, C.io({ hadRemote: true }), srv), e => e.code === 'update');
  // a refused write is not retried as a clash
  store.clear(); await syncOnce(R2, C.io({}), srv);
  C.data = { ...C.data, tx: [t('c3', 3)] };
  await assert.rejects(syncOnce(R2, C.io({ hadRemote: true }), { get: srv.get, put: async () => -2 }), e => e.code === 'denied');
  // what is typed while a sync runs is kept: the result is joined again with "now" (as accounts.js does)
  const atStart = { settings: {}, tx: [t('1', 1)] }, now = { settings: {}, tx: [t('1', 1), t('typed', 9)] }, fromSync = { settings: {}, tx: [t('1', 1), t('other', 5)] };
  assert.deepEqual(mergeData(atStart, now, fromSync).tx.map(x => x.id).sort(), ['1', 'other', 'typed']);
  console.log('v3.14 shared account tests passed');
}

// ---- v3.14.1 "כסף נצבר" (carryOver, only an account that chose it) ----
{
  const { carryIn, dailyBank } = await import('../js/calc.js');
  const { carryMonths } = await import('../js/insights.js');
  const S = { income: 3000, startDay: 1, savings: { mode: 'percent', value: 0 }, fixed: [], categories: [{ id: 'other' }], carryOver: true };
  const ex = (date, amount) => ({ id: date + amount, date, merchant: 'x', amount, kind: 'expense', category: 'other' });
  const salary = date => ({ id: 's' + date, date, merchant: 'משכורת', amount: 3000, kind: 'income', source: 'salary' });
  const tx = [salary('2026-09-01'), ex('2026-09-01', 2000), salary('2026-10-01'), ex('2026-10-03', 3500), salary('2026-12-01'), ex('2026-12-02', 100)];
  const today = new Date(2026, 11, 7);
  assert.equal(carryIn(S, tx, '2026-10', today), 1000, 'September left 1000');
  assert.equal(carryIn(S, tx, '2026-12', today), 500, 'October: 3000 + 1000 carried - 3500 = 500; November has no records and is skipped');
  const D = monthSummary(S, tx, '2026-12', today);
  assert.equal(D.carry, 500); assert.equal(D.available, 3500, 'the month has its salary plus what was carried');
  const off = monthSummary({ ...S, carryOver: false }, tx, '2026-12', today);
  assert.equal(off.carry, 0); assert.equal(off.available, 3000, 'an account without the option is exactly as before');
  const Bon = dailyBank(S, tx, '2026-12', today), Boff = dailyBank({ ...S, carryOver: false }, tx, '2026-12', today);
  assert.ok(Bon.base > Boff.base, 'the daily goes up with the carried money');
  assert.ok(Math.abs(Bon.base - 3500 / 31) < 0.01);
  assert.deepEqual(carryMonths(S, tx, '2026-12', today).map(m => [m.key, m.own]), [['2026-10', -500], ['2026-09', 1000]]);
  // an overspent month carries a minus into the next one
  const tx2 = [salary('2026-11-01'), ex('2026-11-01', 3400), salary('2026-12-01'), ex('2026-12-02', 50)];
  assert.equal(monthSummary(S, tx2, '2026-12', today).carry, -400);
  console.log('v3.14.1 carry-over tests passed');
}

// ---- v3.14.2 first month: days with no records raise the daily, they are not lost ----
{
  const { dailyBank } = await import('../js/calc.js');
  const S = { income: 2200, fixedSalary: true, startDay: 1, savings: { mode: 'percent', value: 0 }, fixed: [{ id: 'f', name: 'שכר דירה', amount: 1230 }], categories: [{ id: 'other' }] };
  const tx = [{ id: 'a', date: '2026-12-07', merchant: 'x', amount: 97, kind: 'expense', category: 'other' }];
  const today = new Date(2026, 11, 7, 12);
  const A = monthSummary(S, tx, '2026-12', today);
  assert.equal(A.available, 970); assert.equal(A.skipDays, 6);
  assert.equal(A.remaining, 873, 'the whole month\'s money is there: 970 - 97');
  const B = dailyBank(S, tx, '2026-12', today);
  assert.ok(Math.abs(B.daily - 970 / 25) < 0.01, 'the 6 days before the first record give their share to the 25 days from the 7th');
  assert.equal(B.saved, 0, 'no fake "saved" for days nobody recorded');
  assert.ok(Math.abs(B.saved + B.daily * B.daysLeft - (B.remaining + B.spentToday)) < 0.05, 'saved + daily x days left = what was left this morning');
  console.log('v3.14.2 first month tests passed');
}

// ---- v3.14.1 fixed salary: plan every month with it, no "estimated" ----
{
  const S0 = { income: 10000, startDay: 1, savings: { mode: 'percent', value: 0 }, fixed: [], categories: [{ id: 'other' }], smooth: true };
  const sal = (date, amount) => ({ id: 's' + date, date, merchant: 'משכורת', amount, kind: 'income', source: 'bank' });
  const tx = [sal('2026-09-01', 7000), sal('2026-10-01', 11000), sal('2026-11-01', 9000)];
  const today = new Date(2026, 11, 3);
  const est = monthSummary(S0, tx, '2026-12', today);
  assert.equal(est.income, 7000, 'not fixed: the cautious estimate (lowest of the last 3)');
  const fx = monthSummary({ ...S0, fixedSalary: true }, tx, '2026-12', today);
  assert.equal(fx.income, 10000); assert.equal(fx.incomeSource, 'fixed', 'fixed: the salary that was typed, not "estimated"');
  const came = monthSummary({ ...S0, fixedSalary: true }, [...tx, sal('2026-12-01', 10400)], '2026-12', today);
  assert.equal(came.income, 10400); assert.equal(came.incomeSource, 'actual', 'the real salary still wins once it arrives');
  assert.equal(monthSummary({ ...S0, income: 0, fixedSalary: true }, tx, '2026-12', today).income, 7000, 'fixed without a typed salary = as before');
  console.log('v3.14.1 fixed salary tests passed');
}

// ---- v3.15 uploads: one save = one upload, old rows grouped by time; the upload id survives a sync ----
{
  const { uploadsOf } = await import('../js/uploads.js');
  const row = (id, added, extra = {}) => ({ id, date: '2026-12-10', merchant: 'x', amount: 10, kind: 'expense', source: 'screenshot', added, ...extra });
  const tx = [
    row('a1', 1000, { batch: 'B1' }), row('a2', 1001, { batch: 'B1' }), row('a3', 1002, { batch: 'B1' }),
    row('b1', 9000, { batch: 'B2', source: 'file' }),
    row('o1', 500), row('o2', 501), row('o3', 502),          // an old upload (no batch): consecutive stamps
    row('o4', 700),                                            // another old upload, 200ms later
    row('m1', 1001, { source: 'manual' }),                     // typed by hand: never an upload
    row('s1', 1001, { source: 'salary', kind: 'income' }), row('p1', 1001, { source: 'payslip', kind: 'income' }),
  ];
  const U = uploadsOf(tx);
  assert.deepEqual(U.map(u => u.rows.map(t => t.id).join(',')), ['b1', 'a1,a2,a3', 'o4', 'o1,o2,o3'], 'newest first, typed rows left out');
  assert.equal(U[0].source, 'file');
  assert.deepEqual(uploadsOf([]), []); assert.deepEqual(uploadsOf(null), []);
  const { mergeData } = await import('../js/merge.js');
  const m = mergeData(null, { settings: {}, tx: [row('a1', 1000, { batch: 'B1' })] }, { settings: {}, tx: [] });
  assert.equal(m.tx[0].batch, 'B1', 'the upload id goes through a sync');
  const base = { settings: {}, tx: [row('a1', 1000, { batch: 'B1' }), row('a2', 1001, { batch: 'B1' })] };
  const del = mergeData(base, { settings: {}, tx: [] }, base);
  assert.equal(del.tx.length, 0, 'an upload deleted on this phone is deleted on the shared account too');
  console.log('v3.15 uploads tests passed');
}

// ---- ids from a backup or a shared account cannot carry HTML; links between rows survive ----
{
  const { normalizeSettings, normalizeTx, defaultSettings } = await import('../js/store.js');
  const bad = '"><meta http-equiv=refresh content="0;url=//x.y">';
  const N = normalizeSettings({ fixed: [{ id: bad, amount: 1 }], goals: [{ id: bad }], categories: [{ id: bad, name: 'x' }], rules: { shop: bad } });
  for (const id of [N.fixed[0].id, N.goals[0].id, N.categories[0].id, N.rules.shop]) assert.ok(!/[<>"'&=\s]/.test(id), 'no HTML in an id');
  const t = normalizeTx({ date: '2026-12-01', amount: 5, category: bad, fixedId: bad });
  assert.equal(t.fixedId, N.fixed[0].id); assert.ok(N.categories[0].id.startsWith(t.category), 'the row still points to its category');
  assert.deepEqual(normalizeSettings(defaultSettings()).categories.map(c => c.id), defaultSettings().categories.map(c => c.id), 'normal ids do not change');
  assert.equal(normalizeSettings({ goals: [{ id: 'a1b2c3d4e5f60718' }] }).goals[0].id, 'a1b2c3d4e5f60718');
  assert.equal(normalizeTx({ date: ['2026-12-01'], amount: 5 }), null, 'a date that is not text is rejected, not a crash');
  assert.equal(normalizeTx({ date: '2026-12-01', amount: 5 }).fixedId, null);
  console.log('safe ids tests passed');
}
