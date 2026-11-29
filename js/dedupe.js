// Finds purchases that were already saved, or that appear again in another screenshot.
// Screenshots usually overlap (you scroll and take another one), and OCR can read a name slightly differently,
// so names are compared loosely. Two identical purchases inside ONE screenshot are both kept (two coffees are real).
import { normMerchant } from './calc.js';
import { stripPlace } from './paste.js';

function bigrams(s) { const out = new Map(); for (let i = 0; i < s.length - 1; i++) { const g = s.slice(i, i + 2); out.set(g, (out.get(g) || 0) + 1); } return out; }
/** How alike two shop names are (0..1). The city is ignored, and a short name inside a longer one ("ביט" in "ביטוח") is not a match. */
export function similarity(a, b) {
  // the city and generic words ("סופר", "מסעדת") say nothing about which shop it is; O/0 and l/1 are common misreads
  const GENERIC = /(?:^|\s)(?:סופר|מסעדת|מסעדה|בית\s*קפה|קפה|חניון|תחנת\s*דלק|מאפיית|מאפיה)(?=\s|$)/g;
  const fold = m => normMerchant(m).replace(/0/g, 'o').replace(/1/g, 'l');
  const core = m => fold(stripPlace(m).replace(GENERIC, ' ')) || fold(stripPlace(m)) || fold(m);
  a = core(a); b = core(b);
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (Math.min(a.length, b.length) >= 4 && (a.includes(b) || b.includes(a))) return 1;
  const A = bigrams(a), B = bigrams(b); let inter = 0, total = 0;
  for (const [g, n] of A) { inter += Math.min(n, B.get(g) || 0); total += n; }
  for (const n of B.values()) total += n;
  return total ? (2 * inter) / total : 0;
}
/** A purchase the card company has not "received" yet shows no shop name - the real name comes later. */
export const isPlaceholder = m => /טרם\s*נקלט|בתהליך\s*קליטה|^\s*pending\s*$/i.test(String(m || ''));
const DAY = 86400000;
const minutesApart = (x, y) => { const m = s => +s.slice(0, 2) * 60 + +s.slice(3, 5); return Math.abs(m(x) - m(y)); };
const daysApart = (x, y) => Math.abs(new Date(x + 'T12:00') - new Date(y + 'T12:00')) / DAY;

/** A name the screen reader mangled: Latin letters mixed with digits or quote marks, or hardly any letters at all. */
const looksGarbled = m => { m = String(m || ''); return !m.trim() || (/[A-Za-z]/.test(m) && /[\d'’"`|\\]/.test(m)) || !/[\u0590-\u05FFA-Za-z]{3}/.test(m); };
/** Two card numbers that are the same, or differ in one digit (a misread), or one is missing. */
const cardsAgree = (x, y) => !x || !y || x === y || [...x].filter((c, i) => c !== y[i]).length <= 1;

const isIn = t => t.kind === 'income';
/**
 * ignoreCard: against saved purchases a missing card still matches, and a card that differs by one digit (a misread)
 * matches only when the shop name is clearly the same. strictCard: two real, different cards are never the same purchase.
 */
export function samePurchase(a, b, ignoreCard = false, strictCard = false) {
  if (isIn(a) !== isIn(b)) return false; // money in and money out are never the same purchase
  // a salary slip and the bank's salary row are the same money: about the same amount (a slip may be rounded), within a week
  if (isIn(a) && (a.source === 'payslip') !== (b.source === 'payslip')) {
    const x = Number(a.amount), y = Number(b.amount);
    return Math.abs(x - y) <= Math.max(5, Math.max(x, y) * 0.005) && daysApart(a.date, b.date) <= 7;
  }
  if (Math.abs(Number(a.amount) - Number(b.amount)) > 0.009) return false;
  if (a.installment && b.installment && a.installment !== b.installment) return false; // payment 3/3 is not payment 2/3
  const sim = similarity(a.merchant, b.merchant);
  // a minute misread by one digit (14:30 / 14:36) is still the same visit when the name is clearly the same
  if (a.time && b.time && a.time !== b.time && !(sim >= 0.8 && minutesApart(a.time, b.time) <= 10)) return false;
  const bothCards = /^\d{4}$/.test(a.card || '') && /^\d{4}$/.test(b.card || '') && a.card !== b.card;
  if (bothCards && (strictCard || !ignoreCard || !cardsAgree(a.card, b.card) || sim < 0.8)) return false;
  // a row whose date could not be read got a guessed date: compare the shop name strictly instead, within a week
  if (a.date !== b.date) return !!(a.dateGuessed || b.dateGuessed) && daysApart(a.date, b.date) <= 7 && sim >= 0.8;
  // "טרם נקלט" on one side: the same day and the same amount is the same purchase
  if (isPlaceholder(a.merchant) || isPlaceholder(b.merchant)) return true;
  if (sim >= 0.55) return true;
  // the screen reader may garble a name differently in two screenshots. Same day + same exact amount with agorot
  // (278.01) is practically never a coincidence, so a looser name match is enough. A round amount (50.00) is common:
  // two different shops can charge it on the same day, so it needs the names above to really look alike.
  const cents = Math.round(Number(a.amount) * 100) % 100 !== 0;
  if (cents && sim >= 0.35) return true;
  // only when one of the names really looks like a bad reading, the amount has agorot, and the card does not disagree
  const garbled = looksGarbled(a.merchant) || looksGarbled(b.merchant);
  return cents && garbled && (!a.card || !b.card || a.card === b.card);
}

/**
 * groups: array of arrays (one per screenshot or file). Marks each row with dup = 'saved' | 'batch' | null.
 * Each existing purchase can cancel at most one new row, so real repeats are not lost.
 */
export function markDuplicates(groups, saved) {
  const pool = saved.map(t => ({ t, used: false }));
  const accepted = [];
  for (const group of groups) {
    const usedHere = new Set();
    for (const r of group) {
      r.dup = null;
      // against what is already saved, the card may have been missing or wrong before: match anyway, the card gets corrected
      const s = pool.find(p => !p.used && samePurchase(p.t, r, true));
      if (s) { s.used = true; r.dup = 'saved'; r.dupOf = s.t.id; continue; }
      // the same purchase in several overlapping screenshots: each accepted purchase can absorb one row per screenshot
      const b = accepted.find(p => !usedHere.has(p) && p.group !== group && samePurchase(p.r, r));
      if (b) { usedHere.add(b); r.dup = 'batch'; if (!b.r.time && r.time) b.r.time = r.time; continue; }
      // pasted text of two overlapping screenshots arrives as ONE list: the same shop, amount and minute is read twice
      const same = r.time && accepted.find(p => p.group === group && p.r.time === r.time && samePurchase(p.r, r) && similarity(p.r.merchant, r.merchant) >= 0.8);
      if (same) { r.dup = 'batch'; continue; }
      const entry = { r, group };
      accepted.push(entry); usedHere.add(entry);
    }
  }
  return groups.flat();
}

/**
 * Duplicates among purchases that are already saved (from before the filters were improved).
 * Two identical purchases saved in the same upload are treated as real (two coffees); the same purchase saved
 * again in a later upload is a duplicate. Returns [{ keep, drop }]: `drop` is the later copy.
 */
export function findSavedDuplicates(tx) {
  const rows = tx.filter(t => t.kind !== 'income' && t.date && t.amount > 0).slice().sort((a, b) => (a.added || 0) - (b.added || 0));
  const kept = new Map(), out = []; // bucket: same day + same amount (or a guessed date: a bucket of its own per amount)
  const bucket = t => `${t.dateGuessed ? '?' : t.date}|${Number(t.amount).toFixed(2)}`;
  for (const t of rows) {
    const list = kept.get(bucket(t)) || [];
    const k = list.find(x => !x.taken.has(batchOf(t)) && Math.abs((x.t.added || 0) - (t.added || 0)) > 60000 && samePurchase(x.t, t, true, true));
    if (k) { k.taken.add(batchOf(t)); out.push({ keep: k.t, drop: t }); }
    else { list.push({ t, taken: new Set() }); kept.set(bucket(t), list); }
  }
  return out;
}
const batchOf = t => Math.round((t.added || 0) / 60000); // purchases saved together share a minute
