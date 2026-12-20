/**
 * The coverage card (plan chunk 6.3): covered on-demand cost over covered plus coverable
 * on-demand cost, per service, as horizontal bars on a 0-100% axis. Every service is in
 * the table behind the Card's "Table" toggle.
 */
import { useMemo, type ReactElement } from "react";

import type { EChartsOption } from "../charts/Chart";
import { buildCoverageByServiceOption } from "../charts/commitments";
import { overviewColors } from "../charts/overview";
import { ChartCard, type CardStateProps } from "../components/ChartCard";
import type { DataTableColumn } from "../components/table";
import { dimensionValueLabel, dimensionValueTitle } from "../overview/labels";
import { useResolvedTheme } from "../theme";
import { coverageBars, type CoverageRow } from "./model";

const TITLE = "Coverage by service";

export interface CoverageByServiceCardProps extends CardStateProps {
  rows: readonly CoverageRow[];
  currency: string;
  subtitle: string;
  emptyText: string;
}

export function CoverageByServiceCard({
  rows,
  currency,
  subtitle,
  emptyText,
  error,
  dimmed,
}: CoverageByServiceCardProps): ReactElement {
  const theme = useResolvedTheme();

  const bars = useMemo(() => coverageBars(rows), [rows]);
  const option = useMemo<EChartsOption | null>(() => {
    if (bars.length === 0) return null;
    return buildCoverageByServiceOption({
      entries: bars.map((row) => ({
        service: dimensionValueLabel("service", row.service),
        coverage: row.coverage ?? 0,
        covered: row.covered,
        eligible: row.eligible,
      })),
      colors: { ...overviewColors() },
      currency,
    }) as EChartsOption;
    // `theme` repaints the chart when the palette changes.
  }, [bars, currency, theme]);

  const columns = useMemo<DataTableColumn<CoverageRow>[]>(
    () => [
      {
        id: "service",
        header: "Service",
        kind: "text",
        value: (row) => row.service,
        descFirst: false,
        cell: (row) => (
          <span title={dimensionValueTitle("service", row.service)}>
            {dimensionValueLabel("service", row.service)}
          </span>
        ),
      },
      { id: "covered", header: "Covered on-demand cost", kind: "money", value: (row) => row.covered },
      { id: "eligible", header: "Not covered", kind: "money", value: (row) => row.eligible },
      { id: "coverage", header: "Coverage", kind: "percent", value: (row) => row.coverage },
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
      emptyText={emptyText}
      height={bars.length}
      aria={{
        kind: "horizontal bar",
        subject: "commitment coverage by service as a percent of coverable on-demand cost",
      }}
      table={{
        columns,
        rows,
        rowId: (row) => row.service,
        initialSort: { id: "coverage", desc: true },
        ariaLabel: "Commitment coverage by service",
      }}
    />
  );
}
