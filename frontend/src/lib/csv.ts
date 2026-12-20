/**
 * Pure CSV and TSV writers (plan chunk 4.1, §4.6).
 *
 * A table is header names plus rows of raw cells. A number cell is written exactly as it
 * is — no rounding, no grouping, `.` as the decimal separator — and a string cell is text:
 * it gets the formula-injection guard and, in CSV, RFC 4180 quoting. The currency never
 * appears in a cell; `exportHeader` puts it on money column names (`cost_usd`).
 *
 * CSV is UTF-8 with a BOM (so Excel reads it correctly), comma separated, CRLF lines.
 * TSV (the clipboard format) has no BOM, `\n` lines, and cannot quote, so a tab, CR or
 * newline inside a cell becomes a space instead.
 */

/** Excel needs this in front of UTF-8 CSV; §4.6. */
export const BOM = "\ufeff";

/** A leading one of these makes a spreadsheet treat a text cell as a formula. */
const INJECTION_PREFIXES = ["=", "+", "-", "@"];

/** Column kinds, matching `DataTableColumn["kind"]` (§4.1). */
export type ExportKind = "text" | "money" | "percent" | "count";

/** A raw cell: numbers stay numbers, strings are text. null/undefined render empty. */
export type CsvCell = string | number | null | undefined;

export interface CsvTable {
  header: readonly string[];
  rows: readonly (readonly CsvCell[])[];
}

/**
 * A snake_case column name: lower case, runs of anything not a letter or digit folded to
 * one underscore. Unicode letters survive, so a header never turns into an empty name.
 */
export function headerSlug(header: string): string {
  const slug = header
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "_")
    .replace(/^_+|_+$/g, "");
  return slug === "" ? "column" : slug;
}

/**
 * The CSV/TSV name of a column: slugged, and money columns carry the currency so the raw
 * number needs no symbol (`Cost` + USD → `cost_usd`, §4.6).
 */
export function exportHeader(
  header: string,
  kind: ExportKind = "text",
  currency = "USD",
): string {
  const name = headerSlug(header);
  if (kind !== "money") return name;
  const code = currency.trim().toLowerCase();
  return code === "" ? name : `${name}_${code}`;
}

/** A text cell, neutralised when it would look like a formula (§4.6). */
export function guardText(value: string): string {
  return INJECTION_PREFIXES.some((prefix) => value.startsWith(prefix)) ? `'${value}` : value;
}

/** A raw number: shortest round-tripping form, never grouped or rounded. */
export function numberText(value: number): string {
  if (!Number.isFinite(value)) return "";
  return String(value);
}

/** RFC 4180 quoting: only when the field holds a comma, a quote or a line break. */
export function quoteField(field: string): string {
  if (!/[,",\r\n]/.test(field)) return field;
  return `"${field.replace(/"/g, '""')}"`;
}

function isText(value: CsvCell): value is string {
  return typeof value === "string";
}

/** A CSV body cell: numbers raw, text guarded, both then quoted as needed. */
function csvCell(value: CsvCell): string {
  if (isText(value)) return quoteField(guardText(value));
  return numberText(value ?? Number.NaN);
}

/** The whole table as RFC 4180 CSV, BOM first and CRLF after every line, header included. */
export function toCsvText(table: CsvTable): string {
  const lines = [
    table.header.map((name) => quoteField(String(name ?? ""))).join(","),
    ...table.rows.map((row) => row.map(csvCell).join(",")),
  ];
  return `${BOM}${lines.join("\r\n")}\r\n`;
}

/** Tabs, carriage returns and newlines inside a cell would break a TSV row. */
function neutralize(text: string): string {
  return text.replace(/[\t\r\n]+/g, " ");
}

/** A TSV body cell: numbers raw; text flattened and guarded, never quoted. */
function tsvCell(value: CsvCell): string {
  if (isText(value)) return guardText(neutralize(value));
  return numberText(value ?? Number.NaN);
}

/** The whole table as tab-separated text for the clipboard: no BOM, `\n` lines. */
export function toTsvText(table: CsvTable): string {
  const lines = [
    table.header.map((name) => neutralize(String(name ?? ""))).join("\t"),
    ...table.rows.map((row) => row.map(tsvCell).join("\t")),
  ];
  return `${lines.join("\n")}\n`;
}
