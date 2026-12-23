/**
 * The tab registry (plan chunk 2.3, §3.1).
 *
 * One entry per tab the shell can show. Only the tabs that exist are listed: a chunk
 * appends its tab here when it lands, and `availability.ts` decides from `Meta` whether
 * each one can be shown, so a URL never renders a tab the data cannot fill.
 *
 * The component receives `TabProps`. A tab that does not need every field declares only
 * what it reads: a component taking fewer props is assignable to `ComponentType<TabProps>`.
 */
import type { ComponentType } from "react";

import type { Dimension, Meta } from "../data/source";
import type { TabId } from "../state/url";
import { BreakdownTab } from "./BreakdownTab";
import { CommitmentsTab } from "./CommitmentsTab";
import { ComputeTab } from "./ComputeTab";
import { DataTab } from "./DataTab";
import { DiscountsTab } from "./DiscountsTab";
import { ExplorerTab } from "./ExplorerTab";
import { OverviewTab } from "./OverviewTab";
import { ReportsTab } from "../reports/ReportsTab";
import { ResourcesTab } from "./ResourcesTab";
import { TagsTab } from "./TagsTab";
import { TrendsTab } from "./TrendsTab";

/**
 * What a tab needs before it means anything. Everything here is a column group of the
 * export (§3.1: "a tab is hidden when its required columns are missing"):
 *
 * - the dimensions, probed through `Meta.has`;
 * - `tags` and `usage_type`, column groups of `daily`;
 * - `resources`, the monthly resource table;
 * - `public_on_demand_cost`, the summed pricing column the Discounts waterfall starts from;
 * - `commitments`, savings plans and reservations, which need the commitment table (`Meta.has`).
 */
export type TabRequirement =
  | Dimension
  | "tags"
  | "resources"
  | "usage_type"
  | "commitments"
  | "public_on_demand_cost";

export interface TabProps {
  meta: Meta;
  /** Tabs the export cannot fill, with the requirements it lacks (listed on the Data tab). */
  hiddenTabs: HiddenTab[];
}

export interface TabDefinition {
  id: TabId;
  /** The tab bar label (§3.1). */
  label: string;
  requires: TabRequirement[];
  component: ComponentType<TabProps>;
}

/** A registered tab that `availability.ts` cannot show, and why. */
export interface HiddenTab {
  tab: TabDefinition;
  missing: TabRequirement[];
}

/** What a tab is for; the bar draws a thin rule between groups. */
export type TabGroup = "explore" | "commitments" | "output";

const TAB_GROUPS: Record<TabId, TabGroup> = {
  overview: "explore",
  explorer: "explore",
  breakdown: "explore",
  trends: "explore",
  tags: "explore",
  resources: "explore",
  compute: "explore",
  discounts: "commitments",
  commitments: "commitments",
  reports: "output",
  data: "output",
};

/**
 * For each visible tab, whether a separator goes before it: it opens a group and is not the
 * first tab. Working from the visible tabs means an empty group draws nothing.
 */
export function groupStarts(ids: readonly TabId[]): boolean[] {
  return ids.map((id, index) => index > 0 && TAB_GROUPS[id] !== TAB_GROUPS[ids[index - 1]]);
}

/** In tab-bar order (§3.1). Tabs are appended here as their chunks land. */
export const tabs: TabDefinition[] = [
  {
    id: "overview",
    label: "Overview",
    requires: [],
    component: OverviewTab,
  },
  {
    // Group by "None (total)" is always offered, so nothing about the export is required
    // beyond what every tab needs (§3.1, chunk 3.3).
    id: "explorer",
    label: "Explorer",
    requires: [],
    component: ExplorerTab,
  },
  {
    // The defaults (service, then usage type) fall back to the first available dimensions,
    // so nothing beyond the always-present dimensions is required (chunk 5.1).
    id: "breakdown",
    label: "Breakdown",
    requires: [],
    component: BreakdownTab,
  },
  {
    // Movers and the calendar need nothing beyond the daily table every tab has (§3.1).
    id: "trends",
    label: "Trends",
    requires: [],
    component: TrendsTab,
  },
  {
    id: "tags",
    label: "Tags",
    requires: ["tags"],
    component: TagsTab,
  },
  {
    id: "resources",
    label: "Resources",
    requires: ["resources"],
    component: ResourcesTab,
  },
  {
    // EC2 instance spend needs both the instance type and the derived purchase option.
    id: "compute",
    label: "Compute",
    requires: ["instance_type", "purchase_option"],
    component: ComputeTab,
  },
  {
    // The waterfall starts at public on-demand cost and splits by charge type (§6.2).
    id: "discounts",
    label: "Discounts",
    requires: ["public_on_demand_cost", "charge_type"],
    component: DiscountsTab,
  },
  {
    // After Tags: the plan's bar puts Commitments before Reports and Data (§3.1). The tab is
    // hidden unless the export has Savings Plan or reservation columns and rows (chunk 6.1).
    id: "commitments",
    label: "Commitments",
    requires: ["commitments"],
    component: CommitmentsTab,
  },
  {
    // Saved report definitions (plan chunk 7.2): needs nothing beyond the daily table, and
    // blocks whose source tab is hidden for this export show their own empty states.
    id: "reports",
    label: "Reports",
    requires: [],
    component: ReportsTab,
  },
  {
    id: "data",
    label: "Data",
    requires: [],
    component: DataTab,
  },
];
