/**
 * The Resources table card (plan chunk 5.6): the costliest resources of the selected months
 * with their service, account and region, the change against the previous months and a
 * 12-month sparkline for each row.
 *
 * Thin on purpose. `resources/model.ts` decides the requests and the rows; this file lays
 * them out. The sparkline is an inline SVG polyline (no chart instance per row, 50 at most),
 * coloured by a class in styles/tabs.css, so the page needs no inline style.
 */
import { useCallback, useMemo, useState, type ReactElement } from "react";

import { chartAriaLabel } from "../charts/aria";
import { Card } from "../components/Card";
import { DataTable } from "../components/DataTable";
import type { DataTableColumn } from "../components/table";
import { formatPercent } from "../lib/format";
import { accountLabel, dimensionValueLabel, dimensionValueTitle } from "../overview/labels";
import { middleTruncate } from "../lib/truncate";
import { ID_DISPLAY_CHARS, sparklinePoints, type ResourceRow } from "./model";
import { ResourcePanel } from "./ResourcePanel";

const SPARK_WIDTH = 96;
const SPARK_HEIGHT = 24;

export interface ResourcesCardProps {
  subtitle: string;
  rows: readonly ResourceRow[];
  currency: string;
  accountNames?: Record<string, string>;
  /** Under the table: the month snap, the search cap, the dropped filters. */
  notes: readonly string[];
  emptyText: string;
  error?: string | null;
  dimmed?: boolean;
  /** The months the costs cover, and the ones before them the change compares with. */
  rangeLabel: string;
  previousLabel: string | null;
  /** Filters the page to the resource's service, from the details panel. */
  onFilterService: (row: ResourceRow) => void;
}

function Sparkline({ values }: { values: readonly number[] }): ReactElement | null {
  const points = sparklinePoints(values, SPARK_WIDTH, SPARK_HEIGHT);
  if (!points) return null;
  return (
    <svg
      className="row-spark"
      width={SPARK_WIDTH}
      height={SPARK_HEIGHT}
      viewBox={`0 0 ${SPARK_WIDTH} ${SPARK_HEIGHT}`}
      role="img"
      aria-label={chartAriaLabel({
        kind: "line",
        subject: "monthly cost",
        range: `last ${values.length} months`,
      })}
    >
      <polyline points={points} />
    </svg>
  );
}

function rowTitle(row: ResourceRow): string {
  const parts: string[] = [];
  if (row.changePercent !== null) parts.push(`${formatPercent(row.changePercent)} vs the previous months`);
  parts.push("click for details");
  return parts.join(", ");
}

export function ResourcesCard({
  subtitle,
  rows,
  currency,
  accountNames,
  notes,
  emptyText,
  error,
  dimmed = false,
  rangeLabel,
  previousLabel,
  onFilterService,
}: ResourcesCardProps): ReactElement {
  const columns = useMemo<DataTableColumn<ResourceRow>[]>(
    () => [
      {
        id: "id",
        header: "Resource",
        kind: "text",
        value: (row) => row.id,
        descFirst: false,
        cell: (row) => (
          <span className="resource-id" title={row.id}>
            {middleTruncate(row.id, ID_DISPLAY_CHARS)}
          </span>
        ),
      },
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
      {
        id: "account",
        header: "Account",
        kind: "text",
        value: (row) => (row.account ? accountLabel(row.account, accountNames) : ""),
        descFirst: false,
        // The name alone keeps the table inside the card; the title and the CSV carry the id.
        cell: (row) => (
          <span title={accountLabel(row.account, accountNames)}>
            {accountNames?.[row.account] || row.account}
          </span>
        ),
      },
      { id: "region", header: "Region", kind: "text", value: (row) => row.region, descFirst: false },
      { id: "cost", header: "Cost", kind: "money", value: (row) => row.cost },
      // One change column keeps the sparkline inside the card; the percent is in the title.
      { id: "change", header: "Change", kind: "change", value: (row) => row.change },
      {
        id: "trend",
        header: "12 months",
        kind: "text",
        value: () => null,
        exported: false,
        cell: (row) => <Sparkline values={row.trend} />,
      },
    ],
    [accountNames],
  );

  const [opened, setOpened] = useState<ResourceRow | null>(null);
  const closePanel = useCallback(() => setOpened(null), []);
  // The live row, so figures that load after the click still appear in the panel.
  const shown = opened && (rows.find((row) => row.id === opened.id) ?? opened);

  return (
    <>
      <Card title="Resources" subtitle={subtitle} error={error} dimmed={dimmed}>
        <DataTable
          columns={columns}
          rows={rows}
          rowId={(row) => row.id}
          currency={currency}
          initialSort={{ id: "cost", desc: true }}
          onRowClick={setOpened}
          rowTitle={rowTitle}
          emptyText={emptyText}
          ariaLabel="Resources"
          exportCard="resources"
        />
        {notes.map((note) => (
          <p key={note} className="hint">
            {note}
          </p>
        ))}
      </Card>
      {shown ? (
        <ResourcePanel
          row={shown}
          currency={currency}
          accountNames={accountNames}
          rangeLabel={rangeLabel}
          previousLabel={previousLabel}
          onFilterService={onFilterService}
          onClose={closePanel}
        />
      ) : null}
    </>
  );
}
