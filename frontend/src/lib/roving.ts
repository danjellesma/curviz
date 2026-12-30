/**
 * Keyboard movement inside a menu, radio group or tab bar (the WAI-ARIA roving focus): the
 * arrow keys move to the next or previous item and wrap, Home and End jump to the ends. Pure,
 * so it is tested without a DOM; the caller focuses the item.
 */

/** Which arrow keys move: a menu is vertical, a tab bar horizontal, a radio group both. */
export type RovingAxis = "vertical" | "horizontal" | "both";

/** The index `key` moves to, or `null` when the key is not one of the pattern's or nothing is there. */
export function nextRovingIndex(
  key: string,
  index: number,
  count: number,
  axis: RovingAxis,
): number | null {
  if (count <= 0) return null;
  const next = (index + 1) % count;
  const previous = (index - 1 + count) % count;
  switch (key) {
    case "ArrowDown":
      return axis === "horizontal" ? null : next;
    case "ArrowUp":
      return axis === "horizontal" ? null : previous;
    case "ArrowRight":
      return axis === "vertical" ? null : next;
    case "ArrowLeft":
      return axis === "vertical" ? null : previous;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}
