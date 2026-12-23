/**
 * Owns the view state and keeps the query string in step (plan chunk 2.2, §3.3).
 *
 * The provider is deliberately thin: `url.ts` decides what a query string means,
 * `reducer.ts` what an action changes and `history.ts` whether Back should undo it. Here are only the three impure edges a
 * browser app cannot avoid — decoding `location` on mount, writing it back after a
 * change, and listening for `popstate`. The hash is copied through untouched on every
 * write, because it carries the access token.
 *
 * The first render has no `Meta` yet, so it decodes against a placeholder (`EMPTY_META`)
 * that only ever yields defaults. Rendering is not gated on `ready`: the page already
 * shows its own "Loading…" and gating here would change that.
 */
import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import type { ReactElement, ReactNode } from "react";

import { useMeta } from "../data/hooks";
import type { Meta } from "../data/source";
import { ViewStateContext } from "./context";
import type { ViewStateContextValue } from "./context";
import { changeKind, decideHistory } from "./history";
import type { LastEntry } from "./history";
import { viewStateReducer } from "./reducer";
import { decodeState, encodeState } from "./url";
import type { ViewState } from "./url";

/** A placeholder with empty measures and no dates, so the first render has a state. */
const EMPTY_META: Meta = {
  currency: "",
  files: 0,
  warnings: [],
  tag_keys: [],
  measures: [],
  date_min: null,
  date_max: null,
};

function readLocation(meta: Meta): ViewState {
  return decodeState(window.location.search, meta);
}

export function ViewStateProvider({ children }: { children: ReactNode }): ReactElement {
  const metaQuery = useMeta();
  const meta = metaQuery.data ?? null;

  const [state, dispatch] = useReducer(viewStateReducer, null, () =>
    readLocation(EMPTY_META),
  );
  const [ready, setReady] = useState(false);

  // Re-decode with the export's real defaults (preferred measure, `all` for a short
  // export) exactly once, when `Meta` first arrives. Later `Meta` objects are ignored:
  // a refetch must not wipe the user's edits.
  const hydratedRef = useRef(false);
  /** The last state decoded from the URL: writing that one back must never add an entry. */
  const fromUrlRef = useRef<ViewState | null>(null);
  /** The state the URL shows, and the entry later changes may fold into. */
  const writtenRef = useRef(state);
  const lastRef = useRef<LastEntry | null>(null);

  useEffect(() => {
    if (!meta || hydratedRef.current) return;
    hydratedRef.current = true;

    const decoded = readLocation(meta);
    fromUrlRef.current = decoded;
    dispatch({ type: "hydrate", state: decoded });
    setReady(true);
  }, [meta]);

  // After hydration, every state change is mirrored into the query string; `history.ts`
  // decides between a new entry, the current one and no write at all.
  useEffect(() => {
    if (!ready) return;

    const encoded = encodeState(state);
    const next = encoded ? `?${encoded}` : "";
    const { write, last } = decideHistory({
      current: window.location.search,
      next,
      fromUrl: state === fromUrlRef.current,
      kind: changeKind(writtenRef.current, state),
      last: lastRef.current,
      now: Date.now(),
    });
    writtenRef.current = state;
    lastRef.current = last;
    if (write === "none") return;

    // The path must be written too: a URL of only `#hash` is resolved against the current
    // one and inherits its query string, so an entry for Overview would still say
    // `?tab=explorer` — the wrong view on reload.
    const url = `${window.location.pathname}${next}${window.location.hash}`;
    if (write === "push") history.pushState(null, "", url);
    else history.replaceState(null, "", url);
  }, [ready, state]);

  // Back and Forward re-decode the URL the browser restored. Registered only once `Meta`
  // exists, because decoding defaults needs it.
  useEffect(() => {
    if (!meta) return;

    const onPopState = (): void => {
      const decoded = readLocation(meta);
      fromUrlRef.current = decoded;
      dispatch({ type: "hydrate", state: decoded });
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [meta]);

  const value = useMemo<ViewStateContextValue>(
    () => ({ state, dispatch, ready }),
    [state, dispatch, ready],
  );

  return <ViewStateContext.Provider value={value}>{children}</ViewStateContext.Provider>;
}
