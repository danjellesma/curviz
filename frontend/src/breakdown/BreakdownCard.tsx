/**
 * The Breakdown card (plan chunk 5.1): a treemap of the shown levels, a note for spend a
 * tile cannot hold, and the same rows with a share behind the Card's "Table" toggle.
 *
 * Thin by design: `breakdown/plan.ts` shapes the rows, `charts/treemap.ts` builds the tile
 * tree and the option, and this file wires them to `<Chart>` and `DataTable`. A click on any
 * tile (a child included) drills into its top-level ancestor. The folded "Other" opens
 * instead: at `otherDepth` N the chart, the note and the table all show only the values it held.
 */
import { useMemo, type ReactElement } from "react";

import type { EChartsOption } from "../charts/Chart";
import { overviewColors } from "../charts/overview";
import {
  buildTreemapOption,
  buildTreemapTree,
  excludedNote,
  hasFoldedOther,
  leavesInOther,
} from "../charts/treemap";
import { ChartCard } from "../components/ChartCard";
import type { DataTableColumn } from "../components/table";
import { cardState, useSpecQuery } from "../data/hooks";
import type { Meta } from "../data/source";
import { groupColumnLabel } from "../explorer/controls";
import { formatRangeLabel } from "../filters/dateRange";
import { measureLabel } from "../lib/measure";
import { dimensionValueTitle } from "../overview/labels";
import { useViewState } from "../state/context";
import { resolveRange } from "../state/url";
import { useResolvedTheme } from "../theme";
import {
  buildBreakdownPlan,
  buildTableRows,
  clickHint,
  levelLabel,
  toBreakdownRows,
  valueLabel,
  type TableRow,
} from "./plan";

export interface BreakdownCardProps {
  meta: Meta;
  title?: string;
  /** Receives the raw top-level value of a clicked tile or row; without it nothing drills. */
  onDrill?: (value: string) => void;
  /** How many times "Other" has been opened in this view. */
  otherDepth?: number;
  /** Opens the folded "Other" tile; without it that tile does nothing. */
  onOpenOther?: () => void;
}

export function BreakdownCard({
  meta,
  title = "Cost breakdown",
  onDrill,
  otherDepth = 0,
  onOpenOther,
}: BreakdownCardProps): ReactElement {
  const { state } = useViewState();
  const plan = useMemo(() => buildBreakdownPlan(state, meta), [state, meta]);
  const query = useSpecQuery(plan.dims.length >= 2 ? plan.spec : null);
  const { data } = query;
  const { shown } = plan;
  const { currency, account_names: accountNames } = meta;
  const measure = measureLabel(state.measure);
  const range = resolveRange(state.range, meta.date_max, meta.date_min);
  // The last level has nothing below it to drill into.
  const drill = plan.path.length < plan.dims.length - 1 ? onDrill : undefined;
  const theme = useResolvedTheme();

  const labelFor = useMemo(
    () => (level: number, raw: string) => valueLabel(shown[level] ?? "", raw, accountNames),
    [shown, accountNames],
  );
  const rows = useMemo(
    () => (data ? leavesInOther(toBreakdownRows(data, shown.length), labelFor, otherDepth) : []),
    [data, shown, labelFor, otherDepth],
  );

  const tree = useMemo(
    () =>
      data
        ? buildTreemapTree({
            leaves: rows,
            ranking: data.ranking,
            colors: { ...overviewColors() },
            labelFor,
          })
        : null,
    // `theme` is a dependency so a light/dark switch repaints with the new palette.
    [data, rows, labelFor, theme],
  );

  const option = useMemo<EChartsOption | null>(
    () =>
      tree === null || tree.nodes.length === 0
        ? null
        : (buildTreemapOption({
            nodes: tree.nodes,
            total: tree.total,
            colors: { ...overviewColors() },
            currency,
          }) as EChartsOption),
    [tree, currency, theme],
  );

  const tableRows = useMemo(() => buildTableRows(rows, labelFor), [rows, labelFor]);
  const columns = useMemo<DataTableColumn<TableRow>[]>(
    () => [
      ...shown.map((key, level): DataTableColumn<TableRow> => ({
        id: `level-${level}`,
        header: groupColumnLabel(key),
        kind: "text",
        value: (row) =>
          key === "service" ? (row.keys[level] ?? "") : (row.names[level] ?? ""),
        descFirst: false,
        ...(key === "service"
          ? {
              cell: (row: TableRow) => (
                <span title={dimensionValueTitle("service", row.keys[level] ?? "", accountNames)}>
                  {row.names[level] ?? ""}
                </span>
              ),
            }
          : {}),
      })),
      { id: "cost", header: "Cost", kind: "money", value: (row) => row.cost },
      { id: "share", header: "Share", kind: "percent", value: (row) => row.share },
    ],
    [shown, accountNames],
  );

  const openOther = tree && hasFoldedOther(tree.nodes) ? onOpenOther : undefined;
  const hint = clickHint(drill !== undefined, openOther !== undefined);
  const note = tree ? excludedNote(tree.excluded, currency) : null;

  return (
    <ChartCard
      title={title}
      exportCard={otherDepth > 0 ? `${title} other ${otherDepth}` : undefined}
      subtitle={[
        measure,
        shown.map((key) => levelLabel(meta, key)).join(" › "),
        ...(otherDepth > 0 ? ["Values in Other"] : []),
        formatRangeLabel(range.from, range.to),
      ].join(" · ")}
      {...cardState(query)}
      currency={currency}
      option={option}
      emptyText={
        data === undefined
          ? "Loading the breakdown…"
          : tableRows.length === 0
            ? "No spend to break down for this selection."
            : "No positive spend to draw as tiles."
      }
      emptyHint={note ?? undefined}
      height="tree"
      aria={{
        kind: "treemap",
        subject: `${measure} breakdown by ${shown.map(groupColumnLabel).join(" then ").toLowerCase()}${
          otherDepth > 0 ? ", values in Other" : ""
        }`,
      }}
      onItemClick={({ data: item }) => {
        const value = (item as { drill?: string | null } | undefined)?.drill;
        if (typeof value === "string") drill?.(value);
        else if (value === null) openOther?.();
      }}
      table={{
        columns,
        rows: tableRows,
        rowId: (row) => row.id,
        initialSort: { id: "cost", desc: true },
        onRowClick: drill ? (row) => drill(row.drill) : undefined,
        rowTitle: drill ? () => "Click to drill into this value" : undefined,
      }}
    >
      {hint ? <p className="hint">{hint}</p> : null}
      {note ? <p className="hint">{note}</p> : null}
    </ChartCard>
  );
}
