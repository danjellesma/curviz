/**
 * A ranked horizontal-bar card (plan chunk 3.2, §4.3): Top services and Top accounts.
 *
 * The card shows the `limit` costliest entries of the current view as a list of bars with the
 * value (and, given `previous`, the change) in a column beside them, and a table with the same numbers behind the Card's "Table" toggle.
 * Clicking a bar adds an include filter for that value; the card only reports the raw
 * group value, so an account filters by id while its bar and row read "name (id)".
 */
import { useCallback, useMemo, type ReactElement } from "react";

import type { EChartsOption } from "../charts/Chart";
import { insetForExport } from "../charts/options";
import { buildRankingBarOption } from "../charts/overview";
import { chartColors } from "../charts/palette";
import { ChartCard, type CardStateProps } from "../components/ChartCard";
import { rankingNameValue, type DataTableColumn } from "../components/table";
import type { BreakdownEntry } from "../data/pivot";
import { useResolvedTheme } from "../theme";
import { dimensionValueLabel, dimensionValueTitle } from "./labels";
import { topRanking, withChanges } from "./rankings";
import { RANKING_ROWS } from "./specs";

type RankingRow = BreakdownEntry & { change?: number; changeRatio?: number | null };

export interface RankingCardProps extends CardStateProps {
  title: string;
  subtitle: string;
  /** Header of the table's name column ("Service" or "Account"). */
  nameHeader: string;
  entries: readonly BreakdownEntry[];
  /** The dimension or tag key the entries are values of; decides how they are labelled. */
  dimension: string;
  accountNames?: Record<string, string>;
  /** Dataset-wide ranking, so each bar keeps its entity's color (§4.2). */
  ranking: readonly string[];
  currency: string;
  /** Measure label, for the chart's accessible name. */
  measure: string;
  emptyText: string;
  /** Receives the raw group value behind the clicked bar; without it nothing is clickable. */
  onSelect?: (value: string) => void;
  /** The previous period's entries; adds the change column to the chart and the table. */
  previous?: readonly BreakdownEntry[];
  /** Bars shown; defaults to `RANKING_ROWS`. §4.3 caps a horizontal bar at 12. */
  limit?: number;
  /** The table (and its export) lists every entry instead of only the bars (Tags tab). */
  fullTable?: boolean;
}

export function RankingCard({
  title,
  subtitle,
  nameHeader,
  entries,
  dimension,
  accountNames,
  ranking,
  currency,
  measure,
  emptyText,
  error,
  dimmed,
  onSelect,
  previous,
  limit = RANKING_ROWS,
  fullTable = false,
}: RankingCardProps): ReactElement {
  const clickable = onSelect !== undefined;
  const labelFor = useCallback(
    (value: string) => dimensionValueLabel(dimension, value, accountNames),
    [dimension, accountNames],
  );
  const all = useMemo<readonly RankingRow[]>(
    () => (previous ? withChanges(entries, previous) : entries),
    [entries, previous],
  );
  const rows = useMemo(() => topRanking(all, limit), [all, limit]);
  const tableRows = useMemo(
    () => (fullTable ? topRanking(all, Number.MAX_SAFE_INTEGER) : rows),
    [all, rows, fullTable],
  );
  const theme = useResolvedTheme();

  const option = useMemo<EChartsOption | null>(() => {
    if (rows.length === 0) return null;
    return buildRankingBarOption({
      entries: rows.map((row) => ({
        name: labelFor(row.name),
        value: row.cost,
        change: row.changeRatio,
        colorKey: row.name,
      })),
      ranking: [...ranking],
      colors: chartColors(),
      currency,
      seriesName: measure,
    }) as EChartsOption;
    // `theme` is a dependency so a light/dark switch repaints with the new palette.
  }, [rows, labelFor, ranking, currency, measure, theme]);

  const exportOption = useMemo(() => (option ? insetForExport(option) : undefined), [option]);

  const columns = useMemo<DataTableColumn<RankingRow>[]>(
    () => [
      {
        id: "name",
        header: nameHeader,
        kind: "text",
        value: (row) => rankingNameValue(row.name, labelFor, dimension === "service"),
        descFirst: false,
        cell: (row) => (
          <span title={dimensionValueTitle(dimension, row.name, accountNames)}>
            {labelFor(row.name)}
          </span>
        ),
      },
      { id: "cost", header: "Cost", kind: "money", value: (row) => row.cost },
      { id: "share", header: "Share", kind: "percent", value: (row) => row.share },
      ...(previous
        ? [
            {
              id: "change",
              header: "Change",
              kind: "change",
              value: (row) => row.change ?? 0,
            } satisfies DataTableColumn<RankingRow>,
          ]
        : []),
    ],
    [labelFor, nameHeader, dimension, accountNames, previous],
  );

  // The chart's y-axis carries the label already, so the tooltip title (the category)
  // stays the friendly name while the chart is searched by the raw value.
  const rawByName = useMemo(() => {
    const map = new Map<string, string>();
    for (const row of rows) map.set(labelFor(row.name), row.name);
    return map;
  }, [rows, labelFor]);

  return (
    <ChartCard
      title={title}
      subtitle={subtitle}
      error={error}
      dimmed={dimmed}
      currency={currency}
      option={option}
      exportOption={exportOption}
      emptyText={emptyText}
      height={{ list: rows.length }}
      aria={{
        kind: "horizontal bar",
        subject: `top ${rows.length} ${nameHeader.toLowerCase()} by ${measure.toLowerCase()}`,
      }}
      onItemClick={
        clickable
          ? ({ name }) => {
              const raw = name === undefined ? undefined : rawByName.get(name);
              if (raw !== undefined) onSelect?.(raw);
            }
          : undefined
      }
      table={{
        columns,
        rows: tableRows,
        rowId: (row) => row.name,
        initialSort: { id: "cost", desc: true },
        onRowClick: clickable ? (row) => onSelect?.(row.name) : undefined,
        rowTitle: clickable ? (row) => `${labelFor(row.name)}: click to filter` : undefined,
      }}
    >
      {clickable ? <p className="hint">Click a row to filter by that value.</p> : null}
    </ChartCard>
  );
}
