/**
 * The page shell (plan chunk 2.3, §3.2): one header row (brand, tabs,
 * actions), the global filter row, then the
 * active tab's content. Only the active tab is rendered.
 *
 * The shell owns what several tabs share — the export's metadata and its loading/error
 * states, and the filter row — and nothing else. Which tab to show is
 * `availability.ts`'s decision: a tab the export cannot fill, or one that is not in the
 * registry yet, falls back to Overview instead of blanking the page.
 */
import { useIsFetching } from "@tanstack/react-query";
import { useEffect, useMemo } from "react";

import { ExportMenu } from "./components/ExportMenu";
import { ExportRegistryProvider } from "./components/exportRegistry";
import { Logo } from "./components/Logo";
import { ThemeControl } from "./components/ThemeControl";
import { useMeta } from "./data/hooks";
import { FilterBar } from "./filters/FilterBar";
import { formatCount } from "./lib/format";
import { printSummary } from "./lib/print";
import { handleShortcut } from "./lib/shortcuts";
import { useViewState } from "./state/context";
import { activeTabId, partitionTabs } from "./tabs/availability";
import { tabs } from "./tabs/registry";
import { TabBar } from "./tabs/TabBar";

function toMessage(cause: unknown): string {
  if (cause instanceof Error && cause.message) return cause.message;
  return String(cause);
}

export default function App() {
  const { state, dispatch } = useViewState();
  const metaQuery = useMeta();
  const meta = metaQuery.data ?? null;

  const error = metaQuery.error ? toMessage(metaQuery.error) : null;
  // Any `/api/query` in flight is the header's "Updating…"; the cards keep their previous
  // render until the new one arrives.
  const updating = useIsFetching({ queryKey: ["query"] }) > 0;

  // `state.tab` comes from the URL, so it may name a tab this build does not have yet or
  // one the export cannot fill; the resolved tab is what renders and what the bar marks.
  const { visible, hidden } = useMemo(() => partitionTabs(tabs, meta), [meta]);
  const available = useMemo(() => visible.map((tab) => tab.id), [visible]);
  const active = activeTabId(state.tab, available);
  const ActiveTab = visible.find((tab) => tab.id === active)?.component ?? null;

  useEffect(() => {
    document.addEventListener("keydown", handleShortcut);
    return () => document.removeEventListener("keydown", handleShortcut);
  }, []);

  return (
    <ExportRegistryProvider>
      <div className="page">
        <header className="page-header">
          <div className="brand">
            <Logo size={30} />
            <div className="brand-text">
              <h1>curviz</h1>
              <p className="subtitle">
                {meta
                  ? `${formatCount(meta.files)} ${meta.files === 1 ? "file" : "files"} · ${meta.currency}`
                  : "Local AWS CUR 2.0 viewer"}
              </p>
            </div>
          </div>
          <TabBar
            tabs={visible}
            active={active}
            onSelect={(tab) => dispatch({ type: "setTab", tab })}
          />
          <div className="header-actions">
            <div className="header-status" aria-live="polite">
              {updating ? <span className="status">Updating…</span> : null}
            </div>
            <ThemeControl />
            <ExportMenu />
          </div>
        </header>

        {/* Replaces the filter row on paper (print.css); hidden on screen. */}
        <p className="print-summary">{printSummary({ ...state, meta })}</p>

        {error ? (
          <div className="error" role="alert">
            <strong>Could not load the data.</strong>
            <span>{error}</span>
          </div>
        ) : null}

        {meta ? <FilterBar meta={meta} /> : null}

        {meta && meta.warnings.length > 0 ? (
          <div className="notices">
            <ul className="warnings" aria-label="Warnings">
              {meta.warnings.map((warning, index) => (
                <li key={index}>{warning}</li>
              ))}
            </ul>
          </div>
        ) : null}

        <section
          className="tab-panel"
          role="tabpanel"
          id={`tabpanel-${active}`}
          aria-labelledby={`tab-${active}`}
          tabIndex={-1}
        >
          {meta && ActiveTab ? (
            <ActiveTab
              meta={meta}
              hiddenTabs={hidden}
            />
          ) : error ? null : (
            <div className="loading">Loading…</div>
          )}
        </section>
      </div>
    </ExportRegistryProvider>
  );
}
