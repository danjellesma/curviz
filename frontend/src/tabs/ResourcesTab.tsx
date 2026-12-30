/**
 * The Resources tab (plan chunk 5.6): the costliest individual resources, with a search
 * box, the change against the previous months and a sparkline per row.
 *
 * `resources/model.ts` decides every request. `current` is the only one that can be sent at
 * once; the previous range, the sparklines and the service/account/region columns are asked
 * for just the ids it returned, so they cost the same on a million-resource export. The
 * search box is server-side: `/api/values?source=resources` finds the matching ids (at most
 * 200, ranked by cost) and `current` is narrowed to them.
 *
 * Resource data is monthly, so the card says that the range snapped to whole months. Global
 * filters the resource table has no column for (charge type, tags, ...) are not applied and
 * the note names them. A click on a row opens its details, which offer to filter the whole page
 * to the row's service: a resource id is not a dimension of the daily table, so it cannot be a
 * global filter itself.
 */
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useCallback, useMemo, useState, type ReactElement } from "react";

import { useDataSource } from "../data/context";
import { cardState, queryError, useSpecQuery } from "../data/hooks";
import { useDebouncedValue } from "../filters/debounce";
import { formatRangeLabel } from "../filters/dateRange";
import { measureLabel } from "../lib/measure";
import { formatCount } from "../lib/format";
import {
  RESOURCE_ROWS,
  SEARCH_LIMIT,
  buildCurrentSpec,
  buildResourceRows,
  detailSpecs,
  isSnapped,
  matchedResources,
  previousMonths,
  resourceIds,
  type ResourceRow,
} from "../resources/model";
import { ResourcesCard } from "../resources/ResourcesCard";
import { useViewState } from "../state/context";
import { setDimensionFilter } from "../state/filters";
import type { TabProps } from "./registry";

export function ResourcesTab({ meta }: TabProps): ReactElement {
  const { state, dispatch, ready } = useViewState();
  const source = useDataSource();
  const [search, setSearch] = useState("");
  const text = useDebouncedValue(search).trim();

  const measure = state.measure;
  const found = useQuery({
    queryKey: ["values", "resource_id", text, SEARCH_LIMIT, measure, "resources"],
    queryFn: () => source.values("resource_id", text, SEARCH_LIMIT, measure, "resources"),
    enabled: ready && text !== "",
    placeholderData: keepPreviousData,
  });
  const searchIds = text === "" ? null : (found.data?.values.map((entry) => entry.value) ?? null);
  const searching = text !== "" && searchIds === null && !found.isError;
  const noMatch = searchIds !== null && searchIds.length === 0;

  const { current: currentSpec, range, selected, dropped, kept } = useMemo(
    () => buildCurrentSpec(state, meta, searchIds),
    [state, meta, searchIds],
  );
  const current = useSpecQuery(searching || noMatch ? null : currentSpec);

  const ids = useMemo(() => (noMatch ? [] : resourceIds(current.data)), [current.data, noMatch]);
  const details = useMemo(() => detailSpecs(measure, range, ids, kept), [measure, range, ids, kept]);
  const has = ids.length > 0;
  const previous = useSpecQuery(has ? details.previous : null);
  const spark = useSpecQuery(has ? details.spark : null);
  const service = useSpecQuery(has ? details.service : null);
  const account = useSpecQuery(has ? details.account : null);
  const region = useSpecQuery(has ? details.region : null);

  const rows = useMemo(
    () =>
      noMatch
        ? []
        : buildResourceRows({
            current: current.data,
            previous: previous.data,
            spark: spark.data,
            service: service.data,
            account: account.data,
            region: region.data,
          }),
    [noMatch, current.data, previous.data, spark.data, service.data, account.data, region.data],
  );

  const filterToService = useCallback(
    (row: ResourceRow) => {
      if (!row.service) return;
      dispatch({
        type: "replaceFilters",
        filters: setDimensionFilter(state.filters, "service", row.service),
      });
    },
    [dispatch, state.filters],
  );

  const label = range ? formatRangeLabel(range.from, range.to) : "All dates";
  const before = range ? previousMonths(range) : null;
  const matched = matchedResources(current.data);
  const notes: string[] = [];
  if (range && isSnapped(selected, range)) {
    notes.push(
      `Resource data is monthly, so the date range snapped to whole months: ${label} ` +
        `(you selected ${formatRangeLabel(selected.from, selected.to)}).`,
    );
  } else {
    notes.push(`Resource data is monthly: the date range always covers whole months.`);
  }
  if (!noMatch && matched > RESOURCE_ROWS) {
    notes.push(
      `Showing the top ${RESOURCE_ROWS} of ${formatCount(matched)} resources by cost. ` +
        "Search to find others.",
    );
  }
  if (found.data?.more) {
    notes.push(
      `The search matched more than ${SEARCH_LIMIT} resources; only the ${SEARCH_LIMIT} ` +
        "costliest are searched. Type more of the id to narrow it.",
    );
  }
  if (dropped.length > 0) {
    notes.push(
      `Filters on ${dropped.join(", ")} do not apply to resources and are ignored here.`,
    );
  }

  const error = queryError(current) ?? queryError(found);
  const dimmed =
    searching ||
    cardState(current, previous, spark, service, account, region).dimmed ||
    (text !== "" && found.isFetching);

  return (
    <>
      <div className="explorer-controls">
        <label className="pivot-search">
          <span>Search resources</span>
          <input
            type="search"
            aria-keyshortcuts="/"
            title="Press / to search"
            value={search}
            placeholder="Part of a resource id"
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
      </div>
      <ResourcesCard
        subtitle={`${measureLabel(measure)} · ${label}`}
        rows={rows}
        currency={meta.currency}
        accountNames={meta.account_names}
        notes={notes}
        emptyText={
          current.isPending && !noMatch
            ? "Loading…"
            : text
              ? `No resource id contains “${text}”.`
              : "No resource spend for this selection."
        }
        error={error}
        dimmed={dimmed}
        rangeLabel={label}
        previousLabel={before ? formatRangeLabel(before.from, before.to) : null}
        onFilterService={filterToService}
      />
    </>
  );
}
