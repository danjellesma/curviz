/**
 * The utilization card (plan chunk 6.3): one line per commitment kind over time on a 0-100%
 * axis, and the same numbers as a table behind the Card's "Table" toggle.
 */
import { useMemo, type ReactElement } from "react";

import type { EChartsOption } from "../charts/Chart";
import { buildUtilizationOption } from "../charts/commitments";
import { overviewColors } from "../charts/overview";
import { ChartCard, type CardStateProps } from "../components/ChartCard";
import type { DataTableColumn } from "../components/table";
import type { CommitmentKind, CommitmentsResult } from "../data/source";
import { useResolvedTheme } from "../theme";
import { kindLabel, utilizationLines } from "./model";

const TITLE = "Utilization";

interface PeriodRow {
  period: string;
  values: Partial<Record<CommitmentKind, number | null>>;
}

export interface UtilizationCardProps extends CardStateProps {
  data: CommitmentsResult | undefined;
  subtitle: string;
  emptyText: string;
}

export function UtilizationCard({
  data,
  subtitle,
  emptyText,
  error,
  dimmed,
}: UtilizationCardProps): ReactElement {
  const theme = useResolvedTheme();

  const { periods, lines } = useMemo(
    () => (data ? utilizationLines(data) : { periods: [], lines: [] }),
    [data],
  );
  const granularity = data?.granularity ?? "day";

  const option = useMemo<EChartsOption | null>(() => {
    if (periods.length === 0) return null;
    return buildUtilizationOption({
      periods,
      lines: lines.map((line) => ({ ...line, name: kindLabel(line.kind) })),
      colors: { ...overviewColors() },
      granularity,
    }) as EChartsOption;
    // `theme` repaints the chart when the palette changes.
  }, [periods, lines, granularity, theme]);

  const columns = useMemo<DataTableColumn<PeriodRow>[]>(
    () => [
      { id: "period", header: "Period", kind: "text", value: (row) => row.period, descFirst: false },
      ...lines.map(
        (line): DataTableColumn<PeriodRow> => ({
          id: line.kind,
          header: `${kindLabel(line.kind)} utilization`,
          kind: "percent",
          value: (row) => row.values[line.kind] ?? null,
        }),
      ),
    ],
    [lines],
  );
  const rows = useMemo<PeriodRow[]>(
    () =>
      periods.map((period, slot) => ({
        period,
        values: Object.fromEntries(lines.map((line) => [line.kind, line.values[slot]])),
      })),
    [periods, lines],
  );

  return (
    <ChartCard
      title={TITLE}
      subtitle={subtitle}
      error={error}
      dimmed={dimmed}
      option={option}
      emptyText={emptyText}
      height="series"
      aria={{
        kind: "line",
        subject: "commitment utilization over time, one line per kind, 0 to 100 percent axis",
      }}
      table={{
        columns,
        rows,
        rowId: (row) => row.period,
        initialSort: { id: "period", desc: false },
        ariaLabel: "Commitment utilization by period",
      }}
    />
  );
}
