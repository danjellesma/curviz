/**
 * The commitment table (plan chunk 6.3): one row per Savings Plan or reservation ARN,
 * largest commitment first. ARNs are middle-truncated with the full text in the title.
 */
import { useMemo, type ReactElement } from "react";

import { Card } from "../components/Card";
import { DataTable } from "../components/DataTable";
import type { DataTableColumn } from "../components/table";
import type { CommitmentsResult } from "../data/source";
import { kindLabel } from "./model";

const TITLE = "Commitments";
type Row = CommitmentsResult["commitments"][number];

/** Rows shown before "Show all N". */
const ROW_LIMIT = 25;

/** Characters of an ARN shown before the middle is cut. */
export const ARN_CHARS = 36;

export interface CommitmentsTableCardProps {
  rows: readonly Row[];
  more: boolean;
  currency: string;
  subtitle: string;
  emptyText: string;
  error?: string | null;
  dimmed?: boolean;
}

export function CommitmentsTableCard({
  rows,
  more,
  currency,
  subtitle,
  emptyText,
  error,
  dimmed = false,
}: CommitmentsTableCardProps): ReactElement {
  const columns = useMemo<DataTableColumn<Row>[]>(
    () => [
      { id: "arn", header: "ARN", kind: "text", value: (row) => row.arn, descFirst: false, middle: ARN_CHARS },
      { id: "kind", header: "Kind", kind: "text", value: (row) => kindLabel(row.kind), descFirst: false },
      { id: "term", header: "Term", kind: "text", value: (row) => row.term, descFirst: false },
      { id: "commitment", header: "Commitment cost", kind: "money", value: (row) => row.commitment },
      { id: "utilization", header: "Utilization", kind: "percent", value: (row) => row.utilization },
      { id: "unused", header: "Unused cost", kind: "money", value: (row) => row.unused_cost },
    ],
    [],
  );

  return (
    <Card title={TITLE} subtitle={subtitle} error={error} dimmed={dimmed}>
      <DataTable
        columns={columns}
        rows={rows}
        rowId={(row) => `${row.kind}:${row.arn}`}
        currency={currency}
        initialSort={{ id: "commitment", desc: true }}
        emptyText={emptyText}
        ariaLabel={TITLE}
        exportCard="commitments"
        rowLimit={ROW_LIMIT}
      />
      {more ? <p className="hint">Showing the 500 largest commitments.</p> : null}
    </Card>
  );
}
