import type { ReactElement } from "react";

import { chartAriaLabel } from "../charts/aria";
import { Chart } from "../charts/Chart";
import { sparklineOption } from "../charts/sparkline";
import {
  formatDelta,
  formatDeltaSpoken,
  formatMoneyCompact,
  formatMoneyExact,
  formatPercent,
} from "../lib/format";
import { deltaClass } from "./delta";

export interface StatTileDelta {
  value: number;
  percent: number | null;
}

export interface StatTileProps {
  label: string;
  /** `null` reads "—": a ratio whose denominator was zero. */
  value: number | null;
  /** How `value` is written: money (default) or a fraction shown as a percent. */
  kind?: "money" | "percent";
  currency?: string;
  locale?: string;
  delta?: StatTileDelta;
  /** Oldest first; renders a sparkline when it has ≥ 2 points. */
  sparkline?: readonly number[];
}

/**
 * A KPI tile: compact value with the exact value one hover away (§4.1), an optional signed
 * delta coloured by direction (§4.2), and an optional tiny trend line (§4.3).
 */
export function StatTile({
  label,
  value,
  kind = "money",
  currency = "USD",
  locale = "en-US",
  delta,
  sparkline,
}: StatTileProps): ReactElement {
  return (
    <div className="stat-tile">
      <div className="stat-label">{label}</div>
      {value === null ? (
        <div className="stat-value">—</div>
      ) : kind === "percent" ? (
        <div className="stat-value">{formatPercent(value, locale)}</div>
      ) : (
        <div className="stat-value" title={formatMoneyExact(value, currency, locale)}>
          {formatMoneyCompact(value, currency, locale)}
        </div>
      )}
      {delta ? (
        <div className={deltaClass(delta.value)}>
          <span aria-hidden="true">
            {formatDelta(delta.value, delta.percent, { currency, locale })}
          </span>
          <span className="sr-only">
            {formatDeltaSpoken(delta.value, delta.percent, locale)}
          </span>
        </div>
      ) : null}
      {sparkline && sparkline.length >= 2 ? (
        <div className="stat-spark">
          <Chart
            option={sparklineOption(sparkline)}
            ariaLabel={chartAriaLabel({
              kind: "line",
              subject: `${label} trend`,
              range: `${sparkline.length} points`,
            })}
          />
        </div>
      ) : null}
    </div>
  );
}
