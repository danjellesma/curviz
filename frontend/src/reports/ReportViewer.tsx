/**
 * The report viewer (plan chunk 7.2): a single-column printable page with the report
 * title, scope, UTC generation time, plain-text notes and each block rendered by the
 * same component its tab uses. Screen-only actions sit above it (print, download CSVs,
 * export the JSON definition, edit); the browser's own print stylesheet hides them.
 */
import { useEffect, useId, useMemo, useRef, useState, type ReactElement } from "react";

import { EmptyState } from "../components/EmptyState";
import { useExportRegistry } from "../components/exportRegistry";
import type { Meta } from "../data/source";
import { downloadBlob } from "../lib/download";
import { DOWNLOAD_GAP_MS, csvFiles } from "../lib/exportAll";
import { printPage } from "../lib/print";
import { ReportBlock } from "./blocks";
import { exportFilename, exportReport, type Report } from "./model";
import { formatGeneratedUtc, notesParagraphs, reportScopeSummary } from "./view";

export interface ReportViewerProps {
  meta: Meta;
  report: Report;
  onEdit: () => void;
}

const STATUS_RESET_MS = 3000;

export function ReportViewer({
  meta,
  report,
  onEdit,
}: ReportViewerProps): ReactElement {
  const registry = useExportRegistry();
  const headingId = useId();
  const [status, setStatus] = useState("");
  const timer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  const showStatus = (text: string): void => {
    setStatus(text);
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      setStatus("");
      timer.current = null;
    }, STATUS_RESET_MS);
  };

  const generatedLabel = useMemo(
    () => formatGeneratedUtc(new Date()),
    // A new report or an edit is a new generation.
    [report.id, report.updated],
  );
  const paragraphs = useMemo(() => notesParagraphs(report.notes), [report.notes]);
  const scope = reportScopeSummary(report, meta);

  const downloadCsvs = async (): Promise<void> => {
    const files = csvFiles(registry?.entries() ?? []);
    if (files.length === 0) {
      showStatus("No tables to download");
      return;
    }
    for (const [index, file] of files.entries()) {
      setStatus(`Downloading ${index + 1} of ${files.length}`);
      downloadBlob(new Blob([file.text], { type: "text/csv;charset=utf-8" }), file.filename);
      await new Promise((resolve) => window.setTimeout(resolve, DOWNLOAD_GAP_MS));
    }
    showStatus(`Downloaded ${files.length} ${files.length === 1 ? "file" : "files"}`);
  };

  const exportJson = (): void => {
    downloadBlob(
      new Blob([exportReport(report)], { type: "application/json" }),
      exportFilename(report),
    );
    showStatus("Downloaded JSON");
  };

  return (
    <div className="report-main">
      <div className="report-toolbar no-print" role="toolbar" aria-label="Report actions">
        <button
          type="button"
          className="button"
          onClick={() => {
            void printPage();
          }}
        >
          Print / Save as PDF
        </button>
        <button
          type="button"
          className="button"
          onClick={() => {
            void downloadCsvs();
          }}
        >
          Download CSVs
        </button>
        <button type="button" className="button" onClick={exportJson}>
          Export JSON
        </button>
        <button type="button" className="button" onClick={onEdit}>
          Edit
        </button>
        <span className="report-toolbar-status" role="status">
          {status}
        </span>
      </div>

      <article className="report-viewer" aria-labelledby={headingId}>
        <header className="report-header">
          <p className="report-kicker">Report</p>
          <h2 id={headingId}>{report.name.trim() || "Untitled report"}</h2>
          <p className="report-scope">{scope}</p>
          <p className="report-generated">
            Generated {generatedLabel || "—"}
          </p>
        </header>

        {paragraphs.length > 0 ? (
          <section className="report-notes" aria-label="Report notes">
            {paragraphs.map((paragraph, index) => (
              <p key={index}>{paragraph}</p>
            ))}
          </section>
        ) : null}

        <div className="report-blocks">
          {report.blocks.length === 0 ? (
            <section className="card">
              <EmptyState
                message="This report has no blocks."
                hint="Choose Edit to add blocks, or start from a template."
              />
            </section>
          ) : (
            report.blocks.map((block) => (
              <ReportBlock key={block.id} meta={meta} report={report} block={block} />
            ))
          )}
        </div>
      </article>
    </div>
  );
}
