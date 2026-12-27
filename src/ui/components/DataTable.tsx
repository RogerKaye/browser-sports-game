import { useState } from 'react';
import type { ReactNode } from 'react';

export interface Column<T> {
  key: string;
  label: string;
  /** Full name for the header tooltip and screen readers. */
  title?: string;
  value: (row: T) => number | string;
  render?: (row: T) => ReactNode;
}

/** Sortable table that scrolls sideways inside its own box, with the first column pinned. */
export function DataTable<T>({ rows, rowKey, lead, leadLabel, columns, initialSort, onRowClick }: {
  rows: readonly T[];
  rowKey: (row: T) => string;
  lead: (row: T) => ReactNode;
  leadLabel: string;
  columns: ReadonlyArray<Column<T>>;
  initialSort?: string;
  onRowClick?: (row: T) => void;
}) {
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(initialSort ? { key: initialSort, dir: -1 } : null);
  const column = columns.find((c) => c.key === sort?.key);
  const sorted = !column || !sort
    ? rows
    : rows.slice().sort((a, b) => {
        const x = column.value(a);
        const y = column.value(b);
        return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
      });
  return (
    <div className="overflow-x-auto rounded-xl border border-line bg-panel">
      <table className="w-full border-separate border-spacing-0 text-sm tabular-nums">
        <thead>
          <tr className="text-xs text-muted">
            <th scope="col" className="sticky left-0 z-10 border-b border-line bg-panel px-3 text-left font-medium">{leadLabel}</th>
            {columns.map((c) => (
              <th key={c.key} scope="col" aria-sort={sort?.key === c.key ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'} className="border-b border-line p-0">
                <button
                  type="button"
                  title={c.title ?? c.label}
                  aria-label={`Sort by ${c.title ?? c.label}`}
                  onClick={() => setSort((s) => ({ key: c.key, dir: s?.key === c.key && s.dir === -1 ? 1 : -1 }))}
                  className={`min-h-11 w-full min-w-11 whitespace-nowrap px-2 text-right font-medium hover:text-ink ${sort?.key === c.key ? 'text-accent' : ''}`}
                >
                  {c.label}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((row) => (
            <tr key={rowKey(row)}>
              <th scope="row" className="sticky left-0 z-10 max-w-44 border-b border-line bg-panel p-0 text-left font-medium">
                {onRowClick ? (
                  <button type="button" onClick={() => onRowClick(row)} className="flex min-h-11 w-full items-center gap-2 px-3 text-left hover:text-accent">{lead(row)}</button>
                ) : (
                  <span className="flex min-h-11 items-center gap-2 px-3">{lead(row)}</span>
                )}
              </th>
              {columns.map((c) => (
                <td key={c.key} className="whitespace-nowrap border-b border-line px-2 text-right">{c.render ? c.render(row) : c.value(row)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
