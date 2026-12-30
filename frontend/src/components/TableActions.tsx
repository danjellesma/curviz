/**
 * "Download CSV" and "Copy as table" for one table (plan chunk 4.1, §4.6).
 *
 * The table arrives as a function that flattens it to raw cells, called only when the user
 * exports, so drawing a card never pays for a CSV nobody asked for. This component does the
 * I/O: download the CSV text, or put the TSV on the clipboard and show a short status.
 * A clipboard failure is reported in place instead of throwing. Inside a Card it contributes
 * those items to the card's single "⋯" menu; on its own it renders that menu itself.
 */
import {
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
} from "react";

import { copyText } from "../lib/clipboard";
import { toCsvText, toTsvText, type CsvTable } from "../lib/csv";
import { downloadBlob } from "../lib/download";
import { exportFilename } from "../lib/filename";
import { CardExportContext } from "./Card";
import { CardExportMenu } from "./CardExportMenu";
import type { CardExportContribution } from "./cardMenu";
import { useRegisterTable } from "./exportRegistry";
import type { ExportPath } from "./exportPath";
import { useDensityContribution } from "./useDensityContribution";
import "./export.css";

/** How long "Copied" / "Copy failed" stays visible. */
const STATUS_RESET_MS = 2000;

export interface TableActionsProps {
  /** Builds the table's raw cells (CSV numbers stay numbers); keep it stable between renders. */
  table: () => CsvTable;
  /** Tab, card and range the filename is built from. */
  target: ExportPath;
  /** Accessible name of the table, e.g. the card title. */
  label: string;
  /** False while a chart is shown in the table's place: there are no rows to make compact. */
  tableShown?: boolean;
}

export function TableActions({
  table,
  target,
  label,
  tableShown = true,
}: TableActionsProps): ReactElement | null {
  const [status, setStatus] = useState<"copied" | "failed" | null>(null);
  const timer = useRef<number | null>(null);
  const actionsId = useId();
  const density = useDensityContribution();
  const cardMenu = useContext(CardExportContext);
  // The header menu's "Download all tables as CSV" collects from here.
  useRegisterTable(actionsId, { table, target });

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  const showStatus = (next: "copied" | "failed"): void => {
    setStatus(next);
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      setStatus(null);
      timer.current = null;
    }, STATUS_RESET_MS);
  };

  const downloadCsv = (): void => {
    const blob = new Blob([toCsvText(table())], { type: "text/csv;charset=utf-8" });
    downloadBlob(
      blob,
      exportFilename({
        tab: target.tab,
        card: target.card,
        from: target.from,
        to: target.to,
        ext: "csv",
      }),
    );
  };

  const copyTable = async (): Promise<void> => {
    showStatus((await copyText(toTsvText(table()))) ? "copied" : "failed");
  };

  const contribution: CardExportContribution = {
    ...(tableShown ? density : {}),
    table: {
      downloadCsv,
      copyTable: () => copyTable(),
    },
    status: status === "copied" ? "Copied" : status === "failed" ? "Copy failed" : "",
  };

  // Inside a Card the table's items join the card's single "⋯" menu; on its own (a table
  // rendered without a card) it gets a menu of its own above the table.
  useLayoutEffect(() => {
    if (!cardMenu) return undefined;
    return cardMenu(actionsId, contribution);
  });

  if (cardMenu) return null;

  return (
    <div className="table-actions">
      <CardExportMenu title={label} contributions={[contribution]} />
    </div>
  );
}
