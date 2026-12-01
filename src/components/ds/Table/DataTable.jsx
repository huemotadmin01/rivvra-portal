import { useState, useRef, useCallback, useMemo } from 'react';
import { Checkbox as Check } from '../Form/Checkbox';

const DENSITY = {
  comfortable: { pad: '11px 14px', font: '450 13.5px/1.45', head: '9px 14px', h: 44 },
  compact:     { pad: '6px 12px',  font: '450 13px/1.4',    head: '7px 12px', h: 32 },
};

function SortGlyph({ state }) {
  const d = state === 'asc' ? 'M12 19V5M5 12l7-7 7 7' : state === 'desc' ? 'M12 5v14M19 12l-7 7-7-7' : 'M7 15l5 5 5-5M7 9l5-5 5 5';
  return (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" style={{ opacity: state ? 1 : 0.34, flexShrink: 0 }}>
      <path d={d} />
    </svg>
  );
}


/**
 * The list surface the whole product is built on: sticky header, three-state
 * sort, drag-resizable columns, row selection, two densities, loading and
 * empty states.
 */
export function DataTable({
  columns = [],
  rows = [],
  rowKey = 'id',
  density = 'comfortable',
  sort = null,
  onSortChange,
  selectable = false,
  selected = [],
  onSelectedChange,
  resizable = true,
  stickyHeader = true,
  stickyTop = 0,
  loading = false,
  loadingRows = 6,
  empty = null,
  totals = null,
  onRowClick,
  rowHref,
  children,
  style,
  // 2026-11-03 (opt-in, contacts table): pin the first N columns while the
  // table scrolls sideways, and give the table its own scroll area so the
  // horizontal scrollbar sits at the bottom of the SCREEN (not under 25+
  // rows) and the header stays pinned inside it. Off by default — every
  // other table renders exactly as before.
  freezeColumns = 0,
  maxHeight = null,
  // Opt-in: remember dragged column widths in this browser under this name.
  persistKey = null,
  ...rest
}) {
  const d = DENSITY[density] || DENSITY.comfortable;
  // Widths the viewer dragged. With `persistKey` they are remembered in this
  // browser (a per-viewer convenience only; the table renders the same
  // without it), so a widened column is still wide after a reload.
  // 2026-12-01: remembered for every table by default. With no `persistKey`
  // the name is built from the page (record ids removed, so every job page
  // shares one) and the column set (so two tables on one page stay apart).
  // `persistKey={false}` turns it off.
  const storeKey = useMemo(() => {
    if (persistKey === false) return null;
    if (persistKey) return `rv:colw:${persistKey}`;
    try {
      const page = window.location.pathname
        .replace(/^\/org\/[^/]+/, '')
        .replace(/\/(?:[0-9a-f]{24}|\d+)(?=\/|$)/gi, '/:id');
      return `rv:colw:auto:${page}:${columns.map((c) => c.key).join(',')}`;
    } catch { return null; }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [persistKey, columns.map((c) => c.key).join(',')]);
  const [widths, setWidths] = useState(() => {
    if (!storeKey) return {};
    try {
      const saved = JSON.parse(window.localStorage.getItem(storeKey) || '{}');
      const out = {};
      for (const k of Object.keys(saved || {})) if (Number.isFinite(saved[k]) && saved[k] >= 64) out[k] = saved[k];
      return out;
    } catch { return {}; }
  });
  const saveWidths = (next) => {
    if (!storeKey) return;
    try {
      if (Object.keys(next).length) window.localStorage.setItem(storeKey, JSON.stringify(next));
      else window.localStorage.removeItem(storeKey);
    } catch { /* private window / blocked storage: widths just don't persist */ }
  };
  const widthsRef = useRef(widths);
  widthsRef.current = widths;
  const drag = useRef(null);
  // Content-sized tables switch to fixed widths once a column has been dragged.
  const fixedLayout = !!(resizable || freezeColumns || Object.keys(widths).length);

  const keyOf = useCallback((row, i) => (typeof rowKey === 'function' ? rowKey(row, i) : row?.[rowKey] ?? i), [rowKey]);
  const selSet = useMemo(() => new Set(selected), [selected]);
  const allOn = rows.length > 0 && rows.every((r, i) => selSet.has(keyOf(r, i)));
  const someOn = !allOn && rows.some((r, i) => selSet.has(keyOf(r, i)));

  const toggleAll = (on) => onSelectedChange?.(on ? rows.map(keyOf) : []);
  const toggleRow = (k, on) => {
    const next = new Set(selSet);
    if (on) next.add(k); else next.delete(k);
    onSelectedChange?.([...next]);
  };

  const cycleSort = (col) => {
    if (!col.sortable || !onSortChange) return;
    const cur = sort?.key === col.key ? sort.dir : null;
    onSortChange(cur === null ? { key: col.key, dir: 'asc' } : cur === 'asc' ? { key: col.key, dir: 'desc' } : null);
  };

  const startResize = (e, key, th) => {
    e.preventDefault(); e.stopPropagation();
    const grip = e.currentTarget;
    drag.current = { key, x: e.clientX, w: th.getBoundingClientRect().width };
    // A table that sizes its columns by content (`resizable={false}`) has no
    // fixed widths to drag against. On its first drag, pin every column at
    // the width it has on screen right now; nothing moves, and from then on
    // it behaves like any other resizable table.
    if (!fixedLayout) {
      const cells = [...th.parentElement.children].slice(selectable ? 1 : 0);
      const pinned = {};
      columns.forEach((c, i) => { const el = cells[i]; if (el) pinned[c.key] = Math.round(el.getBoundingClientRect().width); });
      setWidths((p) => ({ ...pinned, ...p }));
    }
    const move = (ev) => {
      if (!drag.current) return;
      const w = Math.round(Math.max(64, drag.current.w + (ev.clientX - drag.current.x)));
      // Use the closed-over `key`, not `drag.current.key`: the updater runs
      // lazily during React's next render, and a mouseup in between nulls
      // `drag.current` — which threw "Cannot read properties of null
      // (reading 'key')" straight into the page ErrorBoundary (prod, 2026-09-07).
      setWidths((p) => ({ ...p, [key]: w }));
    };
    const up = () => {
      drag.current = null; window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up);
      document.body.style.cursor = ''; document.body.style.userSelect = '';
      grip?.classList.remove('is-drag');
      // One tick later, so the last mousemove's width has been applied.
      setTimeout(() => saveWidths(widthsRef.current), 0);
    };
    window.addEventListener('mousemove', move); window.addEventListener('mouseup', up);
    document.body.style.cursor = 'col-resize';
    // Without this the drag selects header/cell text as the pointer passes.
    document.body.style.userSelect = 'none';
    // Marked on the element itself rather than through state, so starting a
    // drag does not re-render the whole table.
    grip?.classList.add('is-drag');
  };
  // Double-click a column edge: back to that column's starting width.
  const resetWidth = (e, key) => {
    e.preventDefault(); e.stopPropagation();
    // A content-sized table goes back to content sizing as a whole: with the
    // other columns still pinned, one unpinned column would take all the spare room.
    const next = resizable ? { ...widthsRef.current } : {};
    delete next[key];
    setWidths(next);
    saveWidths(next);
  };

  // 2026-11-04: every table gets its own scroll area once it is taller than
  // the screen, so the header stays pinned. A header cannot stick to the PAGE
  // here: the horizontal-scroll wrapper is itself the sticky container, so
  // without a height of its own the header scrolled away on every table.
  // Short tables are unaffected (no inner scrollbar). Opt out: maxHeight={false}.
  const scrollH = maxHeight === false || maxHeight === 'none'
    ? null
    : (maxHeight ?? (stickyHeader ? 'max(360px, calc(100vh - 220px))' : null));

  const headCell = {
    font: "600 10.5px/1 'Inter', system-ui, sans-serif", letterSpacing: '0.08em', textTransform: 'uppercase',
    color: 'var(--fg-4, #828e9f)', padding: d.head, textAlign: 'left', whiteSpace: 'nowrap',
    background: 'var(--surface-2, #141b24)', borderBottom: '1px solid var(--line, rgba(255,255,255,.07))',
    position: stickyHeader ? 'sticky' : 'static', top: stickyHeader ? stickyTop : 'auto', zIndex: 2, userSelect: 'none',
  };

  const footCell = {
    padding: d.pad, font: d.font, fontWeight: 650, color: 'var(--fg, #eef2f6)',
    background: 'var(--surface-2, #141b24)', borderTop: '1px solid var(--line-2, rgba(255,255,255,.11))',
    whiteSpace: 'nowrap', verticalAlign: 'middle',
  };

  const showEmpty = !loading && rows.length === 0 && !children;

  // Frozen columns need real widths for their left offsets, so they use a
  // fixed layout; a column marked `flex` takes up any spare width instead.
  const freeze = Math.max(0, Math.min(freezeColumns || 0, columns.length));
  const numW = (c) => (typeof c.width === 'number' ? c.width : 120);
  const selW = selectable ? 40 : 0;
  const leftOf = (ci) => selW + columns.slice(0, ci).reduce((a, c) => a + numW(c), 0);
  // A content-sized table that has been dragged ("soft"): its last column is
  // left to take up the spare room, so the edge being dragged follows the
  // pointer instead of every column stretching to refill the table. Its
  // pinned width still counts toward the table's minimum, so widening other
  // columns scrolls the table sideways rather than squeezing it to nothing.
  const soft = !resizable && !freeze && Object.keys(widths).length > 0;
  const lastKey = columns[columns.length - 1]?.key;
  const tableMinWidth = freeze
    ? selW + columns.reduce((a, c) => a + numW(c), 0)
    : soft ? selW + columns.reduce((a, c) => a + (widths[c.key] || 0), 0) : undefined;
  const frozenHead = (ci) => (ci < freeze ? {
    position: 'sticky', left: leftOf(ci), zIndex: 4,
    ...(ci === freeze - 1 ? { boxShadow: 'inset -1px 0 0 var(--line-2, rgba(255,255,255,.11))' } : {}),
  } : {});
  const frozenCell = (ci) => (ci < freeze ? {
    position: 'sticky', left: leftOf(ci), zIndex: 1, background: 'var(--surface-1, #0e131a)',
    ...(ci === freeze - 1 ? { boxShadow: 'inset -1px 0 0 var(--line-2, rgba(255,255,255,.11))' } : {}),
  } : {});

  return (
    <div
      style={{
        border: '1px solid var(--line, rgba(255,255,255,.07))', borderRadius: 'var(--r-3, 14px)',
        background: 'var(--surface-1, #0e131a)', overflow: 'hidden', ...style,
      }}
      {...rest}
    >
      <div style={scrollH ? { overflow: 'auto', maxHeight: scrollH } : { overflowX: 'auto' }}>
        <table style={{ width: '100%', minWidth: tableMinWidth, borderCollapse: 'separate', borderSpacing: 0, tableLayout: fixedLayout ? 'fixed' : 'auto' }}>
          <colgroup>
            {selectable && <col style={{ width: 40 }} />}
            {columns.map((c) => <col key={c.key} style={{ width: (freeze && c.flex) || (soft && c.key === lastKey) ? 'auto' : (widths[c.key] ?? c.width ?? 'auto') }} />)}
          </colgroup>
          <thead>
            <tr>
              {selectable && (
                <th style={{ ...headCell, padding: d.head, width: 40, ...(freeze || scrollH ? { position: 'sticky', top: stickyTop, left: 0, zIndex: 4 } : {}) }}>
                  <Check checked={allOn} indeterminate={someOn} onChange={toggleAll} label="Select all rows" />
                </th>
              )}
              {columns.map((c, ci) => {
                const state = sort?.key === c.key ? sort.dir : null;
                return (
                  <th key={c.key} style={{
                    ...headCell, textAlign: c.align || 'left',
                    // `relative` (for the resize handle) has always overridden
                    // headCell's sticky — kept as-is for existing tables. With
                    // its own scroll area (maxHeight) the header must stay
                    // pinned, and a frozen header must be sticky to stay put.
                    position: scrollH || ci < freeze ? 'sticky' : 'relative',
                    ...(scrollH || ci < freeze ? { top: stickyHeader ? stickyTop : 'auto' } : {}),
                    ...frozenHead(ci),
                  }} ref={undefined} aria-sort={state ? (state === 'asc' ? 'ascending' : 'descending') : 'none'}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, justifyContent: c.align === 'right' ? 'flex-end' : c.align === 'center' ? 'center' : 'flex-start', width: '100%' }}>
                      {c.sortable ? (
                        <button
                          type="button"
                          onClick={(e) => { cycleSort(c); e.currentTarget.blur(); }}
                          // Same ~11px-tall sort control as ds SortableHeader —
                          // `hit-24` gives it a 24x24 tap target inside the
                          // head cell's existing padding.
                          className="hit-24"
                          style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: 0, font: 'inherit', position: 'relative', letterSpacing: 'inherit', textTransform: 'inherit', color: state ? 'var(--brand, #22c55e)' : 'inherit' }}
                        >
                          {c.header}
                          <SortGlyph state={state} />
                        </button>
                      ) : c.header}
                    </span>
                    {resizable !== 'off' && ci < columns.length - 1 && (
                      <span
                        className="rv-col-grip"
                        title="Drag to resize · double-click to reset"
                        onMouseDown={(e) => startResize(e, c.key, e.currentTarget.parentElement)}
                        onDoubleClick={(e) => resetWidth(e, c.key)}
                        onClick={(e) => e.stopPropagation()}
                        style={{ position: 'absolute', top: 0, right: 0, width: 9, height: '100%', cursor: 'col-resize', zIndex: 3 }}
                      />
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {loading && Array.from({ length: loadingRows }).map((_, i) => (
              <tr key={`sk-${i}`}>
                {selectable && <td style={{ padding: d.pad, borderBottom: '1px solid var(--line, rgba(255,255,255,.07))' }} />}
                {columns.map((c, j) => (
                  <td key={c.key} style={{ padding: d.pad, borderBottom: '1px solid var(--line, rgba(255,255,255,.07))' }}>
                    <span style={{ display: 'block', height: 9, borderRadius: 5, background: 'var(--surface-3, #1c242f)', width: `${[70, 46, 58, 38, 52][j % 5]}%`, opacity: 1 - i * 0.1, animation: 'rv-pulse 1.4s var(--e-std, ease) infinite' }} />
                  </td>
                ))}
              </tr>
            ))}

            {!loading && children}

            {!loading && !children && rows.map((row, i) => {
              const k = keyOf(row, i);
              const on = selSet.has(k);
              const clickable = !!(onRowClick || rowHref);
              return (
                <tr
                  key={k}
                  onClick={onRowClick ? () => onRowClick(row, i) : rowHref ? () => { window.location.href = rowHref(row, i); } : undefined}
                  style={{
                    cursor: clickable ? 'pointer' : 'default',
                    background: on ? 'var(--brand-soft, rgba(34,197,94,.13))' : 'transparent',
                    transition: 'background 110ms var(--e-out, ease)',
                  }}
                  onMouseEnter={(e) => { if (!on) e.currentTarget.style.background = 'var(--surface-2, #141b24)'; }}
                  onMouseLeave={(e) => { if (!on) e.currentTarget.style.background = 'transparent'; }}
                >
                  {selectable && (
                    <td style={{ padding: d.pad, borderBottom: '1px solid var(--line, rgba(255,255,255,.07))', verticalAlign: 'middle' }}>
                      <Check checked={on} onChange={(v) => toggleRow(k, v)} label="Select row" />
                    </td>
                  )}
                  {columns.map((c, ci) => (
                    <td
                      key={c.key}
                      style={{
                        ...frozenCell(ci),
                        padding: d.pad, font: d.font, color: c.muted ? 'var(--fg-3, #98a4b2)' : 'var(--fg-2, #bac4d0)',
                        textAlign: c.align || 'left', borderBottom: '1px solid var(--line, rgba(255,255,255,.07))',
                        verticalAlign: 'middle', overflow: 'hidden', textOverflow: 'ellipsis',
                        whiteSpace: c.wrap ? 'normal' : 'nowrap',
                        fontVariantNumeric: c.align === 'right' ? 'tabular-nums' : 'normal',
                      }}
                    >
                      {c.render ? c.render(row, i) : row?.[c.key] ?? <span style={{ color: 'var(--fg-4, #828e9f)' }}>—</span>}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>

          {/* Totals row. Every money report in the product ends in one, and a
              <tfoot> is the only correct place for it: it stays attached to
              the table for screen readers and for print, and it does not join
              the sortable row set. Cells are keyed by COLUMN key rather than
              positionally so a column reorder cannot silently move a total
              under the wrong header — the failure that would matter most on
              an aging or tax report. */}
          {!loading && totals && (
            <tfoot>
              <tr>
                {selectable && <td style={footCell} />}
                {columns.map((c) => (
                  <td
                    key={c.key}
                    style={{
                      ...footCell,
                      textAlign: c.align || 'left',
                      fontVariantNumeric: c.align === 'right' ? 'tabular-nums' : 'normal',
                    }}
                  >
                    {totals[c.key]}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {showEmpty && <div style={{ padding: '48px 24px' }}>{empty}</div>}
      <style>{'@keyframes rv-pulse{0%,100%{opacity:.5}50%{opacity:.85}}'
        // The column edge you can drag: a faint divider at rest so it can be
        // found, a full-height brand line on hover and while dragging.
        + '.rv-col-grip::after{content:"";position:absolute;right:0;top:24%;height:52%;width:1px;background:var(--fg-4,#828e9f);opacity:.55;transition:background 110ms,top 110ms,height 110ms,opacity 110ms}'
        + '.rv-col-grip:hover::after,.rv-col-grip.is-drag::after{top:0;height:100%;width:2px;opacity:1;background:var(--brand,#22c55e)}'}</style>
    </div>
  );
}
