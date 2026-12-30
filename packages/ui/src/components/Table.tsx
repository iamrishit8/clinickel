import type { ReactNode } from 'react';
import { cx } from './cx.ts';

export interface Column<Row> {
  key: string;
  header: string;
  cell: (row: Row) => ReactNode;
  /** `end` for amounts and counts, so their digits line up. */
  align?: 'start' | 'end';
}

export interface TableProps<Row> {
  /** Says what the rows are, to sighted and screen-reader users alike. */
  caption: string;
  hideCaption?: boolean;
  columns: readonly Column<Row>[];
  rows: readonly Row[];
  rowKey: (row: Row) => string;
}

/**
 * Rows of records; the first column names each row. A wide table scrolls sideways inside itself,
 * never the whole screen. For no rows, show an `EmptyState` instead (see `DataView`).
 */
export function Table<Row>({ caption, hideCaption, columns, rows, rowKey }: TableProps<Row>) {
  return (
    // Focusable so that a keyboard can scroll it.
    <div
      role="region"
      aria-label={caption}
      tabIndex={0}
      className="max-w-full overflow-x-auto rounded-lg border border-border bg-surface"
    >
      <table className="w-full border-collapse text-left">
        <caption className={cx(hideCaption ? 'sr-only' : 'px-3 py-2 text-left font-medium')}>
          {caption}
        </caption>
        <thead>
          <tr className="border-b border-border">
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                className={cx(
                  'h-control px-3 font-mono text-label whitespace-nowrap text-muted uppercase',
                  column.align === 'end' && 'text-right',
                )}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={rowKey(row)} className="border-b border-border last:border-0">
              {columns.map((column, index) => {
                const Cell = index === 0 ? 'th' : 'td';
                return (
                  <Cell
                    key={column.key}
                    {...(index === 0 && { scope: 'row' })}
                    className={cx(
                      'ck-user-text h-control px-3 py-1 align-middle font-normal',
                      column.align === 'end' && 'text-right tabular-nums',
                    )}
                  >
                    {column.cell(row)}
                  </Cell>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
