/**
 * The Discounts tab (plan chunk 6.2): the waterfall from public on-demand cost to net
 * amortized cost, and the charge types behind it. One request (`/api/discounts`); the steps
 * are computed server-side so they add up to net amortized cost, and the card shows its own
 * note when a figure leaves the waterfall unexplained.
 */
import { useMemo, type ReactElement } from "react";

import { formatPercent } from "../lib/format";
import { cardState } from "../data/hooks";
import { formatRangeLabel } from "../filters/dateRange";
import { buildDiscountsSpec, useDiscountsQuery } from "../discounts/queries";
import { ChargeTypeCard } from "../discounts/ChargeTypeCard";
import { WaterfallCard } from "../discounts/WaterfallCard";
import { savedShare, stepsAddUp } from "../discounts/waterfall";
import { useViewState } from "../state/context";
import { resolveRange } from "../state/url";
import type { TabProps } from "./registry";

export function DiscountsTab({ meta }: TabProps): ReactElement {
  const { state } = useViewState();
  const spec = useMemo(() => buildDiscountsSpec(state, meta), [state, meta]);
  const query = useDiscountsQuery(spec);
  const data = query.data;

  const range = resolveRange(state.range, meta.date_max, meta.date_min);
  const subtitle = `Net amortized cost · ${formatRangeLabel(range.from, range.to)}`;
  const { error, dimmed } = cardState(query);
  const saved = data ? savedShare(data.steps) : null;

  return (
    <>
      <WaterfallCard
        steps={data?.steps}
        currency={meta.currency}
        subtitle={subtitle}
        emptyText="No spend for this selection."
        error={error}
        dimmed={dimmed}
      />
      {data && !stepsAddUp(data.steps) ? (
        <p className="hint">These steps do not add up to net amortized cost; use the table.</p>
      ) : null}
      {saved !== null ? (
        <p className="hint">
          Net amortized cost is {formatPercent(Math.abs(saved))}{" "}
          {saved >= 0 ? "below" : "above"} public on-demand cost. Public on-demand cost counts
          usage and commitment-covered usage only; fees, credits, refunds and tax are steps on
          top of it. A usage line with no public price counts at its own cost.
        </p>
      ) : null}
      <ChargeTypeCard
        rows={data?.by_charge_type}
        currency={meta.currency}
        subtitle={subtitle}
        error={error}
        dimmed={dimmed}
      />
    </>
  );
}
