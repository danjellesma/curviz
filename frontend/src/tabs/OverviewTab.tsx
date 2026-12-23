/**
 * The Overview tab (plan chunk 3.2): headline numbers for the selected range, the monthly
 * trend, top services and accounts, and the biggest movers.
 *
 * The tab only lays the cards out. Each card asks for its own numbers with the specs of
 * `overview/specs.ts`; cards that need the same answer share one React Query entry.
 *
 * The global filter row above the tab owns the range, measure, filters and the
 * credits/marketplace toggles, so every request inherits them through `buildSpec`; the
 * trend is the one deliberate exception: it always shows the last 12 months of data and
 * shades the selected range instead of being cut down to it.
 */
import type { ReactElement } from "react";

import { KpiRow } from "../overview/KpiRow";
import { MoversCard } from "../overview/MoversCard";
import { TopSpendCard } from "../overview/TopSpendCard";
import { TrendCard } from "../overview/TrendCard";
import type { TabProps } from "./registry";

export function OverviewTab({ meta }: TabProps): ReactElement {
  return (
    <>
      <KpiRow meta={meta} />
      <div className="overview-grid">
        <div className="overview-wide">
          <TrendCard meta={meta} interactive />
        </div>
        <TopSpendCard meta={meta} dimension="service" />
        <TopSpendCard meta={meta} dimension="account" />
        <MoversCard meta={meta} interactive />
      </div>
    </>
  );
}
