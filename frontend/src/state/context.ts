/**
 * The view-state context and its hook (plan chunk 2.2).
 *
 * The context lives in its own module without JSX so the hook can be imported anywhere
 * (including from modules that a Node test loads) and the provider stays free to change.
 * The value is `null` until a provider wraps the tree; the hook turns that into a clear
 * error instead of a `Cannot read properties of null`.
 */
import { createContext, useContext } from "react";
import type { Dispatch } from "react";

import type { ViewState } from "./url";
import type { ViewAction } from "./reducer";

export interface ViewStateContextValue {
  state: ViewState;
  dispatch: Dispatch<ViewAction>;
  /**
   * True once the URL was decoded with the export's own defaults, i.e. after `/api/meta`
   * loaded.
   */
  ready: boolean;
}

export const ViewStateContext = createContext<ViewStateContextValue | null>(null);

export function useViewState(): ViewStateContextValue {
  const value = useContext(ViewStateContext);
  if (!value) throw new Error("useViewState must be used inside a ViewStateProvider");
  return value;
}
