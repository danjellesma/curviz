/**
 * Roving-tabindex keyboard handling for the tab bar (plan chunk 2.3, WAI-ARIA tabs).
 *
 * Pure, so the pattern is tested without a DOM: the component asks for the index a key
 * moves to and is responsible for focusing it and selecting it. Only the horizontal
 * pattern is implemented — Left/Right wrap, because the tab bar wraps too — plus Home
 * and End, which jump to the ends of the roster.
 */

/** The keys the tab bar reacts to. */
export type TabKey = "ArrowLeft" | "ArrowRight" | "Home" | "End";

/**
 * The index `key` moves focus (and selection) to, given the current index and the
 * number of tabs; `null` when the key is not a tab key, so the caller lets the browser
 * handle it. An empty roster has nowhere to go.
 */
export function nextTabIndex(key: string, index: number, count: number): number | null {
  if (count <= 0) return null;

  switch (key) {
    case "ArrowRight":
      return (index + 1) % count;
    case "ArrowLeft":
      return (index - 1 + count) % count;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}
