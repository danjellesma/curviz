/**
 * Middle truncation for identifiers (plan chunk 6.3, §3.1).
 *
 * An ARN or resource id is told apart by its two ends (the partition and account at the
 * front, the unique suffix at the back), so a long one keeps both and drops the middle. The
 * caller shows the full text in a `title`.
 */

const ELLIPSIS = "…";

/**
 * `text` cut to at most `max` characters (the ellipsis included), keeping the start and end.
 * The end gets the extra character when the budget is odd. Counts code points, not bytes.
 * Text that already fits is returned as it is; a `max` below 2 yields just the ellipsis.
 */
export function middleTruncate(text: string, max: number): string {
  const characters = [...text];
  if (characters.length <= max) return text;
  if (max < 2) return ELLIPSIS;
  const keep = max - 1;
  const head = Math.floor(keep / 2);
  const tail = keep - head;
  return `${characters.slice(0, head).join("")}${ELLIPSIS}${characters.slice(characters.length - tail).join("")}`;
}
