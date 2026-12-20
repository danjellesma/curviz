import { describe, expect, it } from "vitest";

import { decodeState } from "../state/url";
import type { Meta } from "../data/source";
import {
  BLOCK_KINDS,
  LEGACY_REPORTS_STORAGE_KEY,
  LEGACY_REPORT_FILE_FORMAT,
  LIMITS,
  REPORTS_STORAGE_KEY,
  REPORT_SCHEMA_VERSION,
  TEMPLATES,
  applyReportView,
  createBlock,
  createFromTemplate,
  createReport,
  defaultReportView,
  exportFilename,
  exportReport,
  importReport,
  loadReports,
  moveBlock,
  normalizeSettings,
  normalizeView,
  parseStoredReports,
  removeBlock,
  reportViewSearch,
  saveReports,
  serializeStoredReports,
  upsertReport,
  deleteReport,
  viewFromState,
  type Block,
  type Env,
  type StorageLike,
} from "./model";
import { defaultState } from "../state/url";

function makeEnv(): Env {
  let n = 0;
  return { now: () => "2026-12-14T10:00:00.000Z", newId: () => `id${++n}` };
}

function memoryStorage(initial?: string): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  if (initial !== undefined) data.set(REPORTS_STORAGE_KEY, initial);
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
  };
}

const meta: Meta = {
  currency: "USD",
  files: 1,
  warnings: [],
  tag_keys: [],
  measures: ["net", "net_amortized"],
  date_min: "2026-01-01",
  date_max: "2026-12-31",
};

describe("templates", () => {
  it("has the three templates with the planned blocks", () => {
    expect(TEMPLATES.map((t) => t.name)).toEqual([
      "Monthly cost report",
      "Tagging review",
      "Commitments review",
    ]);
    const monthly = createFromTemplate("monthly", undefined, makeEnv());
    expect(monthly?.blocks.map((b) => b.kind)).toEqual([
      "kpis",
      "monthly_trend",
      "top_services",
      "top_accounts",
      "movers",
    ]);
    expect(new Set(monthly?.blocks.map((b) => b.id)).size).toBe(5);
  });

  it("builds every template into a report that survives a round trip", () => {
    for (const template of TEMPLATES) {
      const report = createFromTemplate(template.id, undefined, makeEnv());
      expect(report).toBeDefined();
      const imported = importReport(exportReport(report!), makeEnv());
      expect(imported.ok && imported.value.report.blocks.map((b) => [b.kind, b.settings])).toEqual(
        report!.blocks.map((b) => [b.kind, b.settings]),
      );
    }
  });

  it("returns undefined for an unknown template and uses the given view", () => {
    expect(createFromTemplate("nope")).toBeUndefined();
    const view = { ...defaultReportView(), measure: "net" };
    expect(createFromTemplate("tagging", view, makeEnv())?.view.measure).toBe("net");
  });
});

describe("settings", () => {
  it("gives every kind valid defaults", () => {
    for (const kind of BLOCK_KINDS) {
      const block = createBlock(kind, makeEnv());
      expect(normalizeSettings(kind, block.settings)).toEqual(block.settings);
    }
  });

  it("falls back per field for junk", () => {
    expect(
      normalizeSettings("explorer_chart", {
        groupBy: ["service", "", 3, "service", "account", "region"],
        granularity: "hour",
        chart: "pie",
      }),
    ).toEqual({ groupBy: ["service", "account"], granularity: "auto", chart: "bar" });
    expect(normalizeSettings("movers", { dimension: 4, comparison: "year" })).toEqual({
      dimension: "service",
      comparison: "year",
    });
    expect(normalizeSettings("treemap", { levels: ["a", "b", "c", "d"] })).toEqual({
      levels: ["a", "b", "c"],
    });
    expect(normalizeSettings("tags_coverage", "x")).toEqual({ tagKey: null });
    expect(normalizeSettings("kpis", { whatever: 1 })).toEqual({});
  });
});

describe("view", () => {
  it("takes only the global part of a ViewState and lays it back", () => {
    const state = {
      ...defaultState(meta),
      tab: "explorer" as const,
      measure: "net",
      filters: [{ key: "service", op: "in" as const, values: ["S3"] }],
      includeCredits: false,
      explorer: { groupBy: ["region"], granularity: "week" as const, chart: "line" as const },
    };
    const view = viewFromState(state);
    expect(Object.keys(view).sort()).toEqual(
      ["filters", "includeCredits", "includeMarketplace", "measure", "range"].sort(),
    );
    const applied = applyReportView(defaultState(meta), view);
    expect(applied.measure).toBe("net");
    expect(applied.includeCredits).toBe(false);
    expect(applied.filters).toEqual(state.filters);
    expect(applied.explorer).toEqual(defaultState(meta).explorer);
    expect(applied.tab).toBe("overview");
  });

  it("does not share arrays with the source state", () => {
    const state = defaultState(meta);
    state.filters = [{ key: "service", op: "in", values: ["S3"] }];
    const view = viewFromState(state);
    view.filters[0].values.push("EC2");
    expect(state.filters[0].values).toEqual(["S3"]);
  });

  it("writes the view with the URL codec so it decodes back", () => {
    const view = normalizeView({
      range: { from: "2026-01-01", to: "2026-03-31" },
      measure: "net",
      filters: [{ key: "tag:team", op: "not_in", values: ["b,x", "a~y"] }],
      includeCredits: false,
    });
    const search = reportViewSearch(view);
    const state = decodeState(search, meta);
    expect(viewFromState(state)).toEqual({
      ...view,
      measure: "net",
      filters: [{ key: "tag:team", op: "not_in", values: ["a~y", "b,x"] }],
    });
  });

  it("normalizes junk to defaults", () => {
    expect(normalizeView(null)).toEqual(defaultReportView());
    expect(normalizeView({ range: { from: "2026-02-30", to: "2026-03-01" } }).range).toEqual({
      preset: "last_3m",
    });
    expect(normalizeView({ range: { from: "2026-03-02", to: "2026-03-01" } }).range).toEqual({
      preset: "last_3m",
    });
    expect(normalizeView({ range: { preset: "last_6m" } }).range).toEqual({ preset: "last_6m" });
    expect(normalizeView({ range: { preset: "never" } }).range).toEqual({ preset: "last_3m" });
    const filters = normalizeView({
      filters: [
        { key: "service", op: "in", values: ["b", "a", "a", "", 3] },
        { key: "x", op: "like", values: ["a"] },
        { key: "y", op: "in", values: [] },
        "junk",
      ],
    }).filters;
    expect(filters).toEqual([{ key: "service", op: "in", values: ["a", "b"] }]);
  });
});

describe("edits", () => {
  const env = makeEnv();
  const blocks: Block[] = [createBlock("kpis", env), createBlock("movers", env), createBlock("treemap", env)];

  it("moves blocks and stops at the ends", () => {
    expect(moveBlock(blocks, 1, -1).map((b) => b.kind)).toEqual(["movers", "kpis", "treemap"]);
    expect(moveBlock(blocks, 0, -1).map((b) => b.kind)).toEqual(["kpis", "movers", "treemap"]);
    expect(moveBlock(blocks, 2, 1).map((b) => b.kind)).toEqual(["kpis", "movers", "treemap"]);
    expect(moveBlock(blocks, 9, 1)).toHaveLength(3);
  });

  it("removes a block and upserts and deletes reports", () => {
    expect(removeBlock(blocks, blocks[1].id).map((b) => b.kind)).toEqual(["kpis", "treemap"]);
    const a = createReport("A", undefined, env);
    const b = createReport("B", undefined, env);
    const list = upsertReport(upsertReport([], a), b);
    expect(upsertReport(list, { ...a, name: "A2" }).map((r) => r.name)).toEqual(["A2", "B"]);
    expect(deleteReport(list, a.id)).toEqual([b]);
  });
});

describe("storage", () => {
  it("round-trips through a storage object", () => {
    const storage = memoryStorage();
    const report = createFromTemplate("monthly", undefined, makeEnv())!;
    expect(saveReports(storage, [report])).toBeNull();
    expect(loadReports(storage, makeEnv())).toEqual({ reports: [report], warning: null });
  });

  it("moves reports saved under the pre-rename key to the new key once", () => {
    expect(LEGACY_REPORTS_STORAGE_KEY).toBe("curview-reports-v1");
    const report = createFromTemplate("monthly", undefined, makeEnv())!;
    const old = serializeStoredReports([report]);
    const storage = memoryStorage();
    storage.data.set(LEGACY_REPORTS_STORAGE_KEY, old);
    expect(loadReports(storage, makeEnv())).toEqual({ reports: [report], warning: null });
    expect(storage.data.get(REPORTS_STORAGE_KEY)).toBe(old);

    // Once the new key has reports, the old key is not read again.
    expect(saveReports(storage, [])).toBeNull();
    expect(loadReports(storage, makeEnv()).reports).toEqual([]);
  });

  it("reads missing storage, a null storage and a throwing storage as empty", () => {
    expect(loadReports(memoryStorage())).toEqual({ reports: [], warning: null });
    expect(loadReports(null)).toEqual({ reports: [], warning: null });
    const broken: StorageLike = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("full");
      },
    };
    expect(loadReports(broken).reports).toEqual([]);
    expect(loadReports(broken).warning).toMatch(/unavailable/);
    expect(saveReports(broken, [])).toMatch(/full or blocked/);
    expect(saveReports(null, [])).toMatch(/unavailable/);
  });

  it("ignores bad JSON, a wrong version, a wrong shape and oversize text", () => {
    for (const text of [
      "{not json",
      JSON.stringify({ version: 2, reports: [] }),
      JSON.stringify({ reports: [] }),
      JSON.stringify([1, 2]),
      "x".repeat(LIMITS.maxJsonLength + 1),
    ]) {
      const loaded = parseStoredReports(text, makeEnv());
      expect(loaded.reports).toEqual([]);
      expect(loaded.warning).toMatch(/ignored/);
    }
  });

  it("drops unknown block kinds and nameless or duplicate reports, and says so", () => {
    const good = createFromTemplate("monthly", undefined, makeEnv())!;
    const text = JSON.stringify({
      version: REPORT_SCHEMA_VERSION,
      reports: [
        {
          ...good,
          blocks: [...good.blocks, { id: "z", kind: "hologram", settings: {} }, 7, null],
        },
        { id: "x" },
        "junk",
        good,
      ],
    });
    const loaded = parseStoredReports(text, makeEnv());
    expect(loaded.reports).toHaveLength(1);
    expect(loaded.reports[0].blocks).toHaveLength(5);
    expect(loaded.warning).toMatch(/3 report\(s\), 3 block\(s\)/);
  });

  it("silently ignores a removed legacy block kind in stored reports", () => {
    const text = JSON.stringify({
      version: REPORT_SCHEMA_VERSION,
      reports: [
        {
          id: "r",
          name: "Old report",
          blocks: [
            { id: "a", kind: "kpis", settings: {} },
            { id: "b", kind: "anomalies", settings: {} },
          ],
        },
      ],
    });
    const loaded = parseStoredReports(text, makeEnv());
    expect(loaded.reports).toHaveLength(1);
    expect(loaded.reports[0].blocks.map((b) => b.kind)).toEqual(["kpis"]);
    expect(loaded.warning).toBeNull();
  });

  it("makes duplicate block ids unique and caps block count", () => {
    const blocks = Array.from({ length: LIMITS.maxBlocks + 5 }, () => ({ id: "same", kind: "kpis" }));
    const loaded = parseStoredReports(
      JSON.stringify({ version: 1, reports: [{ id: "r", name: "R", blocks }] }),
      makeEnv(),
    );
    const parsed = loaded.reports[0].blocks;
    expect(parsed).toHaveLength(LIMITS.maxBlocks);
    expect(new Set(parsed.map((b) => b.id)).size).toBe(LIMITS.maxBlocks);
    expect(loaded.warning).toMatch(/5 block/);
  });

  it("truncates notes and repairs invalid timestamps", () => {
    const loaded = parseStoredReports(
      JSON.stringify({
        version: 1,
        reports: [{ id: "r", name: "R", created: "yesterday", notes: "n".repeat(LIMITS.maxNotesLength + 10) }],
      }),
      makeEnv(),
    );
    expect(loaded.reports[0].notes).toHaveLength(LIMITS.maxNotesLength);
    expect(loaded.reports[0].created).toBe("2026-12-14T10:00:00.000Z");
  });
});

describe("import and export", () => {
  it("exports the definition without ids or data", () => {
    const report = createFromTemplate("tagging", undefined, makeEnv())!;
    const text = exportReport(report);
    const doc = JSON.parse(text);
    expect(doc.format).toBe("curviz-report");
    expect(doc.version).toBe(1);
    expect(text).not.toContain(report.id);
    expect(text).not.toContain(report.blocks[0].id);
    expect(doc.report.blocks.map((b: { kind: string }) => b.kind)).toEqual(
      report.blocks.map((b) => b.kind),
    );
  });

  it("still imports files exported before the rename", () => {
    expect(LEGACY_REPORT_FILE_FORMAT).toBe("curview-report");
    const report = createFromTemplate("monthly", undefined, makeEnv())!;
    const doc = { ...JSON.parse(exportReport(report)), format: LEGACY_REPORT_FILE_FORMAT };
    const result = importReport(JSON.stringify(doc), makeEnv());
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.report.name).toBe(report.name);
  });

  it("imports with a fresh id and fresh timestamps", () => {
    const env = makeEnv();
    const original = createFromTemplate("monthly", undefined, env)!;
    original.created = "2020-01-01T00:00:00.000Z";
    const result = importReport(exportReport(original), makeEnv());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { report } = result.value;
    expect(report.id).not.toBe(original.id);
    expect(report.created).toBe("2026-12-14T10:00:00.000Z");
    expect(report.name).toBe(original.name);
  });

  it("rejects bad input with a message and never throws", () => {
    const cases: Array<[string, RegExp]> = [
      ["nope", /not valid JSON/],
      ["[]", /not a curviz report/],
      [JSON.stringify({ format: "other" }), /not a curviz report/],
      [JSON.stringify({ format: "curviz-report", version: 9, report: {} }), /version 9/],
      [JSON.stringify({ format: "curviz-report", report: {} }), /no schema version/],
      [JSON.stringify({ format: "curviz-report", version: 1, report: {} }), /no name/],
      [JSON.stringify({ format: "curviz-report", version: 1 }), /no name/],
      ["x".repeat(LIMITS.maxJsonLength + 1), /too large/],
    ];
    for (const [text, pattern] of cases) {
      const result = importReport(text, makeEnv());
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toMatch(pattern);
    }
    expect(importReport(undefined as unknown as string).ok).toBe(false);
  });

  it("drops unknown block kinds on import and reports the count", () => {
    const result = importReport(
      JSON.stringify({
        format: "curviz-report",
        version: 1,
        report: { name: "R", blocks: [{ kind: "kpis" }, { kind: "bogus" }] },
      }),
      makeEnv(),
    );
    expect(result.ok && result.value.report.blocks.map((b) => b.kind)).toEqual(["kpis"]);
    expect(result.ok && result.value.notes.droppedBlocks).toBe(1);
  });

  it("silently drops a removed legacy block kind on import", () => {
    const result = importReport(
      JSON.stringify({
        format: "curviz-report",
        version: 1,
        report: {
          name: "R",
          blocks: [{ kind: "kpis" }, { kind: "anomalies" }],
        },
      }),
      makeEnv(),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.report.blocks.map((b) => b.kind)).toEqual(["kpis"]);
    expect(result.value.notes.droppedBlocks).toBe(0);
  });

  it("makes a safe filename", () => {
    const report = createReport("Q4 / Cost: review!", undefined, makeEnv());
    expect(exportFilename(report)).toBe("curviz-report-q4-cost-review.json");
    expect(exportFilename(createReport("???", undefined, makeEnv()))).toBe("curviz-report-untitled.json");
  });
});
