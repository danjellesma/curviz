/** Measure names the API can return, and the labels the page shows for them. */
export const MEASURE_LABELS: Record<string, string> = {
  unblended: "Unblended cost",
  net: "Net cost",
  amortized: "Amortized cost",
  net_amortized: "Net amortized cost",
};

// Net amortized is the page's preferred measure. When a file set has no net
// columns, App falls back to the first measure the API reports for it.
export const DEFAULT_MEASURE = "net_amortized";

/** The label for a measure, falling back to the raw name for unknown ones. */
export function measureLabel(measure: string): string {
  return MEASURE_LABELS[measure] ?? measure;
}
