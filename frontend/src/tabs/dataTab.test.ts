import { describe, expect, it } from "vitest";

import type { Meta } from "../data/source";
import {
  cacheFact,
  dimensionRows,
  exportFacts,
  formatDateSpan,
  measureRows,
  requirementLabel,
} from "./dataTab";

function meta(overrides: Partial<Meta> = {}): Meta {
  return {
    currency: "USD",
    files: 3,
    warnings: [],
    tag_keys: ["Team"],
    measures: ["unblended", "net", "amortized", "net_amortized"],
    date_min: "2025-07-01",
    date_max: "2026-09-30",
    dimensions: [
      { key: "service", label: "Service", count: 15 },
      { key: "account", label: "Account", count: 6 },
    ],
    has: ["service", "account", "region", "charge_type", "tags"],
    ...overrides,
  };
}

describe("cacheFact", () => {
  it("describes a hit, a build and a miss", () => {
    const hit = cacheFact(meta({ cache_status: "hit" }));
    const built = cacheFact(meta({ cache_status: "built" }));
    const miss = cacheFact(meta({ cache_status: "miss" }));

    expect([hit?.status, built?.status, miss?.status]).toEqual(["hit", "built", "miss"]);
    expect([hit?.label, built?.label, miss?.label]).toEqual(["Hit", "Built", "Miss"]);
    for (const fact of [hit, built, miss]) {
      expect(fact?.hint).toBeTruthy();
      expect(fact?.hint).not.toBe(fact?.label);
    }
  });

  it("has nothing to say without the field, rather than guessing from `cached`", () => {
    expect(cacheFact(meta())).toBeNull();
    expect(cacheFact(meta({ cached: true }))).toBeNull();
    expect(cacheFact(meta({ cached: false }))).toBeNull();
  });

  it("ignores an unknown status", () => {
    const odd = meta({ cache_status: "warm" as Meta["cache_status"] });
    expect(cacheFact(odd)).toBeNull();
  });
});

describe("formatDateSpan", () => {
  it("shares the year when both ends do", () => {
    expect(formatDateSpan("2025-07-01", "2025-09-30")).toBe("Jul 1 – Sep 30, 2025");
  });

  it("shows both years across a year boundary", () => {
    expect(formatDateSpan("2025-12-01", "2026-02-28")).toBe("Dec 1, 2025 – Feb 28, 2026");
  });

  it("is one date for a one-day export", () => {
    expect(formatDateSpan("2026-07-01", "2026-07-01")).toBe("Jul 1, 2026");
  });

  it("is an em dash when the export has no rows", () => {
    expect(formatDateSpan(null, null)).toBe("—");
    expect(formatDateSpan(undefined, "2026-01-01")).toBe("—");
    expect(formatDateSpan("2026-01-01", null)).toBe("—");
  });
});

describe("exportFacts", () => {
  it("lists files, date span, currency and the cache in that order", () => {
    const facts = exportFacts(meta({ cache_status: "built" }));

    expect(facts.map((fact) => fact.id)).toEqual(["files", "dates", "currency", "cache"]);
    expect(facts[0].value).toBe("3 files");
    expect(facts[1].value).toBe("Jul 1, 2025 – Sep 30, 2026");
    expect(facts[2].value).toBe("USD");
    expect(facts[3].value).toBe("Built");
    expect(facts[3].hint).toBeTruthy();
  });

  it("counts one file in the singular and groups large counts", () => {
    expect(exportFacts(meta({ files: 1 }))[0].value).toBe("1 file");
    expect(exportFacts(meta({ files: 1234 }))[0].value).toBe("1,234 files");
  });

  it("puts the S3 URL first, and shows no source for local files", () => {
    const facts = exportFacts(meta({ source: "s3://bucket/cur/export" }));

    expect(facts.map((fact) => fact.id)).toEqual(["source", "files", "dates", "currency"]);
    expect(facts[0].value).toBe("s3://bucket/cur/export");
    expect(exportFacts(meta({ source: null }))[0].id).toBe("files");
  });

  it("leaves the cache fact out when meta has no status", () => {
    expect(exportFacts(meta()).map((fact) => fact.id)).toEqual(["files", "dates", "currency"]);
  });
});

describe("dimensionRows", () => {
  it("takes the counts from meta.dimensions", () => {
    expect(dimensionRows(meta())).toEqual([
      { key: "service", label: "Service", count: 15 },
      { key: "account", label: "Account", count: 6 },
    ]);
  });

  it("is empty when meta has no dimensions", () => {
    expect(dimensionRows(meta({ dimensions: undefined }))).toEqual([]);
  });

  it("treats a non-finite count as unknown", () => {
    const rows = dimensionRows(
      meta({ dimensions: [{ key: "service", label: "Service", count: NaN }] }),
    );
    expect(rows[0].count).toBeNull();
  });

  it("is empty when the export names nothing", () => {
    expect(dimensionRows(meta({ dimensions: [] }))).toEqual([]);
  });
});

describe("measureRows", () => {
  it("marks the current measure and labels every row", () => {
    const rows = measureRows(["unblended", "net_amortized"], "net_amortized");

    expect(rows).toEqual([
      { name: "unblended", label: "Unblended cost", current: false },
      { name: "net_amortized", label: "Net amortized cost", current: true },
    ]);
  });

  it("marks nothing when the current measure is not offered", () => {
    expect(measureRows(["unblended"], "net_amortized").some((row) => row.current)).toBe(false);
  });

  it("falls back to the raw name for an unknown measure", () => {
    expect(measureRows(["list_cost"], null)[0].label).toBe("list_cost");
  });

  it("is empty when the export has no measures", () => {
    expect(measureRows([], "unblended")).toEqual([]);
  });
});

describe("requirementLabel", () => {
  it("names the column groups in prose", () => {
    expect(requirementLabel("tags")).toBe("tags");
    expect(requirementLabel("resources")).toBe("the resource table");
    expect(requirementLabel("usage_type")).toBe("usage type");
    expect(requirementLabel("commitments")).toBe("commitment columns");
    expect(requirementLabel("public_on_demand_cost")).toBe("public on-demand cost");
  });

  it("lower-cases a dimension's label", () => {
    expect(requirementLabel("service")).toBe("service");
    expect(requirementLabel("charge_type")).toBe("charge type");
    expect(requirementLabel("region")).toBe("region");
  });
});
