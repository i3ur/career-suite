import type { ReactNode } from "react";

export interface Column<Row> {
  /** Stable key for the column. */
  key: string;
  header: ReactNode;
  /** The cell. Without it the cell shows `row[key]`. */
  cell?: (row: Row) => ReactNode;
  /** Right-aligned, tabular figures. */
  numeric?: boolean;
}

/** A plain data table: columns, rows, and a message when there are no rows. */
export function Table<Row>(props: {
  columns: Column<Row>[];
  rows: Row[];
  rowKey: (row: Row) => string;
  empty?: ReactNode;
  caption?: string;
}) {
  const { columns, rows, rowKey, empty = "Nothing here yet.", caption } = props;
  return (
    <div className="ck-table-wrap">
      <table className="ck-table">
        {caption && <caption className="ck-visually-hidden">{caption}</caption>}
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column.key} scope="col" className={column.numeric ? "ck-num" : undefined}>
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td className="ck-table-empty" colSpan={columns.length}>
                {empty}
              </td>
            </tr>
          ) : (
            rows.map((row) => (
              <tr key={rowKey(row)}>
                {columns.map((column) => (
                  <td key={column.key} className={column.numeric ? "ck-num" : undefined}>
                    {column.cell ? column.cell(row) : String((row as Record<string, unknown>)[column.key] ?? "")}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
