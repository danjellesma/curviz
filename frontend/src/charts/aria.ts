/** Accessible description for a chart card (chunk 8.2). */
export interface ChartAriaInput {
  kind: string;
  subject: string;
  range?: string | null;
}

function collapse(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function capitalise(text: string): string {
  if (text === "") return text;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * "<Capitalized kind> chart: <subject>" plus ", <range>" when a range is present.
 * Whitespace is collapsed and trimmed; the kind keeps its casing after the first character.
 */
export function chartAriaLabel(input: ChartAriaInput): string {
  const kind = capitalise(collapse(input.kind));
  const subject = collapse(input.subject);
  const range = typeof input.range === "string" ? collapse(input.range) : "";
  const base = `${kind} chart: ${subject}`;
  return range === "" ? base : `${base}, ${range}`;
}
