/**
 * The Tags tab (plan chunk 5.5): how well spend is tagged and where the untagged part sits.
 *
 * Four cards for one selected tag key: coverage (a tagged/untagged bar plus every key in a
 * table), cost by tag value, and untagged spend by service. `tags/specs.ts` decides every
 * request, `tags/coverage.ts` does the maths, `charts/coverage.ts` builds the coverage bar,
 * and the two rankings are the Overview's `RankingCard`.
 *
 * The selected key lives in component state, not in the URL: the codec has no parameter for
 * it (`g` belongs to the Explorer), so it resets to the first key when the tab is left. A
 * click on a bar adds an include filter, like the Overview rankings.
 */
import { useMemo, useState, type ReactElement } from "react";

import { cardState, useSpecQuery } from "../data/hooks";
import { toBreakdown } from "../data/pivot";
import { formatRangeLabel } from "../filters/dateRange";
import { measureLabel } from "../lib/measure";
import { RankingCard } from "../overview/RankingCard";
import { useViewState } from "../state/context";
import { setDimensionFilter } from "../state/filters";
import { resolveRange } from "../state/url";
import { CoverageCard } from "../tags/CoverageCard";
import { tagGroupKey, taggedEntries, untaggedCost } from "../tags/coverage";
import { TAG_BAR_ROWS, buildTagQueries } from "../tags/specs";
import { EmptyState } from "../components/EmptyState";
import type { TabProps } from "./registry";

export function TagsTab({ meta }: TabProps): ReactElement {
  const { state, dispatch } = useViewState();
  const [chosen, setChosen] = useState<string | null>(null);

  const tagKeys = meta.tag_keys;
  const key = chosen !== null && tagKeys.includes(chosen) ? chosen : (tagKeys[0] ?? null);

  const queries = useMemo(
    () => (key === null ? null : buildTagQueries(state, meta, key)),
    [state, meta, key],
  );
  const byValueQuery = useSpecQuery(queries?.byValue ?? null);
  const untaggedQuery = useSpecQuery(queries?.untaggedByService ?? null);

  const byValue = useMemo(
    () => toBreakdown(byValueQuery.data),
    [byValueQuery.data],
  );
  const values = useMemo(() => taggedEntries(byValue), [byValue]);
  const untaggedServices = useMemo(
    () => toBreakdown(untaggedQuery.data),
    [untaggedQuery.data],
  );

  const select = (dimension: string, value: string): void =>
    dispatch({
      type: "replaceFilters",
      filters: setDimensionFilter(state.filters, dimension, value),
    });

  if (key === null || queries === null) {
    return (
      <section className="card">
        <EmptyState message="This export has no tags." />
      </section>
    );
  }

  const measure = measureLabel(state.measure);
  const range = resolveRange(state.range, meta.date_max, meta.date_min);
  const rangeSubtitle = `${measure} · ${formatRangeLabel(range.from, range.to)}`;

  return (
    <>
      <div className="explorer-controls">
        <label className="explorer-control">
          <span>Tag key</span>
          <select aria-label="Tag key" value={key} onChange={(event) => setChosen(event.target.value)}>
            {tagKeys.map((tagKey) => (
              <option key={tagKey} value={tagKey}>
                {tagKey}
              </option>
            ))}
          </select>
        </label>
      </div>

      <CoverageCard meta={meta} tagKey={key} onSelectKey={setChosen} />

      <div className="overview-grid">
        <RankingCard
          title="Cost by tag value"
          subtitle={`${rangeSubtitle} · ${key}`}
          nameHeader="Tag value"
          entries={values}
          dimension={tagGroupKey(key)}
          ranking={byValueQuery.data?.ranking ?? []}
          currency={meta.currency}
          measure={measure}
          emptyText={
            byValueQuery.isPending
              ? "Loading…"
              : untaggedCost(byValue) > 0
                ? `Nothing is tagged ${key} in this selection.`
                : "No spend for this selection."
          }
          {...cardState(byValueQuery)}
          onSelect={(value) => select(tagGroupKey(key), value)}
          limit={TAG_BAR_ROWS}
          fullTable
        />

        <RankingCard
          title="Untagged spend by service"
          subtitle={`${rangeSubtitle} · no ${key}`}
          nameHeader="Service"
          entries={untaggedServices}
          dimension="service"
          ranking={untaggedQuery.data?.ranking ?? []}
          currency={meta.currency}
          measure={measure}
          emptyText={untaggedQuery.isPending ? "Loading…" : `Every line item carries ${key}.`}
          {...cardState(untaggedQuery)}
          onSelect={(value) => select("service", value)}
          limit={TAG_BAR_ROWS}
          fullTable
        />
      </div>
    </>
  );
}
