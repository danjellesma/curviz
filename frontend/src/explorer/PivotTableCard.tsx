/**
 * The Explorer's pivot table card (plan chunk 3.4): below the chart, every value of the
 * current grouping against the periods, with Total, Share and a totals row.
 *
 * The card is thin. `explorer/pivotTable.ts` decides the caps, the sort, the shares, the
 * totals and the search match; this file renders that model, owns the local state (the raw
 * search text, settled through `useDebouncedValue`, and whether every row is shown) and words
 * the notes that explain a capped column set or a filtered body.
 *
 * Two details carry over from the chunk:
 *
 * - the totals row is summed over **every** value, so a search that hides rows cannot
 *   make the totals disagree with the chart above; the note says so when it happens;
 * - account values are ids in the export, so they read as "name (id)" exactly like the
 *   Overview's ranking (`overview/labels.ts`), searched by either part.
 */
import { useCallback, useMemo, useState, useSyncExternalStore, type ReactElement } from "react";

import { Card } from "../components/Card";
import { EmptyState } from "../components/EmptyState";
import { TableActions } from "../components/TableActions";
import { useExportPath } from "../components/exportPath";
import { limitRows } from "../components/table";
import { cardState, useCostQuery } from "../data/hooks";
import type { Meta } from "../data/source";
import { formatRangeLabel } from "../filters/dateRange";
import { useDebouncedValue } from "../filters/debounce";
import { formatMoneyExact, formatPercent, formatPeriod } from "../lib/format";
import { measureLabel } from "../lib/measure";
import { isPrinting, subscribePrinting } from "../lib/print";
import { dimensionValueTitle } from "../overview/labels";
import { useViewState } from "../state/context";
import { granularityLabel, groupColumnLabel } from "./controls";
import { PIVOT_ROWS_MAX, buildPivotTable, pivotTableToCsv } from "./pivotTable";
import { buildExplorerPlan } from "./plan";

export interface PivotTableCardProps {
  meta: Meta;
  title?: string;
}

export function PivotTableCard({ meta, title = "Cost table" }: PivotTableCardProps): ReactElement {
  const { state } = useViewState();
  const { pivot, groupKey, granularity, range } = useMemo(
    () => buildExplorerPlan(state, meta),
    [state, meta],
  );
  const query = useCostQuery(pivot);
  const { data } = query;
  const { currency, account_names: accountNames } = meta;
  const subtitle = [
    measureLabel(state.measure),
    ...(groupKey === null ? [] : [`all ${groupColumnLabel(groupKey).toLowerCase()} values`]),
    granularityLabel(granularity).toLowerCase(),
    formatRangeLabel(range.from, range.to),
  ].join(" · ");
  const [search, setSearch] = useState("");
  const settledSearch = useDebouncedValue(search);
  // Remembered per grouping: opening 60 services must not open 3,000 usage types.
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const printing = useSyncExternalStore(subscribePrinting, isPrinting, isPrinting);

  const table = useMemo(
    () =>
      data
        ? buildPivotTable(data, { groupKey, accountNames, search: settledSearch })
        : null,
    [data, groupKey, accountNames, settledSearch],
  );

  // The CSV keeps every period, not just the 24 columns on screen.
  const exportPath = useExportPath(title);
  const exportTable = useCallback(
    () =>
      data
        ? pivotTableToCsv(
            buildPivotTable(data, {
              groupKey,
              accountNames,
              search: settledSearch,
              maxPeriods: Number.MAX_SAFE_INTEGER,
            }),
            groupColumnLabel(groupKey),
            currency,
          )
        : { header: [], rows: [] },
    [data, groupKey, accountNames, settledSearch, currency],
  );

  if (table === null || table.rowCount === 0) {
    return (
      <Card title={title} subtitle={subtitle} {...cardState(query)}>
        <EmptyState message="No spend to show in this table for this selection." />
      </Card>
    );
  }

  const nameHeader = groupColumnLabel(groupKey);
  const periodCount = table.periods.length + table.hiddenPeriods;
  const needle = settledSearch.trim();
  const expanded = printing || (groupKey !== null && expandedKey === groupKey);
  const visible = limitRows(table.rows, PIVOT_ROWS_MAX, expanded);

  const notes: string[] = [];
  if (table.hiddenPeriods > 0) {
    notes.push(
      `Showing the latest ${table.periods.length} of ${periodCount} periods. ` +
        "Total and share cover the full range.",
    );
  }
  if (needle) {
    notes.push(
      table.matchCount === 0
        ? `No value matches “${needle}”. The totals row still covers all ${table.rowCount}.`
        : `${table.matchCount} of ${table.rowCount} values match “${needle}”. ` +
            `The totals row covers all ${table.rowCount}.`,
    );
  }

  return (
    <Card
      title={title}
      subtitle={subtitle}
      {...cardState(query)}
      actions={
        table.matchCount > 0 ? (
          <TableActions table={exportTable} target={exportPath} label={title} />
        ) : undefined
      }
    >
      {groupKey === null ? null : (
        <label className="pivot-search">
          <span>Search values</span>
          <input
            type="search"
            aria-keyshortcuts="/"
            title="Press / to search"
            value={search}
            placeholder="Filter rows by name"
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
      )}

      <div className="table-scroll">
        <table
          className="data-table pivot-table"
          aria-label={`${title}: ${nameHeader} by period`}
        >
          <thead>
            <tr>
              <th scope="col">{nameHeader}</th>
              {table.periods.map((period) => (
                <th key={period} scope="col" className="num">
                  {formatPeriod(period, granularity, {
                    spansMultipleYears: table.spansMultipleYears,
                  })}
                </th>
              ))}
              <th scope="col" className="num">
                Total
              </th>
              <th scope="col" className="num">
                Share
              </th>
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => (
              <tr key={row.id}>
                <td
                  title={dimensionValueTitle(
                    groupKey,
                    row.raw ?? row.key[0] ?? row.name,
                    accountNames,
                  )}
                >
                  {row.name}
                </td>
                {table.periods.map((period) => (
                  <td key={period} className="num">
                    {formatMoneyExact(row.values[period] ?? 0, currency)}
                  </td>
                ))}
                <td className="num">{formatMoneyExact(row.total, currency)}</td>
                <td className="num">{formatPercent(row.share)}</td>
              </tr>
            ))}
          </tbody>
          {groupKey === null ? null : (
            <tfoot>
              <tr>
                <td>Total</td>
                {table.periods.map((period) => (
                  <td key={period} className="num">
                    {formatMoneyExact(table.periodTotals[period] ?? 0, currency)}
                  </td>
                ))}
                <td className="num">{formatMoneyExact(table.grandTotal, currency)}</td>
                <td className="num">{formatPercent(table.grandShare)}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {visible.length < table.rows.length ? (
        <div className="table-footer">
          <button type="button" className="show-all" onClick={() => setExpandedKey(groupKey)}>
            Show all {table.rows.length}
          </button>
        </div>
      ) : null}

      {notes.map((note) => (
        <p key={note} className="hint">
          {note}
        </p>
      ))}
    </Card>
  );
}
