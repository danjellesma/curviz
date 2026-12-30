/**
 * "Download all tables as CSV" (plan chunk 4.3): which files the header menu writes.
 *
 * The cards on screen register the table behind their CSV button; this turns that list into
 * one file each. Two registrations with the same name (a card's own export and its table
 * view's) are the same table, so the name is the identity and the later one wins.
 */
import type { ExportPath } from "../components/exportPath";
import { toCsvText, type CsvTable } from "./csv";
import { exportFilename } from "./filename";

/** Pause between downloads: browsers drop or prompt on a burst of programmatic clicks. */
export const DOWNLOAD_GAP_MS = 250;

export interface TableExport {
  /** Builds the table's cells; called only when a file is written. */
  table: () => CsvTable;
  target: ExportPath;
}

export interface CsvFile {
  filename: string;
  text: string;
}

/** One CSV per distinct filename, in registration order. */
export function csvFiles(entries: Iterable<TableExport>): CsvFile[] {
  const tables = new Map<string, () => CsvTable>();
  for (const { table, target } of entries) {
    const filename = exportFilename({
      tab: target.tab,
      card: target.card,
      from: target.from,
      to: target.to,
      ext: "csv",
    });
    tables.set(filename, table);
  }
  return [...tables].map(([filename, table]) => ({ filename, text: toCsvText(table()) }));
}
