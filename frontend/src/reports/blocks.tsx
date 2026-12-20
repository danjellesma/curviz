/**
 * Report block renderers (plan chunk 7.2): each block is the card (or tab) its source tab
 * shows, inside a nested `ViewStateContext` scoped to the report's saved view and the block's
 * settings. The cards read everything from that context, so a block can never disagree with
 * the tab it came from; leaving out their click handlers is all that makes them printable.
 */
import { useMemo, type Dispatch, type ReactElement } from "react";

import { BreakdownCard } from "../breakdown/BreakdownCard";
import { buildBreakdownPlan } from "../breakdown/plan";
import { Card } from "../components/Card";
import { EmptyState } from "../components/EmptyState";
import type { Meta } from "../data/source";
import { ExplorerChartCard } from "../explorer/ExplorerChartCard";
import { PivotTableCard } from "../explorer/PivotTableCard";
import { KpiRow } from "../overview/KpiRow";
import { TopSpendCard } from "../overview/TopSpendCard";
import { TrendCard } from "../overview/TrendCard";
import { ViewStateContext, useViewState, type ViewStateContextValue } from "../state/context";
import type { ViewAction } from "../state/reducer";
import { CommitmentsTab } from "../tabs/CommitmentsTab";
import { CoverageCard } from "../tags/CoverageCard";
import { TrendMoversCard } from "../trends/MoversCard";
import type { Block, Report } from "./model";
import { blockTitle, reportBlockState, tagCoverageKey } from "./view";

const noopDispatch: Dispatch<ViewAction> = () => {};

export interface ReportBlockProps {
  meta: Meta;
  report: Report;
  block: Block;
}

/** One block of a report viewer under its own nested view state. */
export function ReportBlock({ meta, report, block }: ReportBlockProps): ReactElement {
  const state = useMemo(() => reportBlockState(report, block), [report, block]);
  const value = useMemo<ViewStateContextValue>(
    () => ({ state, dispatch: noopDispatch, ready: true }),
    [state],
  );
  return (
    <ViewStateContext.Provider value={value}>
      <section className="report-block" data-kind={block.kind} aria-label={blockTitle(block)}>
        <BlockContent meta={meta} block={block} />
      </section>
    </ViewStateContext.Provider>
  );
}

function BlockContent({ meta, block }: { meta: Meta; block: Block }): ReactElement {
  const { state } = useViewState();
  const title = blockTitle(block);
  switch (block.kind) {
    case "kpis":
      return (
        <>
          <h2 className="report-block-heading">{title}</h2>
          <KpiRow meta={meta} />
        </>
      );
    case "monthly_trend":
      return <TrendCard meta={meta} title={title} />;
    case "explorer_chart":
      return <ExplorerChartCard meta={meta} title={title} interactive={false} />;
    case "pivot_table":
      return <PivotTableCard meta={meta} title={title} />;
    case "top_services":
      return <TopSpendCard meta={meta} dimension="service" title={title} interactive={false} />;
    case "top_accounts":
      return <TopSpendCard meta={meta} dimension="account" title={title} interactive={false} />;
    case "movers":
      return <TrendMoversCard meta={meta} title={title} {...block.settings} />;
    case "treemap":
      return buildBreakdownPlan(state, meta).dims.length < 2 ? (
        <Card title={title}>
          <EmptyState
            message="The breakdown needs two dimensions to compose."
            hint="This export offers fewer than two dimensions to group by."
          />
        </Card>
      ) : (
        <BreakdownCard meta={meta} title={title} />
      );
    case "tags_coverage": {
      const key = tagCoverageKey(meta, block.settings);
      return key === null ? (
        <Card title={title}>
          <EmptyState message="This export has no tags." />
        </Card>
      ) : (
        <CoverageCard meta={meta} title={title} tagKey={key} />
      );
    }
    case "commitments":
      return (
        <>
          {block.title?.trim() ? <h2 className="report-block-heading">{title}</h2> : null}
          <CommitmentsTab meta={meta} hiddenTabs={[]} />
        </>
      );
  }
}
