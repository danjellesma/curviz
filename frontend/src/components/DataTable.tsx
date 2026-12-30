import {
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useState,
  type KeyboardEvent,
  type ReactElement,
} from "react";
import { CardActionsContext, CardExportContext } from "./Card";
import { EmptyState } from "./EmptyState";
import { TableActions } from "./TableActions";
import { useExportPath } from "./exportPath";
import { middleTruncate } from "../lib/truncate";
import {
  computeTotals,
  formatCell,
  isSummable,
  limitRows,
  nextSort,
  sortRows,
  toCsvTable,
  type ColumnKind,
  type DataTableColumn,
  type DataTableSort,
} from "./table";
import { useDensityContribution } from "./useDensityContribution";
import "./dataTable.css";

export interface DataTableProps<T> {
  columns: readonly DataTableColumn<T>[];
  rows: readonly T[];
  rowId: (row: T) => string;
  currency?: string;
  locale?: string;
  initialSort?: DataTableSort | null;
  /** Optional totals row over the money, change and count columns. */
  totals?: boolean;
  onRowClick?: (row: T) => void;
  rowTitle?: (row: T) => string;
  emptyText: string;
  ariaLabel?: string;
  /** Opt-in collapse of long tables with a "Show all N" button. */
  rowLimit?: number;
  /** Text values that always stay at the bottom, e.g. PLACEHOLDER_NAMES from lib/sort.ts. */
  placeholderNames?: readonly string[];
  /** Card name in the download filename; defaults to `ariaLabel`, then "table". */
  exportCard?: string;
  /** False when the surrounding card supplies the export actions in its header. */
  exportActions?: boolean;
}

function numericClass(kind: ColumnKind): string | undefined {
  return kind === "text" ? undefined : "num";
}

/**
 * The generic §3.1 table. Every value, sort comparison, total and row limit comes from the
 * pure `table.ts` helpers; a header click changes the sort and never removes it.
 */
export function DataTable<T,>({
  columns,
  rows,
  rowId,
  currency = "USD",
  locale = "en-US",
  initialSort = null,
  totals = false,
  onRowClick,
  rowTitle,
  emptyText,
  ariaLabel,
  rowLimit,
  placeholderNames,
  exportCard,
  exportActions = true,
}: DataTableProps<T>): ReactElement {
  const [sort, setSort] = useState<DataTableSort | null>(initialSort ?? null);
  const [expanded, setExpanded] = useState(false);

  const sorted = useMemo(
    () => sortRows(columns, rows, sort, { placeholderNames }),
    [columns, rows, sort, placeholderNames],
  );
  const visible = useMemo(
    () => limitRows(sorted, rowLimit, expanded),
    [sorted, rowLimit, expanded],
  );
  const totalsById = useMemo(
    () => (totals ? computeTotals(columns, rows) : {}),
    [totals, columns, rows],
  );
  const firstTextId = useMemo(
    () => columns.find((column) => column.kind === "text")?.id,
    [columns],
  );

  const exportPath = useExportPath(exportCard ?? ariaLabel ?? "table");
  const exportData = useCallback(
    () => toCsvTable(columns, rows, currency),
    [columns, rows, currency],
  );
  const actionsId = useId();
  const cardActions = useContext(CardActionsContext);
  const actions = useMemo(
    () =>
      exportActions && rows.length > 0 ? (
        <TableActions
          table={exportData}
          target={exportPath}
          label={ariaLabel ?? exportPath.card}
        />
      ) : null,
    [exportActions, rows.length, exportData, exportPath, ariaLabel],
  );

  // Inside a Card the buttons belong in the header slot (§4.6); on their own they sit
  // above the table.
  useEffect(() => {
    if (!cardActions || !actions) return undefined;
    return cardActions(actionsId, actions);
  }, [cardActions, actionsId, actions]);

  // Without export actions of its own (a ChartCard's table view), the table still offers its
  // row density in the card's menu for as long as it is on screen.
  const cardMenu = useContext(CardExportContext);
  const density = useDensityContribution();
  const offersDensity = !exportActions && rows.length > 0;
  useEffect(() => {
    if (!cardMenu || !offersDensity) return undefined;
    return cardMenu(actionsId, density);
  }, [cardMenu, offersDensity, actionsId, density]);

  if (rows.length === 0) return <EmptyState message={emptyText} />;

  const hasMore = rowLimit !== undefined && rows.length > rowLimit && !expanded;

  const handleKeyDown = (event: KeyboardEvent<HTMLTableRowElement>, row: T) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    onRowClick?.(row);
  };

  return (
    <>
      {cardActions ? null : actions}
      <div className="table-scroll">
        <table className="data-table" aria-label={ariaLabel}>
          <thead>
            <tr>
              {columns.map((column) => {
                const direction = sort?.id !== column.id ? null : sort.desc ? "descending" : "ascending";
                return (
                  <th
                    key={column.id}
                    className={numericClass(column.kind)}
                    aria-sort={direction ?? "none"}
                  >
                    <button
                      type="button"
                      className="th-sort"
                      onClick={() => setSort((current) => nextSort(current, column.id, column.descFirst))}
                    >
                      <span className="th-label">{column.header}</span>
                      <span className="sort-indicator" aria-hidden="true">
                        {direction === null ? "" : direction === "ascending" ? "▲" : "▼"}
                      </span>
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => (
              <tr
                key={rowId(row)}
                className={onRowClick ? "clickable-row" : undefined}
                title={rowTitle ? rowTitle(row) : undefined}
                tabIndex={onRowClick ? 0 : undefined}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                onKeyDown={onRowClick ? (event) => handleKeyDown(event, row) : undefined}
              >
                {columns.map((column) => {
                  if (column.cell) {
                    return (
                      <td key={column.id} className={numericClass(column.kind)}>
                        {column.cell(row)}
                      </td>
                    );
                  }
                  const text = formatCell(column, column.value(row), currency, locale);
                  if (column.middle === undefined || column.kind !== "text") {
                    return (
                      <td key={column.id} className={numericClass(column.kind)}>
                        {text}
                      </td>
                    );
                  }
                  return (
                    <td key={column.id} className="cell-mono" title={text}>
                      {middleTruncate(text, column.middle)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
          {totals ? (
            <tfoot>
              <tr>
                {columns.map((column) =>
                  column.id === firstTextId ? (
                    <td key={column.id}>Total</td>
                  ) : (
                    <td key={column.id} className={numericClass(column.kind)}>
                      {isSummable(column.kind)
                        ? formatCell(column, totalsById[column.id] ?? 0, currency, locale)
                        : null}
                    </td>
                  ),
                )}
              </tr>
            </tfoot>
          ) : null}
        </table>
      </div>
      {hasMore ? (
        <div className="table-footer">
          <button type="button" className="show-all" onClick={() => setExpanded(true)}>
            Show all {rows.length}
          </button>
        </div>
      ) : null}
    </>
  );
}
