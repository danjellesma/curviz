import type { ReactElement } from "react";

/**
 * The tick and the cross, as inline SVG rather than "✓" and "✕": the bundled font is Latin
 * only, so those characters come from whatever symbol font the system has and render as an
 * empty box where it has none. Decorative: the control's own label carries the meaning.
 * Sized in `em`, so each follows the text it sits in.
 */
function Icon({ name, path }: { name: string; path: string }): ReactElement {
  return (
    <svg
      className={`icon icon-${name}`}
      viewBox="0 0 12 12"
      width="1em"
      height="1em"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d={path}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function CheckIcon(): ReactElement {
  return <Icon name="check" path="M2.5 6.5l2.5 2.5 4.5-5.5" />;
}

export function CloseIcon(): ReactElement {
  return <Icon name="close" path="M3 3l6 6M9 3l-6 6" />;
}
