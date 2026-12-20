/**
 * The per-charge-type table behind the waterfall (plan chunk 6.2). Pure: server rows in,
 * table rows out, so the sort and the discount column are testable without the DOM.
 */
import type { DiscountChargeType } from "../data/source";

export interface ChargeTypeRow {
  chargeType: string;
  /** Public on-demand cost; `null` for a charge type that has no on-demand equivalent. */
  onDemand: number | null;
  amortized: number;
  netAmortized: number;
  /** `onDemand - netAmortized`; `null` when there is no on-demand figure. */
  discount: number | null;
}

export function chargeTypeRows(rows: readonly DiscountChargeType[]): ChargeTypeRow[] {
  return rows.map((row) => {
    const onDemand = row.on_demand !== 0 ? row.on_demand : null;
    return {
      chargeType: row.charge_type,
      onDemand,
      amortized: row.amortized,
      netAmortized: row.net_amortized,
      discount: onDemand === null ? null : onDemand - row.net_amortized,
    };
  });
}
