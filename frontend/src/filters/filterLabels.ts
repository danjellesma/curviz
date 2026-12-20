/**
 * Labels for the multi-select filter control (plan chunk 2.5).
 *
 * The picker and the chips both describe the same clauses, so the text lives here as
 * pure functions instead of inside either component: the dimension list the "+ Filter"
 * menu shows, the "name (id)" form accounts take, and the short chip label with its
 * untruncated `title` twin.
 *
 * Two display decisions are worth stating:
 *
 * - A chip shows at most two values: `service: EC2, S3`, then `EC2 +N` where N counts
 *   the values it hides. The full list stays one hover away in `filterChipHoverTitle`,
 *   with short service names on the chip and the long name plus raw code on hover; the
 *   chip itself must not push the row wider.
 * - `mergeSelected` keeps an already-ticked value visible after the search stops
 *   returning it: without that, narrowing the search and then unticking would remove a
 *   filter the user can no longer see.
 */
import type { GroupKey, Meta, ValueRow } from "../data/source";
import {
  accountLabel,
  dimensionValueLabel,
  dimensionValueTitle,
} from "../overview/labels";
import type { FilterClause } from "../state/url";

export { accountLabel };

/** One row of the "+ Filter" dimension picker. */
export interface FilterDimensionOption {
  key: GroupKey;
  label: string;
  count?: number;
}

/**
 * The dimensions a filter can be added on, in picker order: `Meta.dimensions` as the
 * server ordered them, then one row per tag key as `tag: <key>`.
 *
 * A tag key is not one of the export's plain columns, so it is appended rather than
 * merged. Keys are deduplicated, first occurrence wins: a server that listed a tag key
 * in both places would still give one row. The fallback for a `Meta` without
 * `dimensions` offers no dimension rows, only the tag keys.
 */
export function filterDimensionOptions(meta: Meta): FilterDimensionOption[] {
  const options: FilterDimensionOption[] = [];
  const seen = new Set<GroupKey>();
  const push = (option: FilterDimensionOption): void => {
    if (seen.has(option.key)) return;
    seen.add(option.key);
    options.push(option);
  };

  if (meta.dimensions?.length) {
    for (const dimension of meta.dimensions) {
      push({ key: dimension.key, label: dimension.label, count: dimension.count });
    }
  }

  for (const key of meta.tag_keys) {
    if (key === "") continue;
    push({ key: `tag:${key}`, label: `tag: ${key}` });
  }

  return options;
}

/** The values of `clause` as one text run, `≠ ` for a `not_in` clause. */
function valuesText(
  clause: FilterClause,
  accountNames: Record<string, string> | null | undefined,
  truncate: boolean,
  title: boolean,
): string {
  const label = title ? dimensionValueTitle : dimensionValueLabel;
  const labels = clause.values.map((value) => label(clause.key, value, accountNames));
  const text =
    truncate && labels.length > 2
      ? `${labels[0]} +${labels.length - 1}`
      : labels.join(", ");
  return clause.op === "not_in" ? `≠ ${text}` : text;
}

/**
 * The chip text: `<key>: <values>`, the key verbatim (`service`, `tag:team`), values
 * joined with `", "` and shortened to the first plus `+N` beyond two. `not_in` reads
 * `service: ≠ EC2`. A clause without values cannot come from the reducer, but returns
 * the key alone rather than a dangling `": "`.
 */
export function filterChipLabel(
  clause: FilterClause,
  accountNames?: Record<string, string> | null,
): string {
  if (clause.values.length === 0) return clause.key;
  return `${clause.key}: ${valuesText(clause, accountNames, true, false)}`;
}

/**
 * The chip's `title`: the same line with every value spelled out in short form, so the
 * values a short label hides are one hover away (and print/export summaries read it).
 */
export function filterChipTitle(
  clause: FilterClause,
  accountNames?: Record<string, string> | null,
): string {
  if (clause.values.length === 0) return clause.key;
  return `${clause.key}: ${valuesText(clause, accountNames, false, false)}`;
}

/**
 * The chip's hover `title`: every value spelled out with its long hover form, so a
 * service reads `Amazon Elastic Compute Cloud (AmazonEC2)`.
 */
export function filterChipHoverTitle(
  clause: FilterClause,
  accountNames?: Record<string, string> | null,
): string {
  if (clause.values.length === 0) return clause.key;
  return `${clause.key}: ${valuesText(clause, accountNames, false, true)}`;
}

/**
 * `rows` with every `selected` value the list no longer contains prepended at cost 0,
 * in selection order, so a ticked value stays visible while the search hides it and can
 * be unticked. Present values keep their ranked position, duplicates in `selected` are
 * ignored, and `rows` is never mutated. When nothing is missing the input array comes
 * back as it is, so callers can skip a re-render.
 */
export function mergeSelected(rows: ValueRow[], selected: string[]): ValueRow[] {
  const present = new Set(rows.map((row) => row.value));
  const missing: ValueRow[] = [];
  for (const value of selected) {
    if (present.has(value)) continue;
    present.add(value);
    missing.push({ value, cost: 0 });
  }
  return missing.length ? [...missing, ...rows] : rows;
}
