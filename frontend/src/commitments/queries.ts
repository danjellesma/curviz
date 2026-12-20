/**
 * React Query access for the Commitments tab (plan chunk 6.3, §4.5).
 *
 * One request feeds the whole tab. The key carries the normalized spec from
 * `buildCommitmentsSpec`, so a change of measure or of a toggle, which the endpoint does not
 * read, reuses the cached answer.
 */
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { UseQueryResult } from "@tanstack/react-query";

import { useDataSource } from "../data/context";
import type { CommitmentsResult, Meta } from "../data/source";
import { useViewState } from "../state/context";
import { buildCommitmentsSpec } from "./model";

export function useCommitmentsQuery(meta: Meta): UseQueryResult<CommitmentsResult> {
  const source = useDataSource();
  const { state, ready } = useViewState();
  const spec = buildCommitmentsSpec(state, meta);

  return useQuery({
    queryKey: ["commitments", spec],
    queryFn: () => source.commitments(spec),
    enabled: ready,
    placeholderData: keepPreviousData,
  });
}
