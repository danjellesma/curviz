import type { ReactElement } from "react";

/**
 * The "opens a menu" caret on a trigger button. An inline SVG rather than "▾", which some
 * system fonts lack (it renders as an empty box). Decorative: the button's own text and
 * `aria-haspopup` carry the meaning.
 */
export function Chevron(): ReactElement {
  return (
    <svg className="chevron" viewBox="0 0 10 6" width="10" height="6" aria-hidden="true" focusable="false">
      <path
        d="M1 1l4 4 4-4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
