/**
 * Keyboard navigation for an ARIA radio group (plan chunk 8.2): arrow keys move to the
 * next or previous option and wrap, Home/End jump to the ends. Returns `null` for keys the
 * pattern does not own, or when the group is empty.
 */
export function nextRadioIndex(key: string, index: number, count: number): number | null {
  if (count <= 0) return null;
  switch (key) {
    case "ArrowRight":
    case "ArrowDown":
      return (index + 1) % count;
    case "ArrowLeft":
    case "ArrowUp":
      return (index - 1 + count) % count;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}
