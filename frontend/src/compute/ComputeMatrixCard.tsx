/**
 * The Compute tab's matrix card: instance types as rows, purchase options as columns plus
 * Total, sorted by Total descending. `compute/model.ts` pivots the query result; this file
 * renders it with the shared `DataTable` inside a `Card`, so sorting, the totals row and
 * CSV/clipboard export come from the usual building blocks.
 */
import { useMemo, type ReactElement } from "react";

import { Card } from "../components/Card";
import { DataTable } from "../components/DataTable";
import type { DataTableColumn } from "../components/table";
import type { QueryResult } from "../data/source";
import { buildMatrix, type ComputeMatrixRow } from "./model";

const TITLE = "EC2 instance types by purchase option";

export interface ComputeMatrixCardProps {
  data: QueryResult | undefined;
  currency: string;
  subtitle: string;
  title?: string;
  error?: string | null;
  dimmed?: boolean;
  /** Receives the instance type of a clicked row. */
  onSelect: (instanceType: string) => void;
}

export function ComputeMatrixCard({
  data,
  currency,
  subtitle,
  title = TITLE,
  error,
  dimmed = false,
  onSelect,
}: ComputeMatrixCardProps): ReactElement {
  const matrix = useMemo(() => (data ? buildMatrix(data) : null), [data]);

  const columns = useMemo<DataTableColumn<ComputeMatrixRow>[]>(() => {
    if (!matrix) return [];
    const optionColumns: DataTableColumn<ComputeMatrixRow>[] = matrix.options.map(
      (option) => ({
        id: `option:${option}`,
        header: option,
        kind: "money",
        value: (row) => row.values[option] ?? 0,
      }),
    );
    return [
      {
        id: "instance_type",
        header: "Instance type",
        kind: "text",
        value: (row) => row.instance_type,
        descFirst: false,
      },
      ...optionColumns,
      { id: "total", header: "Total", kind: "money", value: (row) => row.total },
    ];
  }, [matrix]);

  return (
    <Card title={title} subtitle={subtitle} error={error} dimmed={dimmed}>
      <DataTable
        columns={columns}
        rows={matrix?.rows ?? []}
        rowId={(row) => row.instance_type}
        currency={currency}
        initialSort={{ id: "total", desc: true }}
        totals
        onRowClick={(row) => onSelect(row.instance_type)}
        rowTitle={() => "Click to filter by this instance type"}
        placeholderNames={["(none)"]}
        emptyText="No EC2 instance spend for this selection."
        ariaLabel={`${title} table`}
        exportCard={title}
      />
    </Card>
  );
}
