import { describe, expect, it } from "vitest";

import { printSummary } from "./print";

const meta = {
  date_min: "2026-01-01",
  date_max: "2026-09-30",
  account_names: { "111": "Prod" },
};

describe("printSummary", () => {
  const base = {
    range: { from: "2026-07-01", to: "2026-09-30" },
    measure: "net_amortized",
    filters: [],
    includeCredits: true,
    includeMarketplace: true,
    meta,
  };

  it("names the measure and the range", () => {
    expect(printSummary(base)).toBe("Net amortized cost · Jul 1 – Sep 30, 2026");
  });

  it("lists every filter in full, accounts named, and what is excluded", () => {
    const text = printSummary({
      ...base,
      filters: [
        { key: "service", op: "in", values: ["EC2", "S3", "RDS"] },
        { key: "account", op: "not_in", values: ["111"] },
      ],
      includeCredits: false,
      includeMarketplace: false,
    });
    expect(text).toBe(
      "Net amortized cost · Jul 1 – Sep 30, 2026 · service: EC2, S3, RDS · account: ≠ Prod (111) · Credits excluded · Marketplace spend excluded",
    );
  });

  it("copes with a missing export", () => {
    expect(printSummary({ ...base, meta: null })).toContain("Jul 1 – Sep 30, 2026");
  });
});
