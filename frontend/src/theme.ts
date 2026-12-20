import { useSyncExternalStore } from "react";

export type ThemeSetting = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

export const THEME_STORAGE_KEY = "curviz-theme";

const listeners = new Set<() => void>();

/** Parse a stored value; anything unknown (or absent) means "system". Pure. */
export function parseThemeSetting(value: string | null): ThemeSetting {
  if (value === "light" || value === "dark" || value === "system") return value;
  return "system";
}

/** Resolve a setting against the OS preference. Pure. */
export function resolveTheme(
  setting: ThemeSetting,
  systemPrefersDark: boolean,
): ResolvedTheme {
  if (setting === "light" || setting === "dark") return setting;
  return systemPrefersDark ? "dark" : "light";
}

/** Read the persisted setting; localStorage can throw in privacy modes. */
export function getThemeSetting(): ThemeSetting {
  if (typeof window === "undefined") return "system";
  try {
    return parseThemeSetting(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return "system";
  }
}

function systemPrefersDark(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  try {
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  } catch {
    return false;
  }
}

/**
 * A temporary theme that wins over the saved setting without touching it. Printing uses it
 * to force the light palette (plan chunk 4.3); `null` ends it.
 */
let themeOverride: ResolvedTheme | null = null;

export function getResolvedTheme(): ResolvedTheme {
  return themeOverride ?? resolveTheme(getThemeSetting(), systemPrefersDark());
}

function applyTheme(resolved: ResolvedTheme): void {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.theme = resolved;
}

function notify(): void {
  for (const listener of Array.from(listeners)) listener();
}

/** Persist the choice, apply it immediately and tell subscribers. */
export function setThemeSetting(next: ThemeSetting): void {
  const setting = parseThemeSetting(next);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, setting);
    } catch {
      // Storage may be unavailable; the in-memory attribute still applies.
    }
  }
  applyTheme(getResolvedTheme());
  notify();
}

/** Show `theme` until `null` is passed, without saving it; subscribers repaint. */
export function setThemeOverride(theme: ResolvedTheme | null): void {
  themeOverride = theme;
  applyTheme(getResolvedTheme());
  notify();
}

/**
 * Apply the current theme before React renders, then follow OS changes while
 * the setting is "system". Safe to call more than once.
 */
export function initTheme(): void {
  applyTheme(getResolvedTheme());
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return;
  }
  const query = window.matchMedia("(prefers-color-scheme: dark)");
  const onChange = () => {
    if (getThemeSetting() !== "system") return;
    applyTheme(getResolvedTheme());
    notify();
  };
  if (typeof query.addEventListener === "function") {
    query.addEventListener("change", onChange);
  } else if (typeof query.addListener === "function") {
    query.addListener(onChange);
  }
}

export function subscribeTheme(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Subscribe to the resolved theme string (stable primitive snapshot). */
export function useResolvedTheme(): ResolvedTheme {
  return useSyncExternalStore(subscribeTheme, getResolvedTheme, getResolvedTheme);
}

export function useTheme(): { setting: ThemeSetting; resolved: ResolvedTheme } {
  const setting = useSyncExternalStore(subscribeTheme, getThemeSetting, getThemeSetting);
  const resolved = useResolvedTheme();
  return { setting, resolved };
}
