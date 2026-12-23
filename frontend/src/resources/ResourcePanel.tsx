/**
 * Details of one resource in a drawer on the right: the whole id, where it runs, its cost and
 * change, and the exact cost of every month its sparkline draws.
 *
 * A native modal `<dialog>`, so the browser keeps focus inside, closes it on Escape and puts
 * focus back on the table row. The figures come from the row; nothing is requested.
 */
import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";

import { deltaDirection } from "../components/delta";
import { copyText } from "../lib/clipboard";
import { formatMoneyExact, formatPeriod } from "../lib/format";
import { accountLabel, dimensionValueLabel, dimensionValueTitle } from "../overview/labels";
import { changeText, costBars, monthlyCosts, type ResourceRow } from "./model";
import "./resourcePanel.css";

export interface ResourcePanelProps {
  row: ResourceRow;
  currency: string;
  accountNames?: Record<string, string>;
  /** The months `row.cost` covers. */
  rangeLabel: string;
  /** The months the change compares with; `null` when the export has no dates. */
  previousLabel: string | null;
  onFilterService: (row: ResourceRow) => void;
  onClose: () => void;
}

const COPY_STATUS = { idle: "", copied: "Copied", failed: "Copy failed" } as const;

export function ResourcePanel({
  row,
  currency,
  accountNames,
  rangeLabel,
  previousLabel,
  onFilterService,
  onClose,
}: ResourcePanelProps): ReactElement {
  const dialog = useRef<HTMLDialogElement>(null);
  const pressedBackdrop = useRef(false);
  const [copy, setCopy] = useState<keyof typeof COPY_STATUS>("idle");
  const months = useMemo(() => monthlyCosts(row), [row]);
  const bars = useMemo(() => costBars(months.map((entry) => entry.cost)), [months]);

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);

  // Closing goes through the dialog, which restores focus and then fires `onClose`.
  const close = (): void => dialog.current?.close();
  // The dialog has no padding of its own, so only its backdrop has it as the event target.
  const onBackdrop = (target: EventTarget): boolean => target === dialog.current;

  return (
    <dialog
      ref={dialog}
      className="resource-panel"
      aria-labelledby="resource-panel-title"
      onClose={onClose}
      onPointerDown={(event) => {
        pressedBackdrop.current = onBackdrop(event.target);
      }}
      onClick={(event) => {
        // Both ends, so dragging a text selection out of the panel does not close it.
        if (pressedBackdrop.current && onBackdrop(event.target)) close();
      }}
    >
      <div className="resource-panel-body">
        <header className="resource-panel-head">
          <h2 id="resource-panel-title">Resource details</h2>
          <button type="button" className="resource-panel-close" aria-label="Close" onClick={close}>
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" focusable="false">
              <path d="M2 2 12 12M12 2 2 12" />
            </svg>
          </button>
        </header>

        <div className="resource-panel-id">
          <code>{row.id}</code>
          <div className="resource-panel-copy">
            <button
              type="button"
              className="button"
              onClick={async () => setCopy((await copyText(row.id)) ? "copied" : "failed")}
            >
              Copy ID
            </button>
            <span role="status">{COPY_STATUS[copy]}</span>
          </div>
        </div>

        <dl className="resource-panel-facts">
          <dt>Service</dt>
          <dd>{row.service ? dimensionValueTitle("service", row.service) : "—"}</dd>
          <dt>Account</dt>
          <dd>{row.account ? accountLabel(row.account, accountNames) : "—"}</dd>
          <dt>Region</dt>
          <dd>{row.region || "—"}</dd>
          <dt>Cost</dt>
          <dd>
            <strong>{formatMoneyExact(row.cost, currency)}</strong>
            <small>{rangeLabel}</small>
          </dd>
          <dt>Change</dt>
          <dd>
            <strong className={`stat-delta-${deltaDirection(row.change ?? 0)}`}>
              {changeText(row, currency)}
            </strong>
            {row.previous !== null && previousLabel ? (
              <small>
                from {formatMoneyExact(row.previous, currency)} in {previousLabel}
              </small>
            ) : null}
          </dd>
        </dl>

        {row.service ? (
          <button
            type="button"
            className="button"
            onClick={() => {
              close();
              onFilterService(row);
            }}
          >
            Filter by {dimensionValueLabel("service", row.service)}
          </button>
        ) : null}

        {months.length > 0 ? (
          <div className="table-scroll">
            <table className="data-table resource-panel-months" aria-label="Monthly cost">
              <thead>
                <tr>
                  <th scope="col">Month</th>
                  <th aria-hidden="true" />
                  <th scope="col" className="num">
                    Cost
                  </th>
                </tr>
              </thead>
              <tbody>
                {months.map((entry, index) => (
                  <tr key={entry.month}>
                    <td>{formatPeriod(entry.month, "month")}</td>
                    <td aria-hidden="true">
                      <svg className="resource-panel-bar" viewBox="0 0 100 8" preserveAspectRatio="none">
                        <rect x={bars[index].x} width={bars[index].width} height="8" />
                      </svg>
                    </td>
                    <td className="num">
                      {entry.cost === null ? "—" : formatMoneyExact(entry.cost, currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>
    </dialog>
  );
}
