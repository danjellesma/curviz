/**
 * Pure helpers behind the Commitments tab (plan chunk 6.3, §4.5): the request, and the
 * `/api/commitments` result reshaped for the charts and the table.
 *
 * The endpoint (chunk 6.1) honours the date range, the granularity and the service,
 * account and region filters, and names every other filter it left out in `filters_ignored`.
 * The spec built here drops the measure and the credit and marketplace toggles for the same
 * reason: they change nothing the endpoint computes, so they must not change the cache key.
 */
import { normalizeSpec } from "../data/pivot";
import type {
  CommitmentKind,
  CommitmentsResult,
  Meta,
  QuerySpec,
} from "../data/source";
import { inclusiveDays } from "../lib/dates";
import { buildSpec } from "../state/spec";
import { resolveRange, type ViewState } from "../state/url";

export const KIND_LABELS: Record<CommitmentKind, string> = {
  savings_plan: "Savings Plans",
  reservation: "Reservations",
};

/** Bars in "Coverage by service" (§4.3 caps a horizontal bar chart at 12). */
export const COVERAGE_BAR_ROWS = 12;

/** Longest range, in days, that gets a daily line, and the longest that gets a weekly one. */
export const DAILY_MAX_DAYS = 62;
export const WEEKLY_MAX_DAYS = 190;

export function kindLabel(kind: CommitmentKind): string {
  return KIND_LABELS[kind];
}

/** Day up to 62 days, week up to about six months, month beyond: a line needs several points. */
export function commitmentGranularity(from: string, to: string): "day" | "week" | "month" {
  const days = inclusiveDays(from, to);
  if (days <= DAILY_MAX_DAYS) return "day";
  return days <= WEEKLY_MAX_DAYS ? "week" : "month";
}

/** The `/api/commitments` spec for the view: the range and filters only, plus the granularity. */
export function buildCommitmentsSpec(state: ViewState, meta: Meta): QuerySpec {
  const { from, to } = resolveRange(state.range, meta.date_max, meta.date_min);
  const full = buildSpec(state, meta, { granularity: commitmentGranularity(from, to) });
  const rest: QuerySpec = { ...full };
  delete rest.measure;
  delete rest.include_credits;
  delete rest.include_marketplace;
  return normalizeSpec(rest);
}

/** "Not applied: tag, usage type." for the keys the endpoint ignored, or `null` for none. */
export function ignoredFiltersNote(ignored: readonly string[]): string | null {
  if (ignored.length === 0) return null;
  const names = ignored.map((key) =>
    key.startsWith("tag:") ? `tag ${key.slice(4)}` : key.replace(/_/g, " "),
  );
  return (
    `Commitments are counted for the whole export, so these filters do not apply here: ` +
    `${names.join(", ")}. Service, account and region filters do.`
  );
}

export interface UtilizationLine {
  kind: CommitmentKind;
  /** One value per period; `null` where the kind had no commitment to use. */
  values: (number | null)[];
}

/** One utilization line per kind over the union of periods that have data, in time order. */
export function utilizationLines(result: CommitmentsResult): {
  periods: string[];
  lines: UtilizationLine[];
} {
  const periods = [...new Set(result.series.map((row) => row.period))].sort();
  const index = new Map(periods.map((period, slot) => [period, slot]));
  const lines = result.kinds.map((kind): UtilizationLine => {
    const values: (number | null)[] = periods.map(() => null);
    for (const row of result.series) {
      if (row.kind !== kind) continue;
      values[index.get(row.period) ?? 0] = row.utilization;
    }
    return { kind, values };
  });
  return { periods, lines };
}

export interface CoverageRow {
  service: string;
  covered: number;
  eligible: number | null;
  /** 0..1, or `null` when nothing was coverable. */
  coverage: number | null;
}

export function coverageRows(result: CommitmentsResult): CoverageRow[] {
  return result.coverage_by_service.map((row) => ({
    service: row.service,
    covered: row.covered_on_demand_cost,
    eligible: row.eligible_on_demand_cost,
    coverage: row.coverage,
  }));
}

/** The bars: the services with the most on-demand spend in play, best covered first. */
export function coverageBars(rows: readonly CoverageRow[], limit = COVERAGE_BAR_ROWS): CoverageRow[] {
  return rows
    .filter((row) => row.coverage !== null)
    .sort(
      (a, b) =>
        b.covered + (b.eligible ?? 0) - (a.covered + (a.eligible ?? 0)) ||
        a.service.localeCompare(b.service),
    )
    .slice(0, limit)
    .sort((a, b) => (b.coverage ?? 0) - (a.coverage ?? 0) || a.service.localeCompare(b.service));
}
