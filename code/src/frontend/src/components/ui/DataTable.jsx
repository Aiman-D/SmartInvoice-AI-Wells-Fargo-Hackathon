import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react';

// Data table used for every list of records.
//
// columns: [{ key, label, render?(row), align?: 'left'|'right'|'center', sortable?, sortValue?(row),
//             className?, headerClassName? }]
// rows:    array of records
// onRowClick(row): makes rows clickable and keyboard accessible (Enter / Space)
// empty:   string or node shown when there are no rows
// rowKey(row, index): stable key (defaults to row.id || row.wo || index)
// stickyHeader + maxHeight: scroll inside the table with the header pinned
// dense: tighter row padding
// limit: show only the first N rows after sorting (callers render their own "show more")
export function DataTable({
  columns = [],
  rows = [],
  onRowClick,
  empty = 'No rows',
  rowKey,
  stickyHeader = false,
  maxHeight,
  dense = false,
  defaultSort,
  limit,
  className = '',
  ariaLabel,
}) {
  const [sort, setSort] = useState(defaultSort || null); // { key, dir: 'asc' | 'desc' }

  const sortedRows = useMemo(() => {
    if (!sort || !Array.isArray(rows)) return rows || [];
    const col = columns.find((c) => c.key === sort.key);
    if (!col) return rows;
    const get = col.sortValue || ((r) => r[col.key]);
    const factor = sort.dir === 'desc' ? -1 : 1;
    return [...rows].sort((a, b) => {
      const av = get(a);
      const bv = get(b);
      if (av == null && bv == null) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * factor;
      return String(av).localeCompare(String(bv), undefined, { numeric: true }) * factor;
    });
  }, [rows, columns, sort]);
  const shownRows = typeof limit === 'number' ? sortedRows.slice(0, limit) : sortedRows;

  if (!rows?.length) {
    return typeof empty === 'string' ? (
      <div className="px-5 py-10 text-center text-xs text-ink-3">{empty}</div>
    ) : (
      empty
    );
  }

  const toggleSort = (key) =>
    setSort((prev) => (prev?.key !== key ? { key, dir: 'asc' } : prev.dir === 'asc' ? { key, dir: 'desc' } : null));

  const cellPad = dense ? 'px-4 py-1.5' : 'px-4 py-2.5';
  const alignCls = (a) => (a === 'right' ? 'text-right' : a === 'center' ? 'text-center' : 'text-left');

  return (
    <div className={`overflow-x-auto ${maxHeight ? 'overflow-y-auto' : ''} ${className}`} style={maxHeight ? { maxHeight } : undefined}>
      <table className="w-full text-left text-xs" aria-label={ariaLabel}>
        <thead className={stickyHeader || maxHeight ? 'sticky top-0 z-10' : ''}>
          <tr className="border-b border-line bg-subtle/80">
            {columns.map((c) => {
              const active = sort?.key === c.key;
              const SortIcon = !active ? ChevronsUpDown : sort.dir === 'asc' ? ArrowUp : ArrowDown;
              return (
                <th
                  key={c.key}
                  scope="col"
                  aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}
                  className={`whitespace-nowrap px-4 py-2.5 text-2xs font-semibold uppercase tracking-[0.06em] text-ink-3 first:pl-5 last:pr-5 ${alignCls(
                    c.align
                  )} ${c.headerClassName || ''}`}
                >
                  {c.sortable ? (
                    <button
                      type="button"
                      onClick={() => toggleSort(c.key)}
                      className={`group inline-flex items-center gap-1 rounded uppercase tracking-[0.06em] transition-colors hover:text-ink focus-ring ${
                        active ? 'text-ink' : ''
                      }`}
                    >
                      {c.label}
                      <SortIcon className={`h-3 w-3 ${active ? 'text-accent' : 'opacity-40 group-hover:opacity-80'}`} aria-hidden="true" />
                    </button>
                  ) : (
                    c.label
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {shownRows.map((r, i) => {
            const clickable = typeof onRowClick === 'function';
            return (
              <tr
                key={rowKey ? rowKey(r, i) : r.id || r.wo || i}
                onClick={clickable ? () => onRowClick(r) : undefined}
                onKeyDown={
                  clickable
                    ? (e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onRowClick(r);
                        }
                      }
                    : undefined
                }
                tabIndex={clickable ? 0 : undefined}
                className={`transition-colors duration-100 ${
                  clickable
                    ? 'cursor-pointer hover:bg-accent-soft/40 focus:bg-accent-soft/50 focus:outline-none focus-visible:shadow-[inset_2px_0_0_0_theme(colors.accent.DEFAULT)]'
                    : 'hover:bg-subtle/50'
                }`}
              >
                {columns.map((c) => (
                  <td
                    key={c.key}
                    className={`${cellPad} align-middle text-ink first:pl-5 last:pr-5 ${alignCls(c.align)} ${c.className || ''}`}
                  >
                    {c.render ? c.render(r) : r[c.key] ?? ''}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
