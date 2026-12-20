import { describe, expect, it } from "vitest";

import type { Meta } from "../data/source";
import {
  BLOCK_KINDS,
  createBlock,
  createFromTemplate,
  defaultReportView,
  normalizeView,
  type Block,
  type Env,
  type Report,
} from "./model";
import {
  DEFAULT_BLOCK_TITLES,
  blockTitle,
  formatGeneratedUtc,
  notesParagraphs,
  reportBlockState,
  reportScopeSummary,
  tagCoverageKey,
  withBlockSettings,
  withBlockTitle,
} from "./view";

function makeEnv(): Env {
  let n = 0;
  return { now: () => "2026-12-14T10:00:00.000Z", newId: () => `id${++n}` };
}

const meta: Meta = {
  currency: "USD",
  files: 1,
  warnings: [],
  tag_keys: ["team", "env"],
  measures: ["net", "net_amortized"],
  date_min: "2026-01-01",
  date_max: "2026-12-31",
  account_names: { "111122223333": "Prod" },
};

function reportWith(blocks: Block[]): Report {
  return {
    id: "r1",
    name: "Report",
    created: "2026-12-01T00:00:00.000Z",
    updated: "2026-12-01T00:00:00.000Z",
    view: normalizeView({
      range: { from: "2026-07-01", to: "2026-09-30" },
      measure: "net",
      filters: [{ key: "service", op: "in", values: ["AmazonS3", "AmazonEC2"] }],
      includeCredits: false,
      includeMarketplace: false,
    }),
    blocks,
    notes: "",
  };
}

describe("formatGeneratedUtc", () => {
  it("formats UTC with minutes and zero padding", () => {
    expect(formatGeneratedUtc(new Date(Date.UTC(2026, 11, 14, 12, 34, 56)))).toBe(
      "2026-12-14 12:34 UTC",
    );
    expect(formatGeneratedUtc(new Date(Date.UTC(2026, 0, 5, 3, 4)))).toBe(
      "2026-01-05 03:04 UTC",
    );
  });

  it("is independent of the local timezone fields", () => {
    const date = new Date("2026-12-31T23:59:00Z");
    expect(formatGeneratedUtc(date)).toBe("2026-12-31 23:59 UTC");
  });

  it("returns an empty string for an invalid date", () => {
    expect(formatGeneratedUtc(new Date("not a date"))).toBe("");
  });
});

describe("notesParagraphs", () => {
  it("splits blank-line-separated paragraphs and trims them", () => {
    expect(notesParagraphs("  One line\nsecond line\n\n  Second paragraph  \n\n\n")).toEqual([
      "One line\nsecond line",
      "Second paragraph",
    ]);
  });

  it("normalises CRLF and drops empty notes", () => {
    expect(notesParagraphs("First\r\n\r\nSecond\r\nline")).toEqual(["First", "Second\nline"]);
    expect(notesParagraphs("   \n\n  ")).toEqual([]);
    expect(notesParagraphs("")).toEqual([]);
  });

  it("does not split a single newline into a new paragraph", () => {
    expect(notesParagraphs("a\nb")).toEqual(["a\nb"]);
  });
});

describe("blockTitle", () => {
  it("uses a trimmed custom title and falls back to each kind's default", () => {
    expect(blockTitle({ kind: "movers", title: "  Q3 changes  " })).toBe("Q3 changes");
    expect(blockTitle({ kind: "movers", title: "   " })).toBe("Biggest movers");
    for (const kind of BLOCK_KINDS) {
      expect(blockTitle({ kind })).toBe(DEFAULT_BLOCK_TITLES[kind]);
      expect(DEFAULT_BLOCK_TITLES[kind].length).toBeGreaterThan(0);
    }
  });
});

describe("reportBlockState", () => {
  it("applies the saved report view and defaults tab-local state", () => {
    const block = createBlock("top_services", makeEnv());
    const state = reportBlockState(reportWith([block]), block);
    expect(state.tab).toBe("reports");
    expect(state.range).toEqual({ from: "2026-07-01", to: "2026-09-30" });
    expect(state.measure).toBe("net");
    expect(state.filters).toEqual([
      { key: "service", op: "in", values: ["AmazonEC2", "AmazonS3"] },
    ]);
    expect(state.includeCredits).toBe(false);
    expect(state.includeMarketplace).toBe(false);
    expect(state.explorer).toEqual({ groupBy: [], granularity: "auto", chart: "bar" });
    expect(state.breakdown).toEqual({ levels: [], path: [] });
  });

  it("maps an explorer chart block's settings into tab-local state", () => {
    const block = createBlock(
      "explorer_chart",
      makeEnv(),
      { groupBy: ["account", "service"], granularity: "week", chart: "line" },
    );
    const state = reportBlockState(reportWith([block]), block);
    expect(state.explorer).toEqual({
      groupBy: ["account", "service"],
      granularity: "week",
      chart: "line",
    });
  });

  it("maps a pivot table block's group by and granularity into explorer state", () => {
    const block = createBlock("pivot_table", makeEnv(), {
      groupBy: ["region"],
      granularity: "month",
    });
    const state = reportBlockState(reportWith([block]), block);
    expect(state.explorer).toEqual({ groupBy: ["region"], granularity: "month", chart: "bar" });
  });

  it("maps a treemap block's levels into breakdown state with an empty path", () => {
    const block = createBlock("treemap", makeEnv(), { levels: ["account", "service"] });
    const state = reportBlockState(reportWith([block]), block);
    expect(state.breakdown).toEqual({ levels: ["account", "service"], path: [] });
  });

  it("does not share arrays with the report or block", () => {
    const block = createBlock("explorer_chart", makeEnv(), { groupBy: ["service"] });
    const report = reportWith([block]);
    const state = reportBlockState(report, block);
    state.filters[0].values.push("S3");
    state.explorer.groupBy.push("region");
    block.settings.groupBy.push("account");
    expect(report.view.filters[0].values).toEqual(["AmazonEC2", "AmazonS3"]);
    expect(block.settings.groupBy).toEqual(["service", "account"]);
  });
});

describe("report scope and helpers", () => {
  it("summarises the report's saved measure, range, filters and toggles", () => {
    const report = reportWith([]);
    const summary = reportScopeSummary(report, meta);
    expect(summary).toContain("Net cost");
    expect(summary).toContain("Jul 1 – Sep 30, 2026");
    expect(summary).toContain("service: EC2, S3");
    expect(summary).toContain("Credits excluded");
    expect(summary).toContain("Marketplace spend excluded");
  });

  it("uses the saved tag key when valid else the first tag key", () => {
    expect(tagCoverageKey(meta, { tagKey: "env" })).toBe("env");
    expect(tagCoverageKey(meta, { tagKey: "missing" })).toBe("team");
    expect(tagCoverageKey(meta, { tagKey: null })).toBe("team");
    expect(tagCoverageKey({ tag_keys: [] }, { tagKey: "env" })).toBeNull();
  });

  it("patches and normalises block settings and clears an empty title", () => {
    const chart = createBlock("explorer_chart", makeEnv());
    const patched = withBlockSettings(chart, { groupBy: ["service", "service", "account"], chart: "pie" });
    expect(patched.settings).toEqual({
      groupBy: ["service", "account"],
      granularity: "auto",
      chart: "bar",
    });
    const titled = withBlockTitle(chart, "Spend over time");
    expect(titled.title).toBe("Spend over time");
    expect(withBlockTitle(titled, "").title).toBeUndefined();
  });

  it("round-trips a template with the report view helper", () => {
    const report = createFromTemplate("monthly", defaultReportView(), makeEnv())!;
    for (const block of report.blocks) {
      const state = reportBlockState(report, block);
      expect(state.tab).toBe("reports");
      expect(state.range).toEqual(report.view.range);
    }
  });
});
