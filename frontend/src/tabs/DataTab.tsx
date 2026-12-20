/**
 * The Data tab (plan chunk 3.5): what went into this run and what the export can answer.
 *
 * Files read, the summary cache, the measures with the current one marked, the export's
 * date span and currency, the warnings load raised, the dimensions with their distinct
 * value counts, and the tabs this export cannot fill with what each one is missing.
 *
 * Everything that is more than markup is in `dataTab.ts`; the tab only renders it. The
 * stylesheet is per-chunk (`dataTab.css`) rather than a section of `theme.css`, so the
 * chunk stays inside its own files.
 */
import type { ReactElement } from "react";

import { Card } from "../components/Card";
import { DataTable } from "../components/DataTable";
import { EmptyState } from "../components/EmptyState";
import type { DataTableColumn } from "../components/table";
import { useViewState } from "../state/context";
import {
  dimensionRows,
  exportFacts,
  measureRows,
  requirementLabel,
  type DimensionRow,
} from "./dataTab";
import type { TabProps } from "./registry";
import "./dataTab.css";

const dimensionColumns: readonly DataTableColumn<DimensionRow>[] = [
  {
    id: "label",
    header: "Dimension",
    kind: "text",
    value: (row) => row.label,
    descFirst: false,
  },
  { id: "count", header: "Distinct values", kind: "count", value: (row) => row.count },
];

export function DataTab({ meta, hiddenTabs }: TabProps): ReactElement {
  const { state } = useViewState();
  const measures = measureRows(meta.measures, state.measure);
  const dimensions = dimensionRows(meta);

  return (
    <>
      <Card title="Export" subtitle="What this run read, and how.">
        <dl className="data-facts">
          {exportFacts(meta).map((fact) => (
            <div className="data-fact" key={fact.id}>
              <dt>{fact.label}</dt>
              <dd>
                {fact.value}
                {fact.hint ? <span className="data-fact-hint">{fact.hint}</span> : null}
              </dd>
            </div>
          ))}
        </dl>
      </Card>

      <Card title="Measures" subtitle="The measure every card totals with.">
        {measures.length === 0 ? (
          <EmptyState
            message="This export has no cost measures."
            hint="curviz needs an unblended cost column to total anything."
          />
        ) : (
          <ul className="data-measures" aria-label="Measures">
            {measures.map((measure) => (
              <li
                key={measure.name}
                className="data-measure"
                aria-current={measure.current ? "true" : undefined}
              >
                {measure.label}
                {measure.current ? <span className="data-current">current</span> : null}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card
        title="Dimensions"
        subtitle="Columns this export can group by, with how many distinct values each has."
      >
        <DataTable
          columns={dimensionColumns}
          rows={dimensions}
          rowId={(row) => row.key}
          emptyText="This export has nothing to group by."
          ariaLabel="Dimensions"
        />
        {meta.tag_keys.length > 0 ? (
          <p className="hint">
            Tag keys, open-ended so not counted here: {meta.tag_keys.join(", ")}.
          </p>
        ) : null}
      </Card>

      <Card title="Warnings">
        {meta.warnings.length === 0 ? (
          <EmptyState
            message="No warnings."
            hint="Every column this build reads was in the export."
          />
        ) : (
          <ul className="data-list" aria-label="Warnings">
            {meta.warnings.map((warning, index) => (
              <li key={index}>{warning}</li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="Hidden tabs">
        {hiddenTabs.length === 0 ? (
          <EmptyState message="Every tab is available for this export." />
        ) : (
          <ul className="hidden-tabs">
            {hiddenTabs.map(({ tab, missing }) => (
              <li key={tab.id}>
                <strong>{tab.label}</strong> — the export is missing{" "}
                {missing.map(requirementLabel).join(", ")}.
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
