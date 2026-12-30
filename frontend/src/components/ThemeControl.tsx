import { useRef } from "react";
import type { JSX } from "react";

import { nextRovingIndex } from "../lib/roving";
import { setThemeSetting, useTheme, type ThemeSetting } from "../theme";

function MonitorIcon(): JSX.Element {
  return (
    <svg
      className="theme-icon"
      viewBox="0 0 16 16"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="2" y="3" width="12" height="8" rx="1.5" />
      <path d="M6 13h4M8 11v2" />
    </svg>
  );
}

function SunIcon(): JSX.Element {
  return (
    <svg
      className="theme-icon"
      viewBox="0 0 16 16"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="8" cy="8" r="2.75" />
      <path d="M8 1.5V3M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1.06 1.06M11.54 11.54l1.06 1.06M12.6 3.4l-1.06 1.06M4.46 11.54 3.4 12.6" />
    </svg>
  );
}

function MoonIcon(): JSX.Element {
  return (
    <svg
      className="theme-icon"
      viewBox="0 0 16 16"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M13.5 9.7A5.5 5.5 0 0 1 6.3 2.5a5.5 5.5 0 1 0 7.2 7.2Z" />
    </svg>
  );
}

const OPTIONS: Array<{
  value: ThemeSetting;
  label: string;
  ariaLabel: string;
  icon: () => JSX.Element;
}> = [
  { value: "system", label: "System", ariaLabel: "System theme", icon: MonitorIcon },
  { value: "light", label: "Light", ariaLabel: "Light theme", icon: SunIcon },
  { value: "dark", label: "Dark", ariaLabel: "Dark theme", icon: MoonIcon },
];

export function ThemeControl(): JSX.Element {
  const { setting } = useTheme();
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const choose = (index: number): void => {
    const option = OPTIONS[index];
    if (!option) return;
    setThemeSetting(option.value);
    optionRefs.current[index]?.focus();
  };

  return (
    <div className="theme-switch" role="radiogroup" aria-label="Theme">
      {OPTIONS.map((option, index) => {
        const selected = option.value === setting;
        const Icon = option.icon;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={option.ariaLabel}
            title={option.ariaLabel}
            tabIndex={selected ? 0 : -1}
            className="theme-switch-option"
            ref={(node) => {
              optionRefs.current[index] = node;
            }}
            onClick={() => setThemeSetting(option.value)}
            onKeyDown={(event) => {
              const next = nextRovingIndex(event.key, index, OPTIONS.length, "both");
              if (next === null) return;
              event.preventDefault();
              choose(next);
            }}
          >
            <Icon />
          </button>
        );
      })}
    </div>
  );
}
