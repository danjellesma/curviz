/**
 * The report editor (plan chunk 7.2): name and plain-text notes, "Use current filters"
 * for the saved scope, and the ordered block list with per-block settings matching the
 * source tabs' controls. Every change is applied by `ReportsTab` with `touch` +
 * `upsertReport` and persisted to `localStorage`.
 */
import { useId, useState, type ReactElement } from "react";

import { EmptyState } from "../components/EmptyState";
import type { Meta } from "../data/source";
import { printSummary } from "../lib/print";
import { BlockEditor } from "./BlockEditor";
import {
  BLOCK_KINDS,
  BLOCK_LABELS,
  LIMITS,
  createBlock,
  moveBlock,
  removeBlock,
  type Block,
  type BlockKind,
  type Report,
  type ReportView,
} from "./model";
import { reportScopeSummary } from "./view";

export interface ReportEditorProps {
  meta: Meta;
  report: Report;
  /** The outer page's global view, copied by "Use current filters". */
  currentView: ReportView;
  /** Apply `changes` to the report (the parent adds `updated` and saves). */
  onChange: (changes: Partial<Omit<Report, "id" | "created">>) => void;
  onDone: () => void;
}

export function ReportEditor({
  meta,
  report,
  currentView,
  onChange,
  onDone,
}: ReportEditorProps): ReactElement {
  const [addKind, setAddKind] = useState<BlockKind>("kpis");
  const nameId = useId();
  const notesId = useId();
  const atMax = report.blocks.length >= LIMITS.maxBlocks;
  const currentSummary = printSummary({ ...currentView, meta });
  const savedSummary = reportScopeSummary(report, meta);

  const replaceBlock = (next: Block): void => {
    onChange({
      blocks: report.blocks.map((block) => (block.id === next.id ? next : block)),
    });
  };

  const addBlock = (): void => {
    if (atMax) return;
    onChange({ blocks: [...report.blocks, createBlock(addKind) as Block] });
  };

  return (
    <div className="report-main">
      <div className="report-editor-head">
        <h2>Edit report</h2>
        <button type="button" className="button" onClick={onDone}>
          Done
        </button>
      </div>

      <div className="report-editor">
        <section className="report-editor-fields" aria-label="Report details">
          <label className="report-field" htmlFor={nameId}>
            <span>Name</span>
            <input
              id={nameId}
              type="text"
              value={report.name}
              maxLength={LIMITS.maxNameLength}
              onChange={(event) => onChange({ name: event.target.value })}
            />
          </label>

          <label className="report-field" htmlFor={notesId}>
            <span>Notes</span>
            <textarea
              id={notesId}
              value={report.notes}
              maxLength={LIMITS.maxNotesLength}
              placeholder="Plain text. Blank lines separate paragraphs."
              onChange={(event) => onChange({ notes: event.target.value })}
            />
          </label>

          <div className="report-scope-editor">
            <p className="hint">Saved scope: {savedSummary}</p>
            <p className="hint">Current filters: {currentSummary}</p>
            <button
              type="button"
              className="button"
              onClick={() => onChange({ view: currentView })}
            >
              Use current filters
            </button>
          </div>
        </section>

        <section className="report-editor-blocks" aria-label="Report blocks">
          <h3 className="report-editor-section-title">Blocks</h3>
          {report.blocks.length === 0 ? (
            <div className="card">
              <EmptyState message="No blocks yet." hint="Add one below." />
            </div>
          ) : (
            report.blocks.map((block, index) => (
              <BlockEditor
                key={block.id}
                meta={meta}
                report={report}
                block={block}
                index={index}
                count={report.blocks.length}
                onChange={replaceBlock}
                onRemove={() => onChange({ blocks: removeBlock(report.blocks, block.id) })}
                onMove={(delta) => onChange({ blocks: moveBlock(report.blocks, index, delta) })}
              />
            ))
          )}
        </section>

        <section className="report-add-block" aria-label="Add block">
          <label className="report-field">
            <span>Add block</span>
            <select
              value={addKind}
              disabled={atMax}
              onChange={(event) => setAddKind(event.target.value as BlockKind)}
            >
              {BLOCK_KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {BLOCK_LABELS[kind]}
                </option>
              ))}
            </select>
          </label>
          <button type="button" className="button" disabled={atMax} onClick={addBlock}>
            Add block
          </button>
          {atMax ? (
            <p className="hint">A report can have at most {LIMITS.maxBlocks} blocks.</p>
          ) : null}
        </section>
      </div>
    </div>
  );
}
