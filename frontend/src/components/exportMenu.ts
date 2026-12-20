/**
 * Keyboard movement inside the header's Export menu (WAI-ARIA menu button): Up/Down wrap,
 * Home/End jump to the ends. Pure, so it is tested without a DOM.
 */
export function nextMenuIndex(key: string, index: number, count: number): number | null {
  if (count <= 0) return null;
  switch (key) {
    case "ArrowDown":
      return (index + 1) % count;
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
