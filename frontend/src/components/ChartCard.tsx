/**
 * The card every chart sits in: the chart with its accessible name and image exports, the same
 * numbers as a table behind the "Table" toggle with CSV and copy, and the error and empty
 * states. A card that uses it only builds an option and describes its columns.
 */
import { useCallback, useRef, type ReactElement, type ReactNode } from "react";

import { chartAriaLabel } from "../charts/aria";
import { Chart, type ChartHandle, type ChartProps } from "../charts/Chart";
import { formatRangeLabel } from "../filters/dateRange";
import type { CsvTable } from "../lib/csv";
import { Card, type CardProps } from "./Card";
import { ChartActions } from "./ChartActions";
import { DataTable, type DataTableProps } from "./DataTable";
import { EmptyState } from "./EmptyState";
import { TableActions } from "./TableActions";
import { useExportPath } from "./exportPath";
import { toCsvTable } from "./table";

/** What every chart card accepts from its tab, whatever it draws. */
export interface CardStateProps {
  /** Why the card's query failed; shown in place of its content. */
  error?: string | null;
  /** Keeps the previous render visible while the next one loads. */
  dimmed?: boolean;
}

export interface ChartCardProps<T>
  extends CardStateProps,
    Pick<ChartProps, "height" | "tooltip" | "onItemClick" | "onLegendChange" | "exportOption">,
    Pick<CardProps, "tone"> {
  title: string;
  subtitle: string;
  /** Card name in download filenames; defaults to `title`. */
  exportCard?: string;
  currency?: string;
  /** The chart, or `null` when there is nothing to draw. */
  option: ChartProps["option"] | null;
  emptyText: string;
  emptyHint?: string;
  /** The chart's accessible name; `range` defaults to the selected dates. */
  aria: { kind: string; subject: string; range?: string | null };
  /** The table view, offered whenever it has rows. `ariaLabel` defaults to `title`. */
  table: Omit<DataTableProps<T>, "currency" | "emptyText" | "exportActions">;
  tableNote?: ReactNode;
  /** The CSV and clipboard export when it is not the table as shown. */
  exportTable?: CsvTable;
  /** Hints under the chart. */
  children?: ReactNode;
}

export function ChartCard<T>({
  title,
  subtitle,
  exportCard = title,
  currency,
  option,
  exportOption,
  tone,
  emptyText,
  emptyHint,
  aria,
  height,
  tooltip,
  onItemClick,
  onLegendChange,
  table,
  tableNote,
  exportTable,
  children,
  error,
  dimmed,
}: ChartCardProps<T>): ReactElement {
  const target = useExportPath(exportCard);
  const chartRef = useRef<ChartHandle>(null);
  const { columns, rows } = table;
  const csv = useCallback(
    () => exportTable ?? toCsvTable(columns, rows, currency),
    [exportTable, columns, rows, currency],
  );
  const hasTable = rows.length > 0;

  return (
    <Card
      title={title}
      subtitle={subtitle}
      error={error}
      dimmed={dimmed}
      tone={tone}
      actions={
        hasTable ? (
          <TableActions table={csv} target={target} label={title} tableShown={false} />
        ) : undefined
      }
      table={
        hasTable ? (
          <>
            <DataTable
              ariaLabel={title}
              {...table}
              currency={currency}
              emptyText={emptyText}
              exportActions={false}
            />
            {tableNote}
          </>
        ) : undefined
      }
    >
      {option === null ? (
        <EmptyState message={emptyText} hint={emptyHint} />
      ) : (
        <>
          <ChartActions chartRef={chartRef} title={title} subtitle={subtitle} target={target} />
          <Chart
            ref={chartRef}
            option={option}
            exportOption={exportOption}
            currency={currency}
            height={height}
            tooltip={tooltip}
            onItemClick={onItemClick}
            onLegendChange={onLegendChange}
            ariaLabel={chartAriaLabel({
              ...aria,
              range: aria.range === undefined ? formatRangeLabel(target.from, target.to) : aria.range,
            })}
          />
          {children}
        </>
      )}
    </Card>
  );
}
