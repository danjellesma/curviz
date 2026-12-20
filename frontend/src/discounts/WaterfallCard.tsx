/**
 * The waterfall card (plan chunk 6.2): public on-demand cost down to net amortized cost, with
 * a table of every step behind the "Table" toggle. `discounts/waterfall.ts` walks the steps,
 * `charts/waterfall.ts` draws them.
 */
import { useMemo, type ReactElement } from "react";

import type { EChartsOption } from "../charts/Chart";
import { overviewColors } from "../charts/overview";
import { buildWaterfallOption } from "../charts/waterfall";
import { ChartCard, type CardStateProps } from "../components/ChartCard";
import type { DataTableColumn } from "../components/table";
import type { WaterfallStep } from "../data/source";
import { useResolvedTheme } from "../theme";
import { drawnRows, waterfallRows, type WaterfallRow } from "./waterfall";

const TITLE = "Cost waterfall";

export interface WaterfallCardProps extends CardStateProps {
  steps: readonly WaterfallStep[] | undefined;
  currency: string;
  subtitle: string;
  emptyText: string;
}

export function WaterfallCard({
  steps,
  currency,
  subtitle,
  emptyText,
  error,
  dimmed,
}: WaterfallCardProps): ReactElement {
  const theme = useResolvedTheme();

  const rows = useMemo(() => waterfallRows(steps ?? []), [steps]);
  const drawn = useMemo(() => drawnRows(rows), [rows]);
  // Nothing to draw when the selection has no cost at all.
  const empty = rows.every((row) => row.value === 0);

  const option = useMemo<EChartsOption | null>(() => {
    if (empty) return null;
    return buildWaterfallOption({
      rows: drawn,
      colors: overviewColors(),
      currency,
    }) as EChartsOption;
    // `theme` repaints the chart when the palette changes.
  }, [drawn, empty, currency, theme]);

  const columns = useMemo<DataTableColumn<WaterfallRow>[]>(
    () => [
      { id: "step", header: "Step", kind: "text", value: (row) => row.label, descFirst: false },
      {
        id: "amount",
        header: "Amount",
        kind: "money",
        value: (row) => row.value,
      },
      { id: "running", header: "Running total", kind: "money", value: (row) => row.to },
      { id: "share", header: "Share of on-demand", kind: "percent", value: (row) => row.share },
    ],
    [],
  );

  return (
    <ChartCard
      title={TITLE}
      subtitle={subtitle}
      error={error}
      dimmed={dimmed}
      currency={currency}
      option={option}
      emptyText={steps === undefined ? "Loading…" : emptyText}
      height={drawn.length}
      aria={{
        kind: "waterfall",
        subject: `cost from public on-demand to net amortized: ${drawn.map((row) => row.label).join(", ")}`,
      }}
      table={{ columns, rows: empty ? [] : rows, rowId: (row) => row.id }}
    />
  );
}
