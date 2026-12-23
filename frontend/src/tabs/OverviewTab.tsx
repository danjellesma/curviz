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
 * highlights the selected range instead of being cut down to it. The headline and the trend sit
 * on the navy header; the cards below overlap its lower edge.
 */
import type { ReactElement } from "react";

import { MoversCard } from "../overview/MoversCard";
import { OverviewLead } from "../overview/OverviewLead";
import { TopSpendCard } from "../overview/TopSpendCard";
import { TrendCard } from "../overview/TrendCard";
import type { TabProps } from "./registry";

export function OverviewTab({ meta }: TabProps): ReactElement {
  return (
    <>
      <div className="hero">
        <OverviewLead meta={meta} />
        <TrendCard meta={meta} interactive hero />
      </div>
      <div className="overview-grid hero-cards">
        <TopSpendCard meta={meta} dimension="service" showChange />
        <TopSpendCard meta={meta} dimension="account" showChange />
        <MoversCard meta={meta} interactive />
      </div>
    </>
  );
}
