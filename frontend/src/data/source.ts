export type Dimension =
  | "service"
  | "account"
  | "region"
  | "charge_type"
  | "instance_type"
  | "purchase_option";

/** One offerable dimension, with its display label and distinct value count. */
export interface MetaDimension {
  key: string;
  label: string;
  /** Count of distinct values, never the values themselves (`/api/values` lists those). */
  count: number;
}

export interface Meta {
  currency: string;
  files: number;
  /** The `s3://` URL the files were read from; null or absent when they are local. */
  source?: string | null;
  warnings: string[];
  tag_keys: string[];
  measures: string[];
  // Plan chunk 1.1 fields. A live `/api/meta` always sends them; they stay optional so
  // fixtures can build a Meta without them.
  cached?: boolean;
  /**
   * Where the summary came from (plan chunk 3.5): a saved cache (`hit`), the Parquet
   * files with a cache written for next time (`built`), or the files with no cache
   * (`miss`). Absent from older responses.
   */
  cache_status?: "hit" | "built" | "miss";
  /** First and last day in the export (`null` when it holds no rows). */
  date_min?: string | null;
  date_max?: string | null;
  /** account id -> display name, for accounts the export names. */
  account_names?: Record<string, string>;
  /** Every dimension this export can group by, in display order. */
  dimensions?: MetaDimension[];
  /** Column groups present in the export, e.g. `service`, `tags`, `resources`. */
  has?: string[];
  /**
   * Commitment kinds with rows in the export (plan chunk 6.1); empty when it has no
   * Savings Plan or reservation columns, in which case `has` lacks `commitments`.
   */
  commitment_kinds?: CommitmentKind[];
}

/** A dimension name from `Meta.dimensions`, or `tag:<key>`. */
export type GroupKey = string;

export type FilterOp = "in" | "not_in";
export type Granularity = "none" | "day" | "week" | "month";
export type RankOver = "dataset" | "selection";
export type QuerySource = "daily" | "resources";

/**
 * One filter: values of `key` to keep (`in`) or drop (`not_in`). A row passes when each
 * filtered key has one of its `in` values, if any, and none of its `not_in` values.
 */
export interface QueryFilter {
  key: GroupKey;
  op: FilterOp;
  /** 1..500 values. */
  values: string[];
}

/**
 * The query the server accepts at `/api/query?spec=`; mirrors `curviz.query.QuerySpec`.
 * Field names stay snake_case because that is the JSON `parse_spec` validates, so a
 * normalized spec serializes straight into the `spec` parameter. Every field is optional
 * and its default is the server's: omitted means default.
 */
export interface QuerySpec {
  measure?: string | null;
  /** Inclusive UTC day, `YYYY-MM-DD`. */
  start?: string | null;
  /** Inclusive UTC day, `YYYY-MM-DD`. */
  end?: string | null;
  filters?: QueryFilter[];
  include_credits?: boolean;
  include_marketplace?: boolean;
  /** 0..2 keys; `top_n` folds the rest of the first into "Other". */
  group_by?: GroupKey[];
  granularity?: Granularity;
  /** 1..50; requires a group by. */
  top_n?: number | null;
  rank_over?: RankOver;
  /** Narrows the ranking whatever `rank_over` is, for a tab with a fixed scope. */
  rank_filters?: QueryFilter[];
  source?: QuerySource;
}

/**
 * One cell of `QueryResult.rows`: ISO date for `period`, a group value for a group
 * column, a number for `cost`, `usage_amount` and `line_items`.
 */
export type CellValue = string | number;

/** The body of `/api/query`, built by `Dataset.query` (plan chunk 1.2). */
export interface QueryResult {
  measure: string;
  currency: string;
  start: string | null;
  end: string | null;
  granularity: Granularity;
  /** `["period", ...group_by, "cost", "usage_amount", "line_items"]`, minus the absent ones. */
  columns: string[];
  rows: CellValue[][];
  /**
   * Every group value of `group_by[0]` in dataset rank order, folded ones included. For
   * `resource_id` only the `top_n` named ones, since an export can hold a million resources.
   */
  ranking: string[];
  total: { cost: number; line_items: number };
  /** Group values folded into "Other". */
  folded: number;
}

export interface ValueRow {
  value: string;
  cost: number;
}

/** Inclusive ISO dates the costs of `/api/values` cover; an empty end is left open. */
export interface ValuesRange {
  from: string;
  to: string;
}

/** The body of `/api/values` (plan chunk 1.3). */
export interface ValuesResult {
  key: GroupKey;
  /** At most `limit` values, ranked by cost. */
  values: ValueRow[];
  /** True when a matching value was left out. */
  more: boolean;
}

export type CommitmentKind = "savings_plan" | "reservation";

/**
 * Money and ratios for one commitment kind, period or ARN (`curviz.commitments`).
 * Ratios are `null` when their denominator is 0 or the export lacks the columns.
 */
export interface CommitmentFigures {
  /** What the covered usage would have cost on demand (`pricing_public_on_demand_cost`). */
  covered_on_demand_cost: number;
  /** Cost of the commitment absorbed by usage (the "used" part). */
  effective_cost: number;
  net_effective_cost: number;
  /** Commitment cost that no usage absorbed. */
  unused_cost: number;
  /** `effective_cost + unused_cost`. */
  commitment: number;
  /** `effective_cost / commitment`, 0..1. */
  utilization: number | null;
  /** `covered_on_demand_cost - effective_cost`. */
  savings: number | null;
  /** `savings - unused_cost`, against everything the commitment cost. */
  net_savings: number | null;
}

/** `eligible_on_demand_cost` is on-demand usage the commitment could have covered but did not. */
export interface CommitmentCoverage {
  eligible_on_demand_cost: number | null;
  /** `covered / (covered + eligible)`, 0..1. */
  coverage: number | null;
}

/** The body of `/api/commitments`, built by `Dataset.commitments` (plan chunk 6.1). */
export interface CommitmentsResult {
  currency: string;
  start: string | null;
  end: string | null;
  /** The period of `series`; `none` in the request means `day`. */
  granularity: "day" | "week" | "month";
  kinds: CommitmentKind[];
  /** Filter keys the commitment table cannot honour (only service, account, region apply). */
  filters_ignored: string[];
  coverage_available: boolean;
  savings_available: boolean;
  total: { kind: "all" } & CommitmentFigures & CommitmentCoverage;
  by_kind: ({ kind: CommitmentKind } & CommitmentFigures & CommitmentCoverage)[];
  /** Periods with data only (no zero rows), ordered by period then kind. */
  series: ({ period: string; kind: CommitmentKind } & CommitmentFigures)[];
  coverage_by_service: {
    service: string;
    covered_on_demand_cost: number;
    eligible_on_demand_cost: number | null;
    coverage: number | null;
  }[];
  /** Largest commitment first, at most 500. */
  commitments: ({
    arn: string;
    kind: CommitmentKind;
    /** `1yr`, `3yr`, or "" when unknown. */
    term: string;
    offering: string;
  } & CommitmentFigures)[];
  commitments_more: boolean;
}

/** One step of the discounts waterfall; `total` steps are levels, `delta` steps are changes. */
export interface WaterfallStep {
  id: string;
  label: string;
  kind: "total" | "delta";
  value: number;
}

/** One charge type's figures behind the waterfall (`curviz.discounts.charge_type_sql`). */
export interface DiscountChargeType {
  charge_type: string;
  /** Public on-demand cost of usage-like charge types; 0 for every other type. */
  on_demand: number;
  amortized: number;
  net_amortized: number;
}

/** The body of `/api/discounts`, built by `Dataset.discounts` (plan chunk 6.2). */
export interface DiscountsResult {
  currency: string;
  start: string | null;
  end: string | null;
  /** From the "on_demand" total, through the deltas, to the "net_amortized" total. */
  steps: WaterfallStep[];
  net_amortized: number;
  by_charge_type: DiscountChargeType[];
}

export interface DataSource {
  meta(): Promise<Meta>;
  query(spec: QuerySpec): Promise<QueryResult>;
  /** Only the date range, `granularity` and service/account/region filters of `spec` apply. */
  commitments(spec: QuerySpec): Promise<CommitmentsResult>;
  /** The date range, filters and toggles of `spec` apply; its measure does not. */
  discounts(spec: QuerySpec): Promise<DiscountsResult>;
  /**
   * `source: "resources"` searches resource ids and the other columns of `resource_monthly`.
   * With `range`, each cost is the one inside those dates; every value is still listed.
   */
  values(
    key: GroupKey,
    q?: string,
    limit?: number,
    measure?: string,
    source?: QuerySource,
    range?: ValuesRange,
  ): Promise<ValuesResult>;
}

/** Turn an API error response into a message the page can show the reader. */
export function errorMessage(status: number, body: string): string {
  if (status === 403) {
    return "This link has expired. Open the link that curviz printed in your terminal.";
  }
  const text = body.trim();
  return text || `${status}: open the link that curviz printed`;
}

export class HttpDataSource implements DataSource {
  constructor(private readonly token: string) {}

  meta(): Promise<Meta> {
    return this.get<Meta>("/api/meta");
  }

  /** Aggregate `spec` (normalize it first, so equal views share a cache entry). */
  query(spec: QuerySpec): Promise<QueryResult> {
    return this.get<QueryResult>(
      "/api/query",
      new URLSearchParams({ spec: JSON.stringify(spec) }),
    );
  }

  /** Savings Plan and reservation utilization, coverage and savings (plan chunk 6.1). */
  commitments(spec: QuerySpec): Promise<CommitmentsResult> {
    return this.get<CommitmentsResult>(
      "/api/commitments",
      new URLSearchParams({ spec: JSON.stringify(spec) }),
    );
  }

  /** The waterfall from public on-demand cost to net amortized cost (plan chunk 6.2). */
  discounts(spec: QuerySpec): Promise<DiscountsResult> {
    return this.get<DiscountsResult>(
      "/api/discounts",
      new URLSearchParams({ spec: JSON.stringify(spec) }),
    );
  }

  /** Distinct values of one dimension or tag key, ranked by cost. */
  values(
    key: GroupKey,
    q?: string,
    limit?: number,
    measure?: string,
    source?: QuerySource,
    range?: ValuesRange,
  ): Promise<ValuesResult> {
    const params = new URLSearchParams({ key });
    if (source && source !== "daily") params.set("source", source);
    if (q) params.set("q", q);
    if (limit !== undefined) params.set("limit", String(limit));
    if (measure) params.set("measure", measure);
    if (range?.from) params.set("start", range.from);
    if (range?.to) params.set("end", range.to);
    return this.get<ValuesResult>("/api/values", params);
  }

  private async get<T>(path: string, params?: URLSearchParams): Promise<T> {
    const query = params?.toString() ?? "";
    const response = await fetch(query ? `${path}?${query}` : path, {
      headers: { "X-Curviz-Token": this.token },
    });
    if (!response.ok) {
      // The API answers with a plain-text reason (bad token, unknown measure, ...).
      throw new Error(errorMessage(response.status, await response.text()));
    }
    return (await response.json()) as T;
  }
}
