export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const ic = (n, cls = '') => `<svg class="ic ${cls}" aria-hidden="true" focusable="false"><use href="assets/icons.svg#${n}"></use></svg>`;
export const uid = () => [...crypto.getRandomValues(new Uint8Array(8))].map(b => b.toString(16).padStart(2, '0')).join('');

const nf0 = new Intl.NumberFormat('he-IL', { maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat('he-IL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const fmt0 = v => nf0.format(Math.round(Number(v) || 0));
/** Money as HTML. Whole shekels by default; 'auto' shows agorot when the amount has them (single transactions). */
export function money(v, exact) {
  v = Number(v) || 0;
  const a = Math.abs(v);
  const s = (exact === true || (exact === 'auto' && Math.round(a * 100) % 100 !== 0)) ? nf2.format(a) : nf0.format(Math.round(a));
  return `<span class="num">${v < 0 ? '-' : ''}₪${s}</span>`;
}
export const num = v => { const n = parseFloat(String(v ?? '').replace(/[,₪\s]/g, '')); return isFinite(n) ? n : 0; };
export const MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
export const monthName = key => { const [y, m] = key.split('-').map(Number); return `${MONTHS[m - 1]} ${y}`; };
export const shortDate = iso => { const [, m, d] = iso.split('-'); return `${+d}.${+m}`; };

let toastTimer;
/** A short message at the top. Long enough to read (longer text = longer), paused while touched; "ביטול" waits 9s. */
export function toast(msg, action) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false; delete t.dataset.keep; t.dataset.at = String(Date.now());
  if (action) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'toast-act'; b.textContent = action.label;
    b.onclick = () => { t.hidden = true; action.fn(); }; t.append(' ', b); t.dataset.keep = '1';
  }
  const ms = action ? 9000 : Math.min(8000, 3500 + String(msg).length * 45);
  const hide = () => { t.hidden = true; delete t.dataset.keep; };
  clearTimeout(toastTimer); toastTimer = setTimeout(hide, ms);
  t.onpointerenter = t.onfocusin = () => clearTimeout(toastTimer);
  t.onpointerleave = t.onfocusout = () => { clearTimeout(toastTimer); toastTimer = setTimeout(hide, 2500); };
}
// a <label role="button"> that opens a file picker works with Enter / Space too
if (typeof document !== 'undefined') document.addEventListener('keydown', e => {
  const l = e.target && e.target.closest && e.target.closest('label[role="button"]');
  if (l && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); l.click(); }
});
/** Tells a screen reader something without showing it. */
export function announce(msg) { const r = $('#sr-live'); if (!r) return; r.textContent = ''; setTimeout(() => { r.textContent = msg; }, 50); }

/** Two-tap confirm for destructive buttons (no browser dialogs). */
export function armConfirm(btn, fn, label = 'לחיצה נוספת לאישור') {
  btn.addEventListener('click', e => {
    e.preventDefault(); e.stopPropagation();
    if (btn.classList.contains('armed')) { btn.classList.remove('armed'); fn(); return; }
    btn.classList.add('armed');
    const old = btn.innerHTML, oldLabel = btn.getAttribute('aria-label');
    if (btn.classList.contains('btn')) btn.innerHTML = ic('warning') + esc(label);
    else { btn.setAttribute('aria-label', label); btn.title = label; }
    announce(label);
    setTimeout(() => { if (btn.isConnected) { btn.classList.remove('armed'); btn.innerHTML = old; if (oldLabel) btn.setAttribute('aria-label', oldLabel); btn.removeAttribute('title'); } }, 5000);
  });
}

/** Bottom sheet. Returns close(). */
let sheetPop = null, sheetKey = null;
export function openSheet(title, bodyHtml, onMount) {
  const root = $('#sheet-root');
  const prevFocus = document.activeElement;
  if (sheetKey) { document.removeEventListener('keydown', sheetKey); sheetKey = null; } // a sheet replaced by another
  const app = $('#app'); if (app) app.inert = true; // the screen behind a sheet cannot be reached
  root.innerHTML = `<div class="sheet-bg"><div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <div class="sheet-h"><h2>${esc(title)}</h2><button class="icon-btn" data-close aria-label="סגירה">${ic('x')}</button></div>
    ${bodyHtml}</div></div>`;
  // the phone's Back button closes the sheet instead of leaving the screen behind it
  if (sheetPop) removeEventListener('popstate', sheetPop);
  if (!(history.state && history.state.sheet)) { try { history.pushState({ ...(history.state || {}), sheet: 1 }, ''); } catch { } }
  let closed = false;
  const close = fromBack => {
    if (closed) return; closed = true;
    removeEventListener('popstate', onPop); if (sheetPop === onPop) sheetPop = null;
    root.innerHTML = ''; document.removeEventListener('keydown', onKey); if (sheetKey === onKey) sheetKey = null;
    if (app) app.inert = false;
    // focus goes back to what opened the sheet; if that was re-drawn, to the screen's heading area
    if (prevFocus && prevFocus.isConnected && prevFocus.focus) prevFocus.focus();
    else { const v = document.querySelector('.view:not([hidden])'); if (v) { v.tabIndex = -1; v.focus({ preventScroll: true }); } }
    if (fromBack !== true) { const href = location.href; setTimeout(() => { if (!sheetPop && location.href === href && history.state && history.state.sheet) history.back(); }, 0); }
  };
  const onPop = () => close(true);
  addEventListener('popstate', onPop); sheetPop = onPop;
  const onKey = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey); sheetKey = onKey;
  root.querySelector('.sheet-bg').addEventListener('click', e => { if (e.target.classList.contains('sheet-bg')) close(); });
  root.querySelector('[data-close]').onclick = close;
  onMount && onMount(root.querySelector('.sheet'), close);
  const first = root.querySelector('input,select,button:not([data-close])');
  setTimeout(() => first && first.focus(), 60);
  return close;
}

export function download(filename, text, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = filename; document.body.appendChild(a); a.click();
  setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 1000);
}
