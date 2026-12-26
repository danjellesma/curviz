/**
 * The tag coverage card (plan chunk 5.5): how much of the selected spend carries the
 * selected tag key, as one stacked bar (tagged / untagged), and the same numbers for every
 * tag key behind the Card's "Table" toggle. Clicking a table row selects that key.
 *
 * The table compares every key, and its export buttons sit in the card header next to the
 * chart's image actions, so CSV and copy work whether the chart or the table is showing.
 */
import { useMemo, type ReactElement } from "react";
import { useQueries } from "@tanstack/react-query";

import type { EChartsOption } from "../charts/Chart";
import { buildCoverageBarOption, COVERAGE_TOOLTIP } from "../charts/coverage";
import { overviewColors } from "../charts/overview";
import { ChartCard } from "../components/ChartCard";
import type { DataTableColumn } from "../components/table";
import { useDataSource } from "../data/context";
import { cardState } from "../data/hooks";
import type { Meta } from "../data/source";
import { formatRangeLabel } from "../filters/dateRange";
import { measureLabel } from "../lib/measure";
import { useViewState } from "../state/context";
import { resolveRange } from "../state/url";
import { useResolvedTheme } from "../theme";
import { coverageRows, type KeyCoverage } from "./coverage";
import { buildCoverageSpecs, coverageKeys } from "./specs";

export interface CoverageCardProps {
  meta: Meta;
  tagKey: string;
  title?: string;
  /** Receives the key of a clicked table row; without it the rows are not clickable. */
  onSelectKey?: (key: string) => void;
}

export function CoverageCard({
  meta,
  tagKey,
  title = "Tag coverage",
  onSelectKey,
}: CoverageCardProps): ReactElement {
  const theme = useResolvedTheme();
  const source = useDataSource();
  const { state, ready } = useViewState();
  const { currency } = meta;
  const range = resolveRange(state.range, meta.date_max, meta.date_min);

  // Two tiny queries per key (total, untagged), capped at `MAX_COVERAGE_KEYS` keys.
  const { keys, omitted } = useMemo(() => coverageKeys(meta.tag_keys), [meta.tag_keys]);
  const specs = useMemo(
    () => keys.map((key) => buildCoverageSpecs(state, meta, key)),
    [keys, state, meta],
  );
  const results = useQueries({
    queries: specs.flatMap((pair) =>
      [pair.total, pair.untagged].map((spec) => ({
        queryKey: ["query", spec],
        queryFn: () => source.query(spec),
        enabled: ready,
      })),
    ),
  });
  const rows = useMemo(() => {
    const cost = (index: number): number | undefined => results[index]?.data?.total.cost;
    return coverageRows(
      keys,
      new Map(keys.map((key, index) => [key, cost(index * 2)])),
      new Map(keys.map((key, index) => [key, cost(index * 2 + 1)])),
    );
  }, [keys, results]);
  const selected = rows.find((row) => row.key === tagKey) ?? null;

  const option = useMemo<EChartsOption | null>(() => {
    if (!selected || selected.total <= 0) return null;
    return buildCoverageBarOption({
      tagged: selected.tagged,
      untagged: selected.untagged,
      colors: { ...overviewColors() },
      currency,
    }) as EChartsOption;
    // `theme` is a dependency so a light/dark switch repaints with the new palette.
  }, [selected, currency, theme]);

  const columns = useMemo<DataTableColumn<KeyCoverage>[]>(
    () => [
      { id: "key", header: "Tag key", kind: "text", value: (row) => row.key, descFirst: false },
      { id: "tagged", header: "Tagged cost", kind: "money", value: (row) => row.tagged },
      { id: "untagged", header: "Untagged cost", kind: "money", value: (row) => row.untagged },
      { id: "coverage", header: "Coverage", kind: "percent", value: (row) => row.coverage },
    ],
    [],
  );

  return (
    <ChartCard
      title={title}
      subtitle={`${measureLabel(state.measure)} · share of spend with ${tagKey} set · ${formatRangeLabel(range.from, range.to)}`}
      {...cardState(...results)}
      currency={currency}
      option={option}
      emptyText={selected ? "No spend to cover for this selection." : "Loading coverage…"}
      height={1}
      tooltip={COVERAGE_TOOLTIP}
      aria={{
        kind: "stacked bar",
        subject: `tagged and untagged spend for tag key ${tagKey}`,
      }}
      table={{
        columns,
        rows,
        rowId: (row) => row.key,
        initialSort: { id: "coverage", desc: false },
        onRowClick: onSelectKey ? (row) => onSelectKey(row.key) : undefined,
        rowTitle: onSelectKey ? (row) => `${row.key}: click to select` : undefined,
      }}
      tableNote={
        omitted > 0 ? (
          <p className="hint">
            Showing the first {keys.length} of {meta.tag_keys.length} tag keys.
          </p>
        ) : null
      }
    />
  );
}
