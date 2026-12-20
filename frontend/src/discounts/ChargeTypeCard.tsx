/**
 * Charge types behind the waterfall (plan chunk 6.2): public on-demand, amortized and net
 * amortized cost per charge type, so each waterfall step can be traced to its lines.
 */
import { useMemo, type ReactElement } from "react";

import { Card } from "../components/Card";
import { DataTable } from "../components/DataTable";
import type { DataTableColumn } from "../components/table";
import type { DiscountChargeType } from "../data/source";
import { chargeTypeRows, type ChargeTypeRow } from "./chargeTypes";

const TITLE = "By charge type";

export interface ChargeTypeCardProps {
  rows: readonly DiscountChargeType[] | undefined;
  currency: string;
  subtitle: string;
  error?: string | null;
  dimmed?: boolean;
}

export function ChargeTypeCard({
  rows,
  currency,
  subtitle,
  error,
  dimmed = false,
}: ChargeTypeCardProps): ReactElement {
  const tableRows = useMemo(() => chargeTypeRows(rows ?? []), [rows]);
  const columns = useMemo<DataTableColumn<ChargeTypeRow>[]>(
    () => [
      {
        id: "chargeType",
        header: "Charge type",
        kind: "text",
        value: (row) => row.chargeType,
        descFirst: false,
      },
      { id: "onDemand", header: "Public on-demand", kind: "money", value: (row) => row.onDemand },
      { id: "amortized", header: "Amortized", kind: "money", value: (row) => row.amortized },
      { id: "net", header: "Net amortized", kind: "money", value: (row) => row.netAmortized },
      { id: "discount", header: "Below on-demand", kind: "money", value: (row) => row.discount },
    ],
    [],
  );

  return (
    <Card title={TITLE} subtitle={subtitle} error={error} dimmed={dimmed}>
      <DataTable
        columns={columns}
        rows={tableRows}
        rowId={(row) => row.chargeType}
        currency={currency}
        initialSort={{ id: "net", desc: true }}
        totals
        emptyText={rows === undefined ? "Loading…" : "No spend for this selection."}
        ariaLabel={TITLE}
        exportCard="charge-types"
      />
    </Card>
  );
}
