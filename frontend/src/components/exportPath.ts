/**
 * The tab and date span an export belongs to (plan chunk 4.1, §4.6).
 *
 * Every download name starts with the tab and ends with the range the card shows, so two
 * files from the same card never collide. The tab and range come from the view state, so
 * a DataTable does not need either passed down; `card` is the only part the caller knows.
 */
import { useMemo } from "react";

import { useMeta } from "../data/hooks";
import { useViewState } from "../state/context";
import { resolveRange } from "../state/url";

export interface ExportPath {
  /** The active tab, e.g. `overview`. */
  tab: string;
  /** The card, e.g. `monthly-trend`. */
  card: string;
  /** Inclusive first day of the selected range (`""` when the export has no date). */
  from: string;
  /** Inclusive last day of the selected range. */
  to: string;
}

/** The tab, card and resolved range for one export. */
export function useExportPath(card: string): ExportPath {
  const { state } = useViewState();
  const meta = useMeta().data;
  const { from, to } = resolveRange(state.range, meta?.date_max, meta?.date_min);

  // Memoised on the primitives: a new object every render would re-register the card's
  // actions on every render (the header slot compares nodes by identity).
  return useMemo(
    () => ({ tab: state.tab, card, from, to }),
    [state.tab, card, from, to],
  );
}
