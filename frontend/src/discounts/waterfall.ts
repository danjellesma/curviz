/**
 * The waterfall's rows (plan chunk 6.2). Pure: the server's steps in, drawable and tabulated
 * rows out. The steps themselves are computed server-side (`curviz.discounts.waterfall`),
 * where they are made to add up to net amortized cost; this module only walks them.
 *
 * A `total` step is a level (it starts at 0 and ends at its value). A `delta` step starts at
 * the running total before it and ends at the running total after it, so the bar spans the
 * change.
 */
import type { WaterfallStep } from "../data/source";

/** A change smaller than this (half a cent) is not drawn. */
export const HIDE_BELOW = 0.005;

export interface WaterfallRow extends WaterfallStep {
  /** The level the bar starts at. */
  from: number;
  /** The level the bar ends at; for a `delta`, the running total after the step. */
  to: number;
  /** `value / on-demand`, or `null` when the starting point is not positive. */
  share: number | null;
}

export function waterfallRows(steps: readonly WaterfallStep[]): WaterfallRow[] {
  const onDemand = steps.find((step) => step.id === "on_demand")?.value ?? 0;
  let running = 0;
  return steps.map((step) => {
    const from = step.kind === "total" ? 0 : running;
    const to = step.kind === "total" ? step.value : running + step.value;
    running = to;
    return { ...step, from, to, share: onDemand > 0 ? step.value / onDemand : null };
  });
}

/** The rows the chart draws: every total, and the deltas that are not zero. */
export function drawnRows(rows: readonly WaterfallRow[]): WaterfallRow[] {
  return rows.filter((row) => row.kind === "total" || Math.abs(row.value) >= HIDE_BELOW);
}

/**
 * Whether the steps reach the final total: the first level plus every delta against the
 * last level. The server guarantees it; the tab shows a note rather than a wrong chart if
 * it ever fails.
 */
export function stepsAddUp(steps: readonly WaterfallStep[], tolerance = 0.005): boolean {
  const first = steps[0];
  const last = steps[steps.length - 1];
  if (!first || !last || first.kind !== "total" || last.kind !== "total") return false;
  const reached = steps
    .slice(1, -1)
    .reduce((sum, step) => sum + step.value, first.value);
  return Math.abs(reached - last.value) <= tolerance;
}

/** What the discounts took off public on-demand cost: `(on-demand - net) / on-demand`. */
export function savedShare(steps: readonly WaterfallStep[]): number | null {
  const onDemand = steps.find((step) => step.id === "on_demand")?.value ?? 0;
  const net = steps.find((step) => step.id === "net_amortized")?.value ?? 0;
  return onDemand > 0 ? (onDemand - net) / onDemand : null;
}
