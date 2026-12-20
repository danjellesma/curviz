/**
 * The Reports tab (plan chunk 7.2): saved report definitions in `localStorage`, a
 * view/edit toggle, template creation, JSON import/export, and the printable single-column
 * viewer whose blocks are the same components the source tabs use.
 *
 * Reports are definitions only (model 7.1), never data: changing filters in the global
 * row above does not move a saved report; the editor's "Use current filters" is how a
 * report's scope changes.
 */
import { useMemo, useState, type ChangeEvent, type ReactElement } from "react";

import { EmptyState } from "../components/EmptyState";
import type { TabProps } from "../tabs/registry";
import { useViewState } from "../state/context";
import { ReportEditor } from "./ReportEditor";
import { ReportViewer } from "./ReportViewer";
import {
  LIMITS,
  TEMPLATES,
  createFromTemplate,
  deleteReport,
  importReport,
  loadReports,
  saveReports,
  touch,
  upsertReport,
  viewFromState,
  type Report,
} from "./model";
import "./reports.css";

function browserStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

type Mode = "view" | "edit";

export function ReportsTab({ meta }: TabProps): ReactElement {
  const { state: outerState } = useViewState();
  const [storage] = useState<Storage | null>(() => browserStorage());
  const [initial] = useState(() => loadReports(storage));
  const [reports, setReports] = useState<Report[]>(initial.reports);
  const { warning } = initial;
  const [saveError, setSaveError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(
    () => initial.reports[0]?.id ?? null,
  );
  const [mode, setMode] = useState<Mode>("view");

  const selected = reports.find((report) => report.id === selectedId) ?? null;
  const currentView = useMemo(() => viewFromState(outerState), [outerState]);

  const persist = (next: Report[]): void => {
    setReports(next);
    setSaveError(saveReports(storage, next));
  };

  const changeSelected = (changes: Parameters<typeof touch>[1]): void => {
    if (!selected) return;
    const nextReport = touch(selected, changes);
    persist(upsertReport(reports, nextReport));
  };

  const createTemplate = (templateId: string): void => {
    if (reports.length >= LIMITS.maxReports) {
      setNotice(`You can keep at most ${LIMITS.maxReports} reports.`);
      return;
    }
    const report = createFromTemplate(templateId, currentView);
    if (!report) return;
    persist(upsertReport(reports, report));
    setSelectedId(report.id);
    setMode("view");
    setNotice(null);
  };

  const removeSelected = (): void => {
    if (!selected) return;
    const next = deleteReport(reports, selected.id);
    persist(next);
    setSelectedId(next[0]?.id ?? null);
    setMode("view");
    setNotice(null);
  };

  const selectReport = (id: string): void => {
    setSelectedId(id);
    setMode("view");
    setNotice(null);
  };

  const importFile = (event: ChangeEvent<HTMLInputElement>): void => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    if (reports.length >= LIMITS.maxReports) {
      setNotice(`You can keep at most ${LIMITS.maxReports} reports.`);
      return;
    }
    void file
      .text()
      .then((text) => {
        const result = importReport(text);
        if (!result.ok) {
          setNotice(result.error);
          return;
        }
        const { report, notes } = result.value;
        persist(upsertReport(reports, report));
        setSelectedId(report.id);
        setMode("view");
        const dropped =
          notes.droppedBlocks > 0
            ? ` Dropped ${notes.droppedBlocks} unreadable block(s).`
            : "";
        setNotice(`Imported “${report.name}”.${dropped}`);
      })
      .catch(() => {
        setNotice("Could not read that file.");
      });
  };

  return (
    <div className="reports-tab">
      {warning || saveError || notice ? (
        <div className="report-messages no-print">
          {warning ? (
            <div className="error" role="alert">
              {warning}
            </div>
          ) : null}
          {saveError ? (
            <div className="error" role="alert">
              {saveError}
            </div>
          ) : null}
          {notice ? (
            <p className="note" role="status">
              {notice}
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="reports-layout">
        <aside className="reports-sidebar no-print" aria-label="Saved reports">
          <section className="report-sidebar-section">
            <h2>Saved reports</h2>
            {reports.length === 0 ? (
              <p className="hint">No saved reports yet.</p>
            ) : (
              <ul className="report-list">
                {reports.map((report) => (
                  <li key={report.id}>
                    <button
                      type="button"
                      className="report-list-button"
                      aria-current={report.id === selectedId ? "true" : undefined}
                      onClick={() => selectReport(report.id)}
                    >
                      <span className="report-list-name">
                        {report.name.trim() || "Untitled report"}
                      </span>
                      <span className="report-list-meta">
                        {report.blocks.length} {report.blocks.length === 1 ? "block" : "blocks"}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {selected ? (
              <button
                type="button"
                className="button report-danger report-delete"
                aria-label={`Delete report ${selected.name.trim() || "Untitled report"}`}
                onClick={removeSelected}
              >
                Delete report
              </button>
            ) : null}
          </section>

          <section className="report-sidebar-section">
            <h2>New from template</h2>
            <div className="report-templates">
              {TEMPLATES.map((template) => (
                <button
                  key={template.id}
                  type="button"
                  className="button report-template"
                  onClick={() => createTemplate(template.id)}
                >
                  <span className="report-template-name">{template.name}</span>
                  <span className="report-template-desc">{template.description}</span>
                </button>
              ))}
            </div>
            <label className="report-import">
              <span className="button">Import JSON</span>
              <input
                className="report-import-input"
                type="file"
                accept="application/json,.json"
                aria-label="Import report JSON"
                onChange={importFile}
              />
            </label>
          </section>
        </aside>

        {selected ? (
          mode === "edit" ? (
            <ReportEditor
              meta={meta}
              report={selected}
              currentView={currentView}
              onChange={changeSelected}
              onDone={() => setMode("view")}
            />
          ) : (
            <ReportViewer
              meta={meta}
              report={selected}
              onEdit={() => setMode("edit")}
            />
          )
        ) : (
          <main className="report-main">
            <section className="card">
              <EmptyState
                message="No report selected."
                hint="Start from a template on the left or import a saved report JSON."
              />
            </section>
          </main>
        )}
      </div>
    </div>
  );
}
