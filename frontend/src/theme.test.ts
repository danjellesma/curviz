import { describe, expect, it } from "vitest";

// The contrast suite reads the stylesheet from disk (node-only Vitest environment).
// @ts-expect-error -- `node:fs` is a Node builtin and @types/node is not installed.
import { readFileSync } from "node:fs";

import { parseThemeSetting, resolveTheme } from "./theme";

const themeCss = readFileSync(new URL("./theme.css", import.meta.url), "utf8");

type Tokens = Record<string, string>;

function parseTokenBlock(pattern: RegExp, label: string): Tokens {
  const match = pattern.exec(themeCss);
  if (!match) throw new Error(`theme.css: missing ${label} token block`);
  const tokens: Tokens = {};
  const tokenPattern = /--([a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{6})\s*;/g;
  let token: RegExpExecArray | null;
  while ((token = tokenPattern.exec(match[1])) !== null) {
    tokens[`--${token[1]}`] = token[2].toLowerCase();
  }
  return tokens;
}

const LIGHT = parseTokenBlock(/(?:^|\n):root\s*\{([^}]*)\}/, "light :root");
const DARK_SYSTEM = parseTokenBlock(
  /@media\s*\(prefers-color-scheme:\s*dark\)\s*\{\s*:root:not\(\[data-theme="light"\]\)\s*\{([^}]*)\}/,
  'system dark :root:not([data-theme="light"])',
);
const DARK_EXPLICIT = parseTokenBlock(
  /:root\[data-theme="dark"\]\s*\{([^}]*)\}/,
  'explicit dark :root[data-theme="dark"]',
);

function parseHex(hex: string): [number, number, number] {
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}

function channelLuminance(value: number): number {
  const srgb = value / 255;
  return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHex(hex);
  return 0.2126 * channelLuminance(r) + 0.7152 * channelLuminance(g) + 0.0722 * channelLuminance(b);
}

function contrastRatio(foreground: string, background: string): number {
  const a = relativeLuminance(foreground);
  const b = relativeLuminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const THEMES: Array<{ name: string; tokens: Tokens }> = [
  { name: "light", tokens: LIGHT },
  { name: "system-dark", tokens: DARK_SYSTEM },
  { name: "explicit-dark", tokens: DARK_EXPLICIT },
];

const CONTRAST_PAIRS: Array<[string, string]> = [
  ["--text", "--surface"],
  ["--text", "--page"],
  ["--muted", "--surface"],
  ["--muted", "--page"],
  ["--warning", "--warning-bg"],
  ["--warning", "--surface"],
  ["--error", "--error-bg"],
  ["--error", "--surface"],
  ["--delta-up", "--surface"],
  ["--delta-up", "--page"],
  ["--delta-down", "--surface"],
  ["--delta-down", "--page"],
  ["--focus", "--surface"],
  ["--focus", "--page"],
];

describe("theme token contrast (WCAG AA)", () => {
  for (const { name, tokens } of THEMES) {
    describe(name, () => {
      for (const [fgToken, bgToken] of CONTRAST_PAIRS) {
        it(`${fgToken} on ${bgToken} is at least 4.5:1`, () => {
          const fg = tokens[fgToken];
          const bg = tokens[bgToken];
          expect(fg, `${name}: ${fgToken} missing`).toBeDefined();
          expect(bg, `${name}: ${bgToken} missing`).toBeDefined();
          const ratio = contrastRatio(fg, bg);
          expect(
            ratio,
            `${name}: ${fgToken} ${fg} on ${bgToken} ${bg} contrast ${ratio.toFixed(2)}:1 is below 4.5:1`,
          ).toBeGreaterThanOrEqual(4.5);
        });
      }
    });
  }

  it("keeps the system-dark and explicit-dark blocks in sync", () => {
    const tokens = new Set(CONTRAST_PAIRS.flat());
    for (const token of tokens) {
      expect(DARK_SYSTEM[token], `system-dark: ${token} missing`).toBeDefined();
      expect(DARK_EXPLICIT[token], `explicit-dark: ${token} missing`).toBeDefined();
      expect(
        DARK_EXPLICIT[token],
        `${token} differs between system-dark (${DARK_SYSTEM[token]}) and explicit-dark (${DARK_EXPLICIT[token]})`,
      ).toBe(DARK_SYSTEM[token]);
    }
  });
});

describe("parseThemeSetting", () => {
  it("accepts the three known settings", () => {
    expect(parseThemeSetting("system")).toBe("system");
    expect(parseThemeSetting("light")).toBe("light");
    expect(parseThemeSetting("dark")).toBe("dark");
  });

  it("falls back to system for unknown or missing values", () => {
    expect(parseThemeSetting(null)).toBe("system");
    expect(parseThemeSetting("")).toBe("system");
    expect(parseThemeSetting("DARK")).toBe("system");
    expect(parseThemeSetting("sepia")).toBe("system");
  });
});

describe("resolveTheme", () => {
  it("honours an explicit choice regardless of the OS preference", () => {
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("light", false)).toBe("light");
    expect(resolveTheme("dark", true)).toBe("dark");
    expect(resolveTheme("dark", false)).toBe("dark");
  });

  it("follows the OS preference when set to system", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
  });
});
