/**
 * Which tables the page currently offers for CSV (plan chunk 4.3).
 *
 * A `TableActions` registers its table while it is mounted, so "Download all tables as CSV"
 * in the header menu covers exactly the cards on screen, and a card whose table is hidden or
 * gone is not exported. The registry is a ref, not state: nothing renders from it, the menu
 * reads it once when clicked.
 */
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type ReactElement,
  type ReactNode,
} from "react";

import type { TableExport } from "../lib/exportAll";

export interface ExportRegistry {
  /** Add or replace one table; returns the function that removes it. */
  register: (id: string, entry: TableExport) => () => void;
  /** The tables registered now, oldest first. */
  entries: () => TableExport[];
}

const RegistryContext = createContext<ExportRegistry | null>(null);

export function ExportRegistryProvider({ children }: { children: ReactNode }): ReactElement {
  const tables = useRef(new Map<string, TableExport>());
  const registry = useMemo<ExportRegistry>(
    () => ({
      register(id, entry) {
        tables.current.set(id, entry);
        return () => {
          if (tables.current.get(id) === entry) tables.current.delete(id);
        };
      },
      entries: () => [...tables.current.values()],
    }),
    [],
  );
  return <RegistryContext.Provider value={registry}>{children}</RegistryContext.Provider>;
}

/** The registry, or `null` outside a provider (a table rendered on its own). */
export function useExportRegistry(): ExportRegistry | null {
  return useContext(RegistryContext);
}

/** Keep `entry` registered under `id` for as long as the caller is mounted. */
export function useRegisterTable(id: string, entry: TableExport): void {
  const registry = useExportRegistry();
  const { table, target } = entry;
  useEffect(() => {
    if (!registry) return undefined;
    return registry.register(id, { table, target });
  }, [registry, id, table, target]);
}
