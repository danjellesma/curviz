import { describe, expect, it } from "vitest";

// `import themeCss from "../theme.css?raw"` would be the obvious way, but
// Vitest's CSS enabler blanks every `.css?…` request unless `test.css` is
// enabled, so read the stylesheet from disk instead (this suite is node-only).
// @ts-expect-error -- `node:fs` is a Node builtin and @types/node is not installed.
import { readFileSync } from "node:fs";

import type { Palette } from "./palette";
import { chartColors, colorFor, SERIES_SLOTS, seriesColors, seriesSlot } from "./palette";

const themeCss = readFileSync(new URL("../theme.css", import.meta.url), "utf8");
const chartsCss = readFileSync(new URL("../styles/charts.css", import.meta.url), "utf8");

/** Slots are #000001… so a returned color names the slot it came from. */
const COLORS: Palette = {
  series: [
    "#000001",
    "#000002",
    "#000003",
    "#000004",
    "#000005",
    "#000006",
    "#000007",
    "#000008",
  ],
  other: "#999999",
  text: "#eeeeee",
  muted: "#cccccc",
  line: "#dddddd",
  surface: "#ffffff",
};

/** The light values listed in docs/CONVENTIONS.md §4.2. */
const LIGHT_SERIES = [
  "#257de0",
  "#f47230",
  "#00b894",
  "#f2a600",
  "#ee7fac",
  "#008a17",
  "#6a4ce2",
  "#ec4647",
];

type Declarations = Record<string, string>;

const HEX = /^#[0-9a-f]{6}$/;

function findBlock(css: string, pattern: RegExp, label: string): string {
  const match = pattern.exec(css);
  if (!match) throw new Error(`theme.css is missing the ${label} block (${pattern})`);
  return match[1];
}

/** Every `--name: value;` declaration in a block body, comments left alone. */
function declarations(body: string): Declarations {
  const result: Declarations = {};
  for (const match of body.matchAll(/(--[\w-]+)\s*:\s*([^;}]+);/g)) {
    result[match[1]] = match[2].trim();
  }
  return result;
}

function lightDeclarations(): Declarations {
  return declarations(findBlock(themeCss, /^:root\s*\{([^}]*)\}/m, "light :root"));
}

function systemDarkDeclarations(): Declarations {
  return declarations(
    findBlock(
      themeCss,
      /:root:not\(\[data-theme="light"\]\)\s*\{([^}]*)\}/,
      "system-dark :root:not([data-theme=light])",
    ),
  );
}

function explicitDarkDeclarations(): Declarations {
  return declarations(
    findBlock(themeCss, /:root\[data-theme="dark"\]\s*\{([^}]*)\}/, "explicit-dark"),
  );
}

const THEMED_NAMES = [
  ...Array.from({ length: SERIES_SLOTS }, (_, index) => `--series-${index + 1}`),
  "--other",
  ...Array.from({ length: 7 }, (_, index) => `--seq-${index + 1}`),
  "--div-up",
  "--div-down",
  "--div-mid",
  "--status-good",
  "--status-warning",
  "--status-serious",
  "--status-critical",
];

describe("colorFor", () => {
  it("gives the first, second and last ranked entities slots 1, 2 and 8", () => {
    const ranking = ["a", "b", "c", "d", "e", "f", "g", "h"];

    expect(colorFor("a", ranking, COLORS)).toBe("#000001");
    expect(colorFor("b", ranking, COLORS)).toBe("#000002");
    expect(colorFor("h", ranking, COLORS)).toBe("#000008");
  });

  it("folds a ranked entity past the eighth slot into Other", () => {
    const ranking = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"];

    expect(colorFor("i", ranking, COLORS)).toBe(COLORS.other);
    expect(colorFor("j", ranking, COLORS)).toBe(COLORS.other);
  });

  it("returns Other for a name that is not ranked", () => {
    expect(colorFor("zzz", ["a", "b", "c"], COLORS)).toBe(COLORS.other);
    expect(colorFor("a", [], COLORS)).toBe(COLORS.other);
  });

  it("returns Other for the literal Other bucket", () => {
    expect(colorFor("Other", ["Other", "a"], COLORS)).toBe(COLORS.other);
    expect(colorFor("Other", [], COLORS)).toBe(COLORS.other);
  });

  it("keeps an entity's slot when entities ahead of it are filtered out of the view", () => {
    // `ranking` is the dataset-wide order, so hiding "b" does not change what
    // `colorFor` is given for the entities that remain visible.
    const ranking = ["a", "b", "c"];
    const before = colorFor("c", ranking, COLORS);
    const visible = ranking.filter((name) => name !== "b");

    expect(visible).toEqual(["a", "c"]);
    expect(colorFor("b", ranking, COLORS)).toBe("#000002");
    expect(colorFor("c", ranking, COLORS)).toBe(before);
    expect(before).toBe("#000003");
  });
});

describe("seriesColors", () => {
  it("falls back to the eight light slots in a node environment", () => {
    const colors = seriesColors();

    expect(colors.series).toHaveLength(SERIES_SLOTS);
    expect(SERIES_SLOTS).toBe(8);
    expect(colors.series).toEqual(LIGHT_SERIES);
    for (const color of colors.series) expect(color).toMatch(HEX);

    expect(colors.other).toBe("#8a8f98");
    expect(colors.text).toBe("#1d232b");
    expect(colors.muted).toBe("#68717d");
    expect(colors.line).toBe("#dfe3e8");
    expect(colors.surface).toBe("#ffffff");
  });
});

describe("theme.css palette", () => {
  it("finds the light, system-dark and explicit-dark blocks", () => {
    expect(lightDeclarations()["--series-1"]).toBeDefined();
    expect(systemDarkDeclarations()["--series-1"]).toBeDefined();
    expect(explicitDarkDeclarations()["--series-1"]).toBeDefined();
  });

  it("gives the light block the same colors as the fallback palette", () => {
    const light = lightDeclarations();

    for (const [index, color] of LIGHT_SERIES.entries()) {
      expect(light[`--series-${index + 1}`], `--series-${index + 1}`).toBe(color);
    }

    expect(light["--other"]).toBe("#8a8f98");
    expect(light["--text"]).toBe("#1d232b");
    expect(light["--muted"]).toBe("#68717d");
    expect(light["--line"]).toBe("#dfe3e8");
    expect(light["--surface"]).toBe("#ffffff");
  });

  it("declares identical values in the system-dark and explicit-dark blocks", () => {
    const systemDark = systemDarkDeclarations();
    const explicitDark = explicitDarkDeclarations();

    for (const name of THEMED_NAMES) {
      expect(systemDark[name], name).toBeDefined();
      expect(explicitDark[name], name).toBeDefined();
      expect(systemDark[name], name).toBe(explicitDark[name]);
    }
  });

  it("declares every series, ramp, diverging and status color as lowercase hex", () => {
    const blocks = {
      light: lightDeclarations(),
      "system-dark": systemDarkDeclarations(),
      "explicit-dark": explicitDarkDeclarations(),
    };

    for (const [label, block] of Object.entries(blocks)) {
      for (const name of THEMED_NAMES) {
        expect(block[name], `${label} ${name}`).toMatch(HEX);
      }
    }
  });

  it("defines a key class for each slot and for Other", () => {
    const classes = Array.from(
      { length: SERIES_SLOTS },
      (_, index) => `.curviz-key-${index + 1} {`,
    );

    for (const selector of classes) expect(chartsCss).toContain(selector);
    expect(chartsCss).toContain(".curviz-key-other {");
  });
});

describe("seriesSlot", () => {
  it("counts from 1 and is null past the last slot or outside the ranking", () => {
    const ranking = ["a", "b", "c", "d", "e", "f", "g", "h", "i"];
    expect(seriesSlot("a", ranking)).toBe(1);
    expect(seriesSlot("h", ranking)).toBe(SERIES_SLOTS);
    expect(seriesSlot("i", ranking)).toBeNull();
    expect(seriesSlot("z", ranking)).toBeNull();
  });
});

describe("chartColors", () => {
  it("adds to the series palette, and shades with a tint that is not the hover wash", () => {
    const colors = chartColors();
    expect(colors).toMatchObject(seriesColors());
    expect(colors.shade).toBe("rgba(37, 125, 224, 0.10)");
    expect(colors.shade).not.toBe(colors.hover);
  });
});
