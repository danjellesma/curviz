/**
 * Print / save as PDF (plan chunk 4.3, §4.6).
 *
 * A printed page is light, one column wide and starts from the same view the screen shows.
 * `beginPrint` puts the page into that state (light palette, the `is-printing` layout class,
 * every chart resized to the printable width); `endPrint` puts it back. Both run on
 * `beforeprint`/`afterprint` as well, so the browser's own Ctrl+P is covered, and both are
 * idempotent, so `printPage` and those events can overlap. The wording and sizes are pure
 * functions, tested apart from the DOM.
 */
import type { Meta } from "../data/source";
import { filterChipTitle } from "../filters/filterLabels";
import { rangeLabel } from "../filters/dateRange";
import type { ViewState } from "../state/url";
import { getResolvedTheme, setThemeOverride, type ResolvedTheme } from "../theme";
import { measureLabel } from "./measure";

/** Dispatched on `window` when the page layout changed and charts must re-measure. */
export const PRINT_RESIZE_EVENT = "curviz:print-resize";

/** The class on `<html>` while the page is laid out for paper. */
export const PRINTING_CLASS = "is-printing";

/** The pieces of the view the one-line summary describes. */
export type PrintSummaryInput = Pick<
  ViewState,
  "range" | "measure" | "filters" | "includeCredits" | "includeMarketplace"
> & {
  meta: Pick<Meta, "date_min" | "date_max" | "account_names"> | null;
};

/**
 * The line printed under the header in place of the filter controls: measure, date range,
 * every filter clause in full, then which of credits and marketplace spend are left out.
 * `Net amortized cost · Jul 1 – Sep 30, 2026 · service: EC2, S3 · Credits excluded`.
 */
export function printSummary(input: PrintSummaryInput): string {
  const { meta } = input;
  const parts = [
    measureLabel(input.measure),
    rangeLabel(input.range, meta?.date_min, meta?.date_max),
  ];
  for (const clause of input.filters) {
    parts.push(filterChipTitle(clause, meta?.account_names));
  }
  if (!input.includeCredits) parts.push("Credits excluded");
  if (!input.includeMarketplace) parts.push("Marketplace spend excluded");
  return parts.join(" · ");
}

let saved: ResolvedTheme | null = null;
let printing = false;
const printListeners = new Set<() => void>();

/** Whether the page is laid out for paper right now. */
export function isPrinting(): boolean {
  return printing;
}

/** Runs `listener` when printing begins or ends; returns the unsubscribe function. */
export function subscribePrinting(listener: () => void): () => void {
  printListeners.add(listener);
  return () => {
    printListeners.delete(listener);
  };
}

function notifyPrinting(): void {
  for (const listener of Array.from(printListeners)) listener();
}

function resizeCharts(): void {
  window.dispatchEvent(new Event(PRINT_RESIZE_EVENT));
}

/** Light palette, paper layout, charts re-measured. Safe to call twice. */
export function beginPrint(): void {
  if (printing) return;
  printing = true;
  saved = getResolvedTheme();
  document.documentElement.classList.add(PRINTING_CLASS);
  if (saved !== "light") setThemeOverride("light");
  notifyPrinting();
  resizeCharts();
}

/** Undo `beginPrint`: the user's theme and the screen layout come back. */
export function endPrint(): void {
  if (!printing) return;
  printing = false;
  document.documentElement.classList.remove(PRINTING_CLASS);
  if (saved !== "light") setThemeOverride(null);
  saved = null;
  notifyPrinting();
  resizeCharts();
}

/** Let React repaint the charts in the light palette before the print dialog freezes the page. */
const SETTLE_MS = 150;

/** Open the print dialog (Save as PDF is one of its destinations) for the current tab. */
export async function printPage(): Promise<void> {
  beginPrint();
  await new Promise((resolve) => window.setTimeout(resolve, SETTLE_MS));
  // `print()` blocks until the dialog closes in current browsers; `afterprint` covers the rest.
  window.print();
  endPrint();
}

let installed = false;

/** Listen for the browser's own print triggers (Ctrl+P, the menu). Safe to call twice. */
export function installPrintListeners(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;
  window.addEventListener("beforeprint", beginPrint);
  window.addEventListener("afterprint", endPrint);
  // An emulated print medium and some PDF paths never fire the events above.
  if (typeof window.matchMedia === "function") {
    window.matchMedia("print").addEventListener("change", (event) => {
      if (event.matches) beginPrint();
      else endPrint();
    });
  }
}
