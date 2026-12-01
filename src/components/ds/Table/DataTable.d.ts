import * as React from 'react';

export type SortDir = 'asc' | 'desc';
export interface SortState { key: string; dir: SortDir }

export interface Column<Row = any> {
  /** Unique key; also the default row-value lookup. */
  key: string;
  /** Header label. */
  header: React.ReactNode;
  /** Fixed starting width in px (columns stay drag-resizable). */
  width?: number;
  align?: 'left' | 'center' | 'right';
  /** Enables the three-state sort cycle on this header. */
  sortable?: boolean;
  /** Dim the cell text one tier. */
  muted?: boolean;
  /** Allow wrapping instead of truncating. */
  wrap?: boolean;
  /** Custom cell renderer. Falls back to `row[key]`, then an em-dash. */
  render?: (row: Row, index: number) => React.ReactNode;
  /** With `freezeColumns`: this column takes up spare width instead of its own. */
  flex?: boolean;
}

export interface DataTableProps<Row = any> extends Omit<React.HTMLAttributes<HTMLDivElement>, 'children'> {
  columns: Column<Row>[];
  rows?: Row[];
  /** Row identity — property name or getter. Default `'id'`. */
  rowKey?: string | ((row: Row, index: number) => string | number);
  density?: 'comfortable' | 'compact';
  /** Controlled sort. `null` = server default order. */
  sort?: SortState | null;
  /** Fires with the next state in the asc → desc → null cycle. */
  onSortChange?: (next: SortState | null) => void;
  selectable?: boolean;
  selected?: (string | number)[];
  onSelectedChange?: (keys: (string | number)[]) => void;
  /**
   * `true` (default): fixed-width columns with drag handles. `false`: columns
   * size to their content until the viewer drags one, then keep the dragged
   * widths. `'off'`: no drag handles at all.
   */
  resizable?: boolean | 'off';
  stickyHeader?: boolean;
  /** Offset for the sticky header when it sits below other sticky chrome. */
  stickyTop?: number;
  loading?: boolean;
  loadingRows?: number;
  /** Rendered when there are no rows — pass an `EmptyState`. */
  empty?: React.ReactNode;
  /**
   * Totals row, rendered in a `<tfoot>`. Keyed by COLUMN key, not position, so
   * reordering columns cannot move a total under the wrong header. Columns
   * with no entry render an empty cell. Suppressed while `loading`.
   */
  totals?: Record<string, React.ReactNode> | null;
  onRowClick?: (row: Row, index: number) => void;
  rowHref?: (row: Row, index: number) => string;
  /** Custom `<tbody>` content — use for grouped tables with `GroupedHeader`. */
  children?: React.ReactNode;
  /**
   * Pin the first N columns while the table scrolls sideways (fixed layout;
   * give those columns numeric widths). Custom `children` rows must apply the
   * same sticky `left` offsets to their own cells. Default 0.
   */
  freezeColumns?: number;
  /**
   * Give the table its own scroll area (e.g. `'calc(100vh - 290px)'`) so the
   * horizontal scrollbar is always on screen and the header stays pinned.
   */
  maxHeight?: string | number | null;
  /**
   * Dragged widths are remembered in this browser. By default the name is
   * built from the page and the column set; pass a name (e.g. `'ats:jobs'`)
   * to fix it, or `false` to not remember. Double-click a column edge to reset.
   */
  persistKey?: string | false | null;
}

/**
 * The list surface the whole product is built on: sticky header, three-state
 * sort, drag-resizable columns, row selection, two densities, loading and
 * empty states.
 */
export declare function DataTable<Row = any>(props: DataTableProps<Row>): JSX.Element;
