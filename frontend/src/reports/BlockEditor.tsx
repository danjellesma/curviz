/**
 * One block's editor row (plan chunk 7.2): its kind, order, up/down/remove controls, an
 * optional title and the settings the source tab offers. Every settings change runs
 * through `withBlockSettings` (normalised per block kind) and back to `ReportEditor`,
 * which applies it with `touch` + `upsertReport`.
 */
import { useId, useMemo, type ReactElement } from "react";

import { levelOptions, resolveDims, withLevel } from "../breakdown/plan";
import { SelectControl } from "../components/SelectControl";
import type { Meta } from "../data/source";
import {
  CHART_OPTIONS,
  GRANULARITY_OPTIONS,
  NO_GROUP,
  effectiveGranularity,
  groupOptions,
} from "../explorer/controls";
import { filterDimensionOptions } from "../filters/filterLabels";
import { resolveRange } from "../state/url";
import { comparisonOptions, effectiveComparison } from "../trends/movers";
import {
  BLOCK_LABELS,
  LIMITS,
  type Block,
  type BlockOf,
  type Report,
} from "./model";
import { blockTitle, tagCoverageKey, withBlockSettings, withBlockTitle } from "./view";

export interface BlockEditorProps {
  meta: Meta;
  report: Report;
  block: Block;
  index: number;
  count: number;
  onChange: (next: Block) => void;
  onRemove: () => void;
  onMove: (delta: -1 | 1) => void;
}

export function BlockEditor({
  meta,
  report,
  block,
  index,
  count,
  onChange,
  onRemove,
  onMove,
}: BlockEditorProps): ReactElement {
  const headingId = useId();
  const name = BLOCK_LABELS[block.kind];

  return (
    <article className="report-block-editor" aria-labelledby={headingId}>
      <header className="report-block-editor-head">
        <div>
          <p className="report-block-order">
            Block {index + 1} of {count}
          </p>
          <h3 id={headingId}>{name}</h3>
        </div>
        <div className="report-block-editor-actions">
          <button
            type="button"
            className="button"
            disabled={index === 0}
            aria-label={`Move ${name} block up`}
            onClick={() => onMove(-1)}
          >
            Move up
          </button>
          <button
            type="button"
            className="button"
            disabled={index === count - 1}
            aria-label={`Move ${name} block down`}
            onClick={() => onMove(1)}
          >
            Move down
          </button>
          <button
            type="button"
            className="button report-danger"
            aria-label={`Remove ${name} block`}
            onClick={onRemove}
          >
            Remove
          </button>
        </div>
      </header>

      <label className="report-field">
        <span>Title</span>
        <input
          type="text"
          value={block.title ?? ""}
          placeholder={blockTitle({ kind: block.kind })}
          maxLength={LIMITS.maxTitleLength}
          onChange={(event) => onChange(withBlockTitle(block, event.target.value))}
        />
      </label>

      <BlockSettings meta={meta} report={report} block={block} onChange={onChange} />
    </article>
  );
}

function BlockSettings({
  meta,
  report,
  block,
  onChange,
}: {
  meta: Meta;
  report: Report;
  block: Block;
  onChange: (next: Block) => void;
}): ReactElement | null {
  switch (block.kind) {
    case "explorer_chart":
      return <ExplorerChartSettings meta={meta} report={report} block={block} onChange={onChange} />;
    case "pivot_table":
      return <PivotTableSettings meta={meta} report={report} block={block} onChange={onChange} />;
    case "movers":
      return <MoversSettings meta={meta} report={report} block={block} onChange={onChange} />;
    case "treemap":
      return <TreemapSettings meta={meta} block={block} onChange={onChange} />;
    case "tags_coverage":
      return <TagsCoverageSettings meta={meta} block={block} onChange={onChange} />;
    default:
      return null;
  }
}

function GranularitySelect({
  meta,
  report,
  block,
  onChange,
}: {
  meta: Meta;
  report: Report;
  block: BlockOf<"explorer_chart"> | BlockOf<"pivot_table">;
  onChange: (next: Block) => void;
}): ReactElement {
  const range = useMemo(
    () => resolveRange(report.view.range, meta.date_max, meta.date_min),
    [report.view.range, meta.date_max, meta.date_min],
  );
  const effective = effectiveGranularity(
    block.settings.granularity,
    range.from,
    range.to,
  );

  return (
    <SelectControl
      label="Granularity"
      value={effective}
      options={GRANULARITY_OPTIONS}
      onChange={(granularity) => onChange(withBlockSettings(block, { granularity }))}
    />
  );
}

function GroupBySelect({
  meta,
  block,
  onChange,
}: {
  meta: Meta;
  block: BlockOf<"explorer_chart"> | BlockOf<"pivot_table">;
  onChange: (next: Block) => void;
}): ReactElement {
  const options = useMemo(() => groupOptions(meta), [meta]);

  return (
    <SelectControl
      label="Group by"
      value={block.settings.groupBy[0] ?? NO_GROUP}
      options={options}
      onChange={(key) =>
        onChange(withBlockSettings(block, { groupBy: key === NO_GROUP ? [] : [key] }))
      }
    />
  );
}

function ExplorerChartSettings({
  meta,
  report,
  block,
  onChange,
}: {
  meta: Meta;
  report: Report;
  block: BlockOf<"explorer_chart">;
  onChange: (next: Block) => void;
}): ReactElement {
  return (
    <div className="report-block-settings">
      <GroupBySelect meta={meta} block={block} onChange={onChange} />
      <GranularitySelect meta={meta} report={report} block={block} onChange={onChange} />
      <SelectControl
        label="Chart"
        value={block.settings.chart}
        options={CHART_OPTIONS}
        onChange={(chart) => onChange(withBlockSettings(block, { chart }))}
      />
    </div>
  );
}

function PivotTableSettings({
  meta,
  report,
  block,
  onChange,
}: {
  meta: Meta;
  report: Report;
  block: BlockOf<"pivot_table">;
  onChange: (next: Block) => void;
}): ReactElement {
  return (
    <div className="report-block-settings">
      <GroupBySelect meta={meta} block={block} onChange={onChange} />
      <GranularitySelect meta={meta} report={report} block={block} onChange={onChange} />
    </div>
  );
}

function MoversSettings({
  meta,
  report,
  block,
  onChange,
}: {
  meta: Meta;
  report: Report;
  block: BlockOf<"movers">;
  onChange: (next: Block) => void;
}): ReactElement {
  const options = useMemo(() => filterDimensionOptions(meta), [meta]);
  const dimension = options.some((option) => option.key === block.settings.dimension)
    ? block.settings.dimension
    : (options[0]?.key ?? "service");
  const range = useMemo(
    () => resolveRange(report.view.range, meta.date_max, meta.date_min),
    [report.view.range, meta.date_max, meta.date_min],
  );
  const comparison = effectiveComparison(block.settings.comparison, range, meta.date_min);

  if (options.length === 0) {
    return <p className="hint">This export has no dimensions to compare.</p>;
  }

  return (
    <div className="report-block-settings">
      <SelectControl
        label="Dimension"
        value={dimension}
        options={options}
        onChange={(next) => onChange(withBlockSettings(block, { dimension: next }))}
      />
      <SelectControl
        label="Compare with"
        value={comparison}
        options={comparisonOptions(range, meta.date_min)}
        onChange={(next) => onChange(withBlockSettings(block, { comparison: next }))}
      />
    </div>
  );
}

function TreemapSettings({
  meta,
  block,
  onChange,
}: {
  meta: Meta;
  block: BlockOf<"treemap">;
  onChange: (next: Block) => void;
}): ReactElement {
  const options = useMemo(() => levelOptions(meta), [meta]);
  const dims = useMemo(() => resolveDims(meta, block.settings.levels), [meta, block.settings.levels]);

  if (options.length === 0) {
    return <p className="hint">This export has no dimensions to group by.</p>;
  }

  const levels = [0, 1].filter((index) => dims[index] !== undefined);
  return (
    <div className="report-block-settings">
      {levels.map((index) => (
        <SelectControl
          key={index}
          label={`Level ${index + 1}`}
          value={dims[index]}
          options={options}
          onChange={(key) =>
            onChange(withBlockSettings(block, { levels: withLevel(dims, index, key) }))
          }
        />
      ))}
    </div>
  );
}

function TagsCoverageSettings({
  meta,
  block,
  onChange,
}: {
  meta: Meta;
  block: BlockOf<"tags_coverage">;
  onChange: (next: Block) => void;
}): ReactElement {
  const keys = meta.tag_keys;
  if (keys.length === 0) {
    return <p className="hint">This export has no tags.</p>;
  }
  const key = tagCoverageKey(meta, block.settings) ?? keys[0];

  return (
    <div className="report-block-settings">
      <SelectControl
        label="Tag key"
        value={key}
        options={keys.map((tagKey) => ({ key: tagKey, label: tagKey }))}
        onChange={(tagKey) => onChange(withBlockSettings(block, { tagKey }))}
      />
    </div>
  );
}
