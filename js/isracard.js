// Reads the monthly Isracard statement (PDF "פירוט פעולותיך") line by line, the way the bank itself lays it out.
// Domestic:  "02/10/26 תש . נייד טיב טעם ארלוזרוב ת"א מכולת/סופר 52.43 52.43 [זיכוי | תשלום 2 מתוך 3]"
//            date, how the card was used, shop, branch, deal amount, CHARGE amount, details.
// Abroad:    "02/10/26 ל HTTPS://WWW.TICKET € 02/10/26 3.4419 2.07 84.68"  - the last number is the shekel charge.
// Fee lines ("**פ . עמלה"), city lines, totals, ads and the legal text are not purchases and are skipped.
// Card and account numbers are removed first by sanitize.js, like every other import.
import { redactSensitive } from './sanitize.js';

const DATE = /^(\d{2})\/(\d{2})\/(\d{2})\s+/;
const MONEY = /^-?\d{1,3}(?:,\d{3})*\.\d{2}-?$/;
const HOW = /^(?:תש\s*\.\s*נייד|תשלום\s+בנייד|לא\s+הוצג|הוצג|טלפוני|אינטרנט|הוראת\s+קבע|מוצג)\s+/;
// Isracard's branch names (the 'ענף' column): kept as a hint for the category, never as part of the shop name
const BRANCH_CAT = [
  [/^מכולת\/סופר$|^מזון/, 'super'], [/^מסעדות\/קפה$|^מסעדות|^מזון מהיר/, 'food'], [/^דלק$|^רכב$|^שירותי רכב$|^תחבורה|^חניה/, 'transport'],
  [/^פארמה$|^בריאות|^רפואה|^אופטיקה/, 'health'], [/^הלבשה$|^הנעלה|^אופנה/, 'shopping'], [/^תקשורת|^סלולר/, 'subs'],
  [/^ריהוט|^מוצרי חשמל|^בית|^חשמל$|^רשויות$/, 'home'], [/^בידור|^פנאי|^תיירות|^ספורט/, 'fun'],
];
const BRANCH_ONE = /^(?:שונות|דלק|רכב|רשויות|פארמה|הלבשה|הנעלה|תקשורת|ביטוח|חשמל|ספרים|צעצועים|קוסמטיקה|תכשיטים|אופטיקה|ספורט|בריאות|חינוך|בידור|תיירות|ריהוט|מזון|פנאי|אופנה|סלולר|תחבורה|חניה)$/;
const BRANCH_TWO = /^(?:שירותי רכב|מוצרי חשמל|מזון מהיר|ציוד משרדי|שירותים פיננסיים)$/;

const iso = (d, m, y) => `20${y}-${m}-${d}`;
const num = s => { const neg = /-/.test(s); const n = parseFloat(s.replace(/[,\-]/g, '')); return neg ? -n : n; };

/** Is this the text of an Isracard monthly statement? */
export const isIsracardStatement = text => /ישראכרט/.test(text) && /(עסקות שחויבו|רכישות בחו"ל|פרוט פעולותיך|פירוט פעולותיך)/.test(text);

/** Returns { rows, removed, chargeDate } in the same shape as paste.js parseStatement rows. */
export function parseIsracardStatement(text) {
  const { text: safe, removed } = redactSensitive(text);
  const card = (String(text).match(/כרטיס שמסתיים בספרות:?\s*(\d{4})/) || [])[1] || null; // only the last 4, as everywhere
  const cd = safe.match(/פרוט פעולותיך לתאריך:?\s*(\d{2})\/(\d{2})\/(\d{2})/) || safe.match(/פירוט פעולותיך לתאריך:?\s*(\d{2})\/(\d{2})\/(\d{2})/);
  const chargeDate = cd ? iso(cd[1], cd[2], cd[3]) : null;
  const rows = [];
  let abroad = false;
  for (const raw of safe.split(/\n+/)) {
    const line = raw.replace(/[‎‏‪-‮⁦-⁩]/g, '').replace(/\s+/g, ' ').trim();
    if (/רכישות בחו"ל|עסקות.*בחו"ל/.test(line)) { abroad = true; continue; }
    if (/בארץ/.test(line) && /עסקות|רכישות/.test(line)) { abroad = false; continue; }
    const m = line.match(DATE); if (!m) continue;
    const date = iso(m[1], m[2], m[3]);
    let rest = line.slice(m[0].length);
    const tok = rest.split(' ');
    const moneyIdx = tok.map((t, i) => (MONEY.test(t) ? i : -1)).filter(i => i >= 0);
    if (!moneyIdx.length) continue;
    if (abroad || /[€$£]|\s₪\s/.test(rest)) {
      // abroad: "<type letter> SHOP NAME <currency> [conversion date] [rate] [fee] CHARGE"
      const cur = tok.findIndex(t => /^[€$£₪]$/.test(t));
      if (cur < 1) continue;
      const nameTok = tok.slice(/^[֐-׿]$/.test(tok[0]) ? 1 : 0, cur);
      const merchant = nameTok.join(' ').trim();
      const amount = num(tok[moneyIdx[moneyIdx.length - 1]]);
      if (!merchant || !(Math.abs(amount) > 0)) continue;
      rows.push({ date, chargeDate, card, merchant, amount, foreign: tok[cur] !== '₪' || abroad, installment: null, kind: undefined, branch: null });
      continue;
    }
    // domestic: the two last amounts are the deal and the charge; the charge is what left the account this month
    if (moneyIdx.length < 2) continue; // "02/11/26 4,925.43" is the month's total, not a purchase
    const first = moneyIdx[moneyIdx.length - 2], last = moneyIdx[moneyIdx.length - 1];
    let amount = num(tok[last]);
    const details = tok.slice(last + 1).join(' ');
    let words = tok.slice(0, first).join(' ').replace(HOW, '').trim().split(' ');
    let branch = null;
    const two = words.slice(-2).join(' ');
    if (words.length > 2 && BRANCH_TWO.test(two)) { branch = two; words = words.slice(0, -2); }
    else if (words.length > 1 && (/\//.test(words[words.length - 1]) || BRANCH_ONE.test(words[words.length - 1]))) { branch = words.pop(); }
    const merchant = words.join(' ').trim();
    if (!merchant) continue;
    if (/זיכוי|החזר/.test(details) || /זיכוי/.test(merchant)) amount = -Math.abs(amount);
    const inst = details.match(/תשלום\s*(\d+)\s*(?:מתוך|מ-?)\s*(\d+)/);
    rows.push({ date, chargeDate, card, merchant, amount, foreign: false, installment: inst ? `${inst[1]}/${inst[2]}` : null, kind: undefined, branch });
  }
  // the yearly/monthly card fee is a real charge of this month
  // the card fee is a real charge of this month - with its VAT ("19.90 סה"כ כולל מע"מ"), not the bare 16.86
  const fee = safe.match(/דמי כרטיס\s*\/?\s*הנפקה\s*([\d,]+\.\d{2})/);
  const feeVat = safe.match(/([\d,]+\.\d{2})\s*סה"כ כולל מע"מ/);
  if (fee && chargeDate) rows.push({ date: chargeDate, chargeDate, card, merchant: 'דמי כרטיס', amount: num(feeVat ? feeVat[1] : fee[1]), foreign: false, installment: null, kind: undefined, branch: null });
  // what the statement itself says it charges: lets the review screen show that every line was read
  const totals = [...safe.matchAll(/סה"כ חיוב לתאריך\s*\d{2}\/\d{2}\/\d{2}\s*([\d,]+\.\d{2})/g)].map(x => num(x[1]));
  const statementTotal = totals.length ? Math.round(totals.reduce((a, v) => a + v, 0) * 100) / 100 : null;
  return { rows, removed, chargeDate, statementTotal };
}

/** The category the statement's own branch suggests (used only when nothing better is known). */
export function branchCategory(branch) {
  if (!branch) return null;
  for (const [re, cat] of BRANCH_CAT) if (re.test(branch)) return cat;
  return null;
}
