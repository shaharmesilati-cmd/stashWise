// Groups saved transactions into "uploads" (one save from the add screen = one upload), newest first.
// New rows carry a `batch` id. Rows saved before v3.15 have none: their upload is found by `added`,
// which one save stamps as now, now+1, now+2... so rows of one save sit right next to each other in time.
// Pure: no storage, no DOM - tested in tests/calc.test.mjs.

const TYPED = new Set(['manual', 'salary', 'fixed', 'payslip']);
const GAP = 50; // ms: two separate saves are never this close

/** @returns {{id: string, at: number, source: string, rows: object[]}[]} newest first */
export function uploadsOf(tx) {
  const groups = new Map(), old = [];
  for (const t of Array.isArray(tx) ? tx : []) {
    if (!t || TYPED.has(t.source)) continue;
    if (t.batch) { const g = groups.get(t.batch) || groups.set(t.batch, { id: t.batch, at: 0, source: t.source, rows: [] }).get(t.batch); g.rows.push(t); }
    else old.push(t);
  }
  old.sort((a, b) => (a.added || 0) - (b.added || 0));
  let cur = null;
  for (const t of old) {
    if (!cur || (t.added || 0) - cur.last > GAP) { cur = { id: 'old:' + (t.added || 0), at: 0, source: t.source, rows: [], last: 0 }; groups.set(cur.id, cur); }
    cur.rows.push(t); cur.last = t.added || 0;
  }
  const out = [...groups.values()].map(g => ({ id: g.id, at: Math.min(...g.rows.map(t => t.added || 0)), source: g.source, rows: g.rows }));
  return out.sort((a, b) => b.at - a.at);
}

/** Short Hebrew name of where an upload came from. */
export function uploadLabel(source) {
  return { shots: 'צילומי מסך', screenshot: 'צילומי מסך', paste: 'הדבקה', pdf: 'PDF', bank: 'קובץ בנק', card: 'קובץ אשראי', file: 'קבצים' }[source] || 'העלאה';
}
