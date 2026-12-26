import { describe, expect, it } from "vitest";

import type { Palette } from "./palette";
import {
  CHILD_TILES,
  LABEL_DARK,
  LABEL_LIGHT,
  TOP_TILES,
  TREEMAP_MIN_LABEL_SHARE,
  buildTreemapOption,
  buildTreemapTree,
  childTint,
  contrastRatio,
  excludedNote,
  hasFoldedOther,
  labelColorFor,
  leavesInOther,
  luminance,
  mix,
  neutralFor,
  neutralShades,
  parseHex,
  slotFor,
  tint,
  treemapLabelVisible,
  treemapTooltipHtml,
} from "./treemap";

/** Slots are #000001… so a returned color names the slot it came from. */
const COLORS: Palette = {
  series: ["#000001", "#000002", "#000003", "#000004", "#000005", "#000006", "#000007", "#000008"],
  other: "#999999",
  text: "#eeeeee",
  muted: "#cccccc",
  line: "#dddddd",
  surface: "#ffffff",
};

const label = (_level: number, raw: string): string => raw;
const RANKING = ["EC2", "S3", "RDS"];

function tree(leaves: { keys: string[]; cost: number }[], ranking = RANKING) {
  return buildTreemapTree({ leaves, ranking, colors: COLORS, labelFor: label });
}

describe("color helpers", () => {
  it("parses short and long hex and rejects the rest", () => {
    expect(parseHex("#fff")).toEqual([255, 255, 255]);
    expect(parseHex("#257de0")).toEqual([0x25, 0x7d, 0xe0]);
    expect(parseHex("rgb(1,2,3)")).toBeNull();
  });

  it("computes luminance and contrast like WCAG", () => {
    expect(luminance("#ffffff")).toBeCloseTo(1, 5);
    expect(luminance("#000000")).toBeCloseTo(0, 5);
    expect(contrastRatio("#ffffff", "#000000")).toBeCloseTo(21, 1);
  });

  it("picks white text on dark tiles and dark text on light ones", () => {
    expect(labelColorFor("#1a2027")).toBe(LABEL_LIGHT);
    expect(labelColorFor("#6a4ce2")).toBe(LABEL_LIGHT);
    expect(labelColorFor("#f2a600")).toBe(LABEL_DARK);
    expect(labelColorFor("#ffffff")).toBe(LABEL_DARK);
  });

  it("falls back to dark text for a color it cannot read", () => {
    expect(labelColorFor("var(--x)")).toBe(LABEL_DARK);
  });

  it("gives every palette slot a label that reads at 3:1 or better", () => {
    const slots = [
      "#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647",
      "#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263",
      "#8a8f98", "#96a1ae",
    ];
    for (const slot of slots) {
      expect(contrastRatio(slot, labelColorFor(slot))).toBeGreaterThanOrEqual(3);
    }
  });

  it("tints toward white and leaves a non-hex color alone", () => {
    expect(tint("#000000", 0.5)).toBe("#808080");
    expect(tint("#000000", 0)).toBe("#000000");
    expect(tint("#000000", 2)).toBe("#ffffff");
    expect(tint("red", 0.5)).toBe("red");
  });

  it("steps the child tint up to a cap", () => {
    expect(childTint(0)).toBe(0);
    expect(childTint(1)).toBeGreaterThan(0);
    expect(childTint(50)).toBe(childTint(20));
  });

  it("maps a value to its dataset slot or other", () => {
    expect(slotFor("S3", RANKING)).toBe("2");
    expect(slotFor("nope", RANKING)).toBe("other");
    expect(slotFor("x", ["a", "b", "c", "d", "e", "f", "g", "h", "x"])).toBe("other");
  });
});

describe("treemapLabelVisible", () => {
  it("shows labels at or above the minimum share", () => {
    expect(TREEMAP_MIN_LABEL_SHARE).toBe(0.012);
    expect(treemapLabelVisible(12, 1000)).toBe(true);
    expect(treemapLabelVisible(11.9, 1000)).toBe(false);
    expect(treemapLabelVisible(1000, 1000)).toBe(true);
  });

  it("hides labels for zero, negative or invalid values and totals", () => {
    expect(treemapLabelVisible(0, 1000)).toBe(false);
    expect(treemapLabelVisible(-1, 1000)).toBe(false);
    expect(treemapLabelVisible(10, 0)).toBe(false);
    expect(treemapLabelVisible(10, -100)).toBe(false);
    expect(treemapLabelVisible(Number.NaN, 1000)).toBe(false);
    expect(treemapLabelVisible(Number.POSITIVE_INFINITY, 1000)).toBe(false);
    expect(treemapLabelVisible(10, Number.POSITIVE_INFINITY)).toBe(false);
  });
});

describe("buildTreemapTree", () => {
  it("groups two levels, largest first, and sums the total", () => {
    const result = tree([
      { keys: ["S3", "Storage"], cost: 30 },
      { keys: ["EC2", "BoxUsage"], cost: 60 },
      { keys: ["EC2", "EBS"], cost: 40 },
    ]);

    expect(result.nodes.map((node) => node.name)).toEqual(["EC2", "S3"]);
    expect(result.nodes[0].value).toBe(100);
    expect(result.nodes[0].children?.map((child) => child.name)).toEqual(["BoxUsage", "EBS"]);
    expect(result.nodes[0].children?.[0].path).toEqual(["EC2", "BoxUsage"]);
    expect(result.total).toBe(130);
    expect(result.excluded).toEqual([]);
  });

  it("builds flat tiles for one level", () => {
    const result = tree([
      { keys: ["EC2"], cost: 5 },
      { keys: ["S3"], cost: 7 },
    ]);

    expect(result.nodes.map((node) => node.name)).toEqual(["S3", "EC2"]);
    expect(result.nodes[0].children).toBeUndefined();
  });

  it("adds rows with the same keys", () => {
    const result = tree([
      { keys: ["EC2", "a"], cost: 1 },
      { keys: ["EC2", "a"], cost: 2 },
    ]);

    expect(result.nodes[0].children).toHaveLength(1);
    expect(result.nodes[0].children?.[0].value).toBe(3);
  });

  it("excludes non-positive leaves and lists them, most negative first", () => {
    const result = tree([
      { keys: ["EC2", "a"], cost: 10 },
      { keys: ["Credit", "x"], cost: -3 },
      { keys: ["EC2", "b"], cost: -8 },
      { keys: ["EC2", "z"], cost: 0 },
    ]);

    expect(result.nodes.map((node) => node.name)).toEqual(["EC2"]);
    expect(result.nodes[0].value).toBe(10);
    expect(result.nodes[0].children).toHaveLength(1);
    expect(result.total).toBe(10);
    expect(result.excluded.map((leaf) => leaf.path.join("/"))).toEqual(["EC2/b", "Credit/x", "EC2/z"]);
  });

  it("drops a top-level value whose positive spend is nil from the tiles", () => {
    const result = tree([{ keys: ["Credit", "x"], cost: -3 }]);

    expect(result.nodes).toEqual([]);
    expect(result.total).toBe(0);
  });

  it("folds top-level tiles past eight into one gray Other that cannot be drilled", () => {
    const leaves = Array.from({ length: 11 }, (_, index) => ({
      keys: [`svc${String(index).padStart(2, "0")}`],
      cost: 100 - index,
    }));
    const result = tree(leaves, []);

    expect(result.nodes).toHaveLength(TOP_TILES + 1);
    const other = result.nodes[TOP_TILES];
    expect(other.name).toBe("Other");
    expect(other.value).toBe(92 + 91 + 90);
    expect(other.drill).toBeNull();
    expect(other.itemStyle.color).toBe(COLORS.other);
    expect(other.slot).toBe("other");
  });

  it("folds children past twelve into Other inside the parent", () => {
    const leaves = Array.from({ length: 15 }, (_, index) => ({
      keys: ["EC2", `t${String(index).padStart(2, "0")}`],
      cost: 100 - index,
    }));
    const children = tree(leaves).nodes[0].children ?? [];

    expect(children).toHaveLength(CHILD_TILES + 1);
    expect(children[CHILD_TILES].name).toBe("Other");
    expect(children[CHILD_TILES].value).toBe(88 + 87 + 86);
    expect(children[CHILD_TILES].drill).toBe("EC2");
    expect(children[CHILD_TILES].itemStyle.color).toBe(COLORS.other);
  });

  it("colors a top-level tile by its dataset slot, not its rank in the view", () => {
    // S3 is second in the dataset ranking; filtered to S3 alone it still wears slot 2.
    const result = tree([{ keys: ["S3", "a"], cost: 5 }]);

    expect(result.nodes[0].itemStyle.color).toBe("#000002");
    expect(result.nodes[0].slot).toBe("2");
  });

  it("gives a named entity past the slots an outlined neutral, not Other's gray", () => {
    const [flat] = tree([{ keys: ["Unranked"], cost: 5 }]).nodes;
    expect(flat.itemStyle.color).toBe(neutralFor("Unranked", RANKING, COLORS));
    expect(flat.itemStyle.color).not.toBe(COLORS.other);
    expect(flat.itemStyle).toMatchObject({ borderColor: COLORS.other, borderWidth: 1 });

    // With children, the outline goes on them: a parent's border would paint its header.
    const [parent] = tree([{ keys: ["Unranked", "a"], cost: 5 }]).nodes;
    expect(parent.itemStyle.borderWidth).toBeUndefined();
    expect(parent.children?.[0].itemStyle.borderWidth).toBe(1);
  });

  it("keeps an unslotted entity's color when the view around it changes", () => {
    const ranking = Array.from({ length: 20 }, (_, index) => `v${index}`);
    const alone = tree([{ keys: ["v13"], cost: 1 }], ranking).nodes[0];
    const among = tree(
      ranking.slice(9, 15).map((raw, index) => ({ keys: [raw], cost: 10 - index })),
      ranking,
    ).nodes.find((tile) => tile.drill === "v13");

    expect(among?.itemStyle.color).toBe(alone.itemStyle.color);
  });

  it("tints children toward white, the biggest keeping the parent color", () => {
    const children =
      tree([
        { keys: ["EC2", "a"], cost: 9 },
        { keys: ["EC2", "b"], cost: 5 },
      ]).nodes[0].children ?? [];

    expect(children[0].itemStyle.color).toBe("#000001");
    expect(children[1].itemStyle.color).toBe(tint("#000001", childTint(1)));
  });

  it("chooses each label color from its own tile", () => {
    const nodes = tree([{ keys: ["EC2"], cost: 5 }]).nodes;

    expect(nodes[0].label.color).toBe(labelColorFor(nodes[0].itemStyle.color));
    // The header over children sits on the page, so it wears the page text color.
    expect(nodes[0].upperLabel.color).toBe(COLORS.text);
  });

  it("hides labels and headers of tiles too small to fit them", () => {
    const result = tree([
      { keys: ["EC2", "big"], cost: 995 },
      { keys: ["EC2", "tiny"], cost: 5 },
    ]);
    const children = result.nodes[0].children ?? [];

    expect(children[0].name).toBe("big");
    expect(children[0].label.show).toBe(true);
    expect(children[0].upperLabel.show).toBe(true);
    expect(children[1].name).toBe("tiny");
    expect(children[1].label.show).toBe(false);
    expect(children[1].upperLabel.show).toBe(false);
    expect(result.nodes[0].label.show).toBe(true);
  });

  it("uses the label function per level and keeps raw values for drilling", () => {
    const result = buildTreemapTree({
      leaves: [{ keys: ["123", "us-east-1"], cost: 5 }],
      ranking: ["123"],
      colors: COLORS,
      labelFor: (level, raw) => (level === 0 ? `Prod (${raw})` : raw),
    });

    expect(result.nodes[0].name).toBe("Prod (123)");
    expect(result.nodes[0].drill).toBe("123");
    expect(result.nodes[0].children?.[0].path).toEqual(["Prod (123)", "us-east-1"]);
  });
});

describe("neutralShades", () => {
  const LIGHT: Palette = {
    series: ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"],
    other: "#8a8f98",
    text: "#1d232b",
    muted: "#68717d",
    line: "#dfe3e8",
    surface: "#ffffff",
  };
  const DARK: Palette = {
    series: ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"],
    other: "#96a1ae",
    text: "#e6ecf2",
    muted: "#9aa5b2",
    line: "#2d3641",
    surface: "#1a2027",
  };

  it.each([["light", LIGHT], ["dark", DARK]])("are distinct and readable in %s mode", (_, colors) => {
    const shades = neutralShades(colors);
    expect(new Set([...shades, colors.other, ...colors.series]).size).toBe(shades.length + 9);
    expect(contrastRatio(colors.other, labelColorFor(colors.other))).toBeGreaterThanOrEqual(4.5);
    for (const shade of shades) {
      expect(contrastRatio(shade, colors.other)).toBeGreaterThanOrEqual(1.4);
      for (let child = 0; child < CHILD_TILES; child += 1) {
        const fill = mix(shade, colors.surface, childTint(child));
        expect(contrastRatio(fill, labelColorFor(fill))).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("gives eight consecutive ranks eight different neutrals", () => {
    const ranking = Array.from({ length: 30 }, (_, index) => `v${index}`);
    const fills = ranking.slice(8, 16).map((raw) => neutralFor(raw, ranking, LIGHT));

    expect(new Set(fills).size).toBe(8);
  });
});

describe("leavesInOther", () => {
  // 20 values worth 100, 99, … with a credit on the last, and one value that is only a credit.
  const leaves = [
    ...Array.from({ length: 20 }, (_, index) => ({
      keys: [`v${String(index).padStart(2, "0")}`, "a"],
      cost: 100 - index,
    })),
    { keys: ["v19", "credit"], cost: -5 },
    { keys: ["Credit", "x"], cost: -50 },
  ];

  it("opens to the next eight values and a further Other that adds up to the tile", () => {
    const top = tree(leaves, []);
    const first = tree(leavesInOther(leaves, label, 1), []);
    const second = tree(leavesInOther(leaves, label, 2), []);

    expect(first.nodes.map((tile) => tile.name)).toEqual([
      "v08", "v09", "v10", "v11", "v12", "v13", "v14", "v15", "Other",
    ]);
    expect(first.total).toBe(top.nodes[TOP_TILES].value);
    expect(second.nodes.map((tile) => tile.name)).toEqual(["v16", "v17", "v18", "v19"]);
    expect(second.total).toBe(first.nodes[TOP_TILES].value);
    expect(second.nodes[0].drill).toBe("v16");
    expect([top, first, second].map((step) => hasFoldedOther(step.nodes))).toEqual([true, true, false]);
  });

  it("keeps the credits of the values inside and drops values that are only credits", () => {
    expect(leavesInOther(leaves, label, 2).filter((leaf) => leaf.cost < 0)).toEqual([
      { keys: ["v19", "credit"], cost: -5 },
    ]);
  });

  it("is every leaf while Other is closed", () => {
    expect(leavesInOther(leaves, label, 0)).toEqual(leaves);
  });

  it("does not take a value really named Other for the folded tile", () => {
    const { nodes } = tree([{ keys: ["Other"], cost: 5 }]);

    expect(nodes[0].drill).toBe("Other");
    expect(hasFoldedOther(nodes)).toBe(false);
  });
});

describe("treemapTooltipHtml", () => {
  const node = {
    name: "BoxUsage",
    value: 25,
    data: { name: "BoxUsage", value: 25, path: ["EC2", "BoxUsage"], slot: "1" },
  };

  it("shows the path, the value, the name and the share of the total", () => {
    const html = treemapTooltipHtml(node, { currency: "USD", total: 100 });

    expect(html).toContain("EC2 › BoxUsage</div>");
    expect(html).toContain("curviz-key-1");
    expect(html).toContain('<span class="curviz-tooltip-value">$25</span>');
    expect(html).toContain('<span class="curviz-tooltip-name">BoxUsage</span>');
    expect(html).toContain('<span class="curviz-tooltip-share">25%</span>');
  });

  it("escapes names and falls back to the param name", () => {
    const html = treemapTooltipHtml(
      { name: "<b>x</b>", value: 1 },
      { currency: "USD", total: 0 },
    );

    expect(html).toContain("&lt;b&gt;x&lt;/b&gt;");
    expect(html).not.toContain("<b>");
    expect(html).not.toContain("curviz-tooltip-share");
  });

  it("copes with a missing param and gives the unnamed root no tooltip", () => {
    expect(() => treemapTooltipHtml(undefined, { total: 1 })).not.toThrow();
    expect(treemapTooltipHtml({ value: 9 }, { total: 9 })).toBe("");
  });
});

describe("buildTreemapOption", () => {
  const nodes = tree([{ keys: ["EC2", "a"], cost: 5 }]).nodes;
  const option = buildTreemapOption({ nodes, total: 5, colors: COLORS, currency: "USD" }) as {
    animation: boolean;
    tooltip: { trigger: string; formatter: (params: unknown) => string };
    series: Record<string, unknown>[];
  };
  const series = option.series[0] as {
    type: string;
    roam: boolean;
    nodeClick: boolean;
    breadcrumb: { show: boolean };
    data: unknown;
    label: { formatter: (params: unknown) => string };
    levels: { upperLabel: { formatter: (params: unknown) => string } }[];
    itemStyle: { borderColor: string };
  };

  it("is a treemap with ECharts' own drilling switched off", () => {
    expect(series.type).toBe("treemap");
    expect(series.roam).toBe(false);
    expect(series.nodeClick).toBe(false);
    expect(series.breadcrumb.show).toBe(false);
    expect(option.animation).toBe(false);
  });

  it("separates tiles with the surface color", () => {
    expect(series.itemStyle.borderColor).toBe(COLORS.surface);
  });

  it("hands over the tile tree and an item tooltip", () => {
    expect(series.data).toBe(nodes);
    expect(option.tooltip.trigger).toBe("item");
    expect(option.tooltip.formatter(nodes[0])).toContain("$5<");
  });

  it("carries per-node label visibility settings in the series data", () => {
    const mixed = tree([
      { keys: ["EC2", "big"], cost: 995 },
      { keys: ["EC2", "tiny"], cost: 5 },
    ]).nodes;
    const built = buildTreemapOption({
      nodes: mixed,
      total: 1000,
      colors: COLORS,
      currency: "USD",
    }) as { series: { data: typeof mixed }[] };
    const data = built.series[0].data;
    const children = data[0].children ?? [];

    expect(children[0].label.show).toBe(true);
    expect(children[0].upperLabel.show).toBe(true);
    expect(children[1].label.show).toBe(false);
    expect(children[1].upperLabel.show).toBe(false);
  });

  it("labels a tile with its name over the compact value", () => {
    expect(series.label.formatter({ name: "EC2", value: 1234 })).toBe("EC2\n$1.23K");
    expect(series.levels[1].upperLabel.formatter({ name: "EC2", value: 1234 })).toBe("EC2  $1.23K");
    expect(series.label.formatter({ name: "EC2", value: 1_500_000 })).toMatch(/^EC2\n\$1\.5/);
  });

  it("hides formatter output for tiles below the minimum share", () => {
    const hidden = buildTreemapOption({
      nodes: tree([{ keys: ["EC2", "tiny"], cost: 1 }]).nodes,
      total: 1000,
      colors: COLORS,
      currency: "USD",
    }) as {
      series: {
        label: { formatter: (params: unknown) => string };
        levels: { upperLabel: { formatter: (params: unknown) => string } }[];
      }[];
    };
    const hiddenSeries = hidden.series[0];

    expect(hiddenSeries.label.formatter({ name: "EC2", value: 500 })).toBe("EC2\n$500");
    expect(hiddenSeries.levels[1].upperLabel.formatter({ name: "EC2", value: 500 })).toBe("EC2  $500");
    expect(hiddenSeries.label.formatter({ name: "Tiny", value: 1 })).toBe("");
    expect(hiddenSeries.levels[1].upperLabel.formatter({ name: "Tiny", value: 1 })).toBe("");
  });
});

describe("excludedNote", () => {
  it("is null without exclusions", () => {
    expect(excludedNote([])).toBeNull();
  });

  it("names the biggest negatives and counts the rest", () => {
    const excluded = Array.from({ length: 7 }, (_, index) => ({
      path: ["Credit", `c${index}`],
      cost: -(10 - index),
    }));
    const note = excludedNote(excluded, "USD") ?? "";

    expect(note).toContain("Credit › c0 -$10");
    expect(note).toContain("and 4 more");
    expect(note).toContain("Tiles and their totals leave out");
    expect(note).toContain("The table includes them.");
    expect(note).not.toContain("c5");
  });
});
