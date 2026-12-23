import { QueryClient, QueryClientProvider, keepPreviousData } from "@tanstack/react-query";
import React from "react";
import { createRoot } from "react-dom/client";

import App from "./App";
import { DataSourceProvider } from "./data/context";
import { HttpDataSource } from "./data/source";
import { ViewStateProvider } from "./state/ViewStateProvider";
import { installPrintListeners } from "./lib/print";
import { loadPageFont } from "./lib/font";
import { initTheme } from "./theme";
import "./theme.css";
import "./print.css";

// Set <html data-theme> before React renders so the first paint matches.
initTheme();
installPrintListeners();

// One client for the whole page (§4.5): the export never changes during a run, so a
// result never goes stale, and an error is deterministic — retrying only hides it.
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: Infinity,
      retry: false,
      placeholderData: keepPreviousData,
    },
  },
});

const source = new HttpDataSource(location.hash.slice(1));

// Charts measure and draw text once, so the font has to be there before the first one.
await loadPageFont();

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <DataSourceProvider value={source}>
        <ViewStateProvider>
          <App />
        </ViewStateProvider>
      </DataSourceProvider>
    </QueryClientProvider>
  </React.StrictMode>,
);
