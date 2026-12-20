import type { ReactElement } from "react";

/**
 * The curviz mark: a "C" drawn as a three-slice donut around a rising bar chart, on a dark
 * tile so it reads the same in both themes. Inline SVG (not an <img>), so it costs no
 * request and needs nothing from the CSP. `assets/icon.svg` and `public/favicon.svg` hold
 * the same drawing; keep the three in step.
 */
export function Logo({ size = 32 }: { size?: number }): ReactElement {
  return (
    <svg
      className="logo-mark"
      viewBox="0 0 64 64"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id="curviz-logo-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#1d2d4a" />
          <stop offset="1" stopColor="#0c1422" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="14" fill="url(#curviz-logo-bg)" />
      <rect
        x="0.5"
        y="0.5"
        width="63"
        height="63"
        rx="13.5"
        fill="none"
        stroke="#ffffff"
        strokeOpacity="0.1"
      />
      <g fill="none" strokeWidth="7.5">
        <path d="M46.55 44.21A19 19 0 0 1 13.19 29.36" stroke="#338ced" />
        <path d="M13.65 27.08A19 19 0 0 1 28.70 13.29" stroke="#00b894" />
        <path d="M31.01 13.03A19 19 0 0 1 46.55 19.79" stroke="#f47230" />
      </g>
      <g fill="#ffffff">
        <rect x="22.5" y="32" width="5" height="8.5" rx="1.25" />
        <rect x="29.5" y="28" width="5" height="12.5" rx="1.25" />
        <rect x="36.5" y="24" width="5" height="16.5" rx="1.25" />
      </g>
    </svg>
  );
}
