// ============================================================================
// tableColumnResize.js — drag-to-resize for hand-made tables (2026-12-01)
// ============================================================================
// The shared tables (ds DataTable, ResizableTable) have their own resize
// handles. About 55 screens draw a plain <table> instead (dashboards, payroll,
// tax reports, settings …) and had no way to widen a column.
//
// Rather than rewrite each one, this adds the same behaviour from the outside,
// for every table inside the app shell (`.ds-shell`) that has a <thead>:
//   - the visible column edge is pure CSS (index.css, `.ds-shell table thead th`);
//   - pointer within a few px of a header cell's right edge → resize cursor;
//     drag sets that header cell's width; double-click clears it;
//   - widths are remembered in this browser per page + header set, and put
//     back when the table is drawn again.
// Nothing is added to the DOM, so React's rendering is not disturbed; only
// `style.width` / `style.minWidth` on header cells are written.
//
// Left alone: tables that already have handles (`.rv-col-grip` inside),
// anything under `[data-no-col-resize]`, header cells that span columns, and
// the last header cell of a row.
// ============================================================================

const EDGE = 6;          // px inside the right edge that counts as the handle
const EDGE_NEXT = 4;     // px inside the next cell's left edge
const MIN_W = 48;
const PREFIX = 'rv:colw:dom:';

const pagePath = () => window.location.pathname
  .replace(/^\/org\/[^/]+/, '')
  .replace(/\/(?:[0-9a-f]{24}|\d+)(?=\/|$)/gi, '/:id');

function eligibleTable(table) {
  if (!table || !table.tHead) return false;
  if (!table.closest('.ds-shell')) return false;
  if (table.closest('[data-no-col-resize]')) return false;
  if (table.querySelector('.rv-col-grip')) return false;
  return true;
}

function eligibleCell(th) {
  if (!th || th.tagName !== 'TH') return false;
  if (!th.parentElement || th.parentElement.parentElement?.tagName !== 'THEAD') return false;
  if ((th.colSpan || 1) > 1) return false;
  if (!th.nextElementSibling) return false;
  return eligibleTable(th.closest('table'));
}

// Which header cell's edge is the pointer on, if any.
function cellAtEdge(e) {
  const th = e.target instanceof Element ? e.target.closest('th') : null;
  if (!th) return null;
  const r = th.getBoundingClientRect();
  if (e.clientX >= r.right - EDGE && eligibleCell(th)) return th;
  const prev = th.previousElementSibling;
  if (e.clientX <= r.left + EDGE_NEXT && eligibleCell(prev)) return prev;
  return null;
}

const signature = (table) => [...table.tHead.querySelectorAll('th')]
  .map((h) => (h.textContent || '').trim().slice(0, 24)).join('|').slice(0, 400);
const storeKey = (table) => `${PREFIX}${pagePath()}:${signature(table)}`;
const cellId = (th) => `${th.parentElement.sectionRowIndex}:${th.cellIndex}`;

function readSaved(key) {
  try {
    const v = JSON.parse(window.localStorage.getItem(key) || '{}');
    return v && typeof v === 'object' ? v : {};
  } catch { return {}; }
}
function writeSaved(key, map) {
  try {
    if (Object.keys(map).length) window.localStorage.setItem(key, JSON.stringify(map));
    else window.localStorage.removeItem(key);
  } catch { /* blocked storage: widths just are not remembered */ }
}
function anySavedForPage() {
  try {
    const p = `${PREFIX}${pagePath()}:`;
    for (let i = 0; i < window.localStorage.length; i++) {
      if ((window.localStorage.key(i) || '').startsWith(p)) return true;
    }
  } catch { /* ignore */ }
  return false;
}

function setWidth(th, w) {
  th.style.width = `${w}px`;
  th.style.minWidth = `${w}px`;
  th.dataset.rvW = String(w);
}
function clearWidth(th) {
  th.style.width = '';
  th.style.minWidth = '';
  delete th.dataset.rvW;
}

// Put remembered widths back on tables that were (re)drawn.
function applySaved() {
  if (!anySavedForPage()) return;
  document.querySelectorAll('.ds-shell table').forEach((table) => {
    if (!eligibleTable(table)) return;
    const saved = readSaved(storeKey(table));
    const ids = Object.keys(saved);
    if (!ids.length) return;
    table.tHead.querySelectorAll('th').forEach((th) => {
      const w = saved[cellId(th)];
      if (Number.isFinite(w) && w >= MIN_W && th.dataset.rvW !== String(w) && eligibleCell(th)) setWidth(th, w);
    });
  });
}

let started = false;
export function initTableColumnResize() {
  if (started || typeof window === 'undefined' || typeof document === 'undefined') return;
  started = true;

  let hot = null;      // header cell whose edge the pointer is on
  let drag = null;     // { th, x, w }
  const root = document.documentElement;

  const setHot = (th) => {
    if (hot === th) return;
    if (hot) hot.classList.remove('rv-th-hot');
    hot = th;
    if (hot) hot.classList.add('rv-th-hot');
    root.classList.toggle('rv-col-resizing', !!hot);
  };

  document.addEventListener('mousemove', (e) => {
    if (drag) {
      const w = Math.round(Math.max(MIN_W, drag.w + (e.clientX - drag.x)));
      setWidth(drag.th, w);
      return;
    }
    setHot(cellAtEdge(e));
  }, { passive: true });

  document.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    const th = cellAtEdge(e);
    if (!th) return;
    // Capture phase: the header's own click (sort) must not fire for a resize.
    e.preventDefault(); e.stopPropagation();
    drag = { th, x: e.clientX, w: th.getBoundingClientRect().width };
    setHot(th);
    document.body.style.userSelect = 'none';
  }, true);

  document.addEventListener('mouseup', () => {
    if (!drag) return;
    const { th } = drag;
    drag = null;
    document.body.style.userSelect = '';
    const table = th.closest('table');
    if (table && th.dataset.rvW) {
      const key = storeKey(table);
      const map = readSaved(key);
      map[cellId(th)] = Number(th.dataset.rvW);
      writeSaved(key, map);
    }
    // The click that ends a drag lands on the header: swallow that one click.
    const swallow = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
    document.addEventListener('click', swallow, true);
    setTimeout(() => document.removeEventListener('click', swallow, true), 0);
  }, true);

  document.addEventListener('dblclick', (e) => {
    const th = cellAtEdge(e);
    if (!th) return;
    e.preventDefault(); e.stopPropagation();
    clearWidth(th);
    const table = th.closest('table');
    if (table) {
      const key = storeKey(table);
      const map = readSaved(key);
      delete map[cellId(th)];
      writeSaved(key, map);
    }
  }, true);

  document.addEventListener('mouseleave', () => { if (!drag) setHot(null); });

  // Tables are drawn after data loads and redrawn on navigation; put the
  // remembered widths back shortly after the page changes.
  let t = null;
  const schedule = () => { if (t) return; t = setTimeout(() => { t = null; if (!drag) applySaved(); }, 200); };
  try {
    new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
  } catch { /* no observer: widths simply are not restored */ }
  schedule();
}
