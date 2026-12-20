import { createContext, useContext, type ReactNode } from "react";

import type { DataSource } from "./source";

const DataSourceContext = createContext<DataSource | null>(null);

export function DataSourceProvider({
  value,
  children,
}: {
  value: DataSource;
  children: ReactNode;
}) {
  return <DataSourceContext.Provider value={value}>{children}</DataSourceContext.Provider>;
}

export function useDataSource(): DataSource {
  const source = useContext(DataSourceContext);
  if (!source) throw new Error("useDataSource must be used inside a DataSourceProvider");
  return source;
}
