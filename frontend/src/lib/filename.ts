/**
 * Download file names (plan chunk 4.1, §4.6): `curviz-<tab>-<card>-<from>_<to>.<ext>`.
 *
 * Every part is slugged (lower case, ASCII letters and digits, `-` between words), so a
 * card title with a space or a slash still yields a name every filesystem accepts. The
 * range is the inclusive day span the card shows; with no range at all the segment is
 * `all` rather than an empty gap.
 */

/** A lower-case, ASCII, hyphen-separated slug; "" when nothing usable is left. */
export function slug(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export interface ExportFilenameParts {
  /** The tab, e.g. `overview`. */
  tab: string;
  /** The card, e.g. `monthly-trend`. */
  card: string;
  /** Inclusive first day, `YYYY-MM-DD`; empty when the export has no date. */
  from?: string | null;
  /** Inclusive last day, `YYYY-MM-DD`. */
  to?: string | null;
  /** Defaults to `csv`. */
  ext?: string;
}

/** `<from>_<to>`, the one end there is, or `all`. */
function rangeSegment(from: string, to: string): string {
  if (from !== "" && to !== "") return `${from}_${to}`;
  const one = from !== "" ? from : to;
  return one === "" ? "all" : one;
}

/** The download name of one export, §4.6. */
export function exportFilename({
  tab,
  card,
  from = "",
  to = "",
  ext = "csv",
}: ExportFilenameParts): string {
  const range = rangeSegment(slug(from ?? ""), slug(to ?? ""));
  const stem = ["curviz", slug(tab), slug(card), range].filter((part) => part !== "").join("-");
  const suffix = ext.trim().replace(/^\.+/, "").toLowerCase() || "csv";
  return `${stem}.${suffix}`;
}
