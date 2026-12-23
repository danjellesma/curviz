import { useMemo } from "react";

import type { CardExportContribution } from "./cardMenu";
import { setDensity, useDensity } from "./tableDensity";

/** The "Compact rows" item a visible table adds to its "⋯" menu. */
export function useDensityContribution(): CardExportContribution {
  const compact = useDensity() === "compact";
  return useMemo(
    () => ({
      density: {
        compact,
        onChange: (next: boolean) => setDensity(next ? "compact" : "comfortable"),
      },
    }),
    [compact],
  );
}
