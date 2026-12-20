import { describe, expect, it } from "vitest";

import { exportFilename, slug } from "./filename";

describe("slug", () => {
  it("lower-cases and joins words with one hyphen", () => {
    expect(slug("Monthly trend")).toBe("monthly-trend");
    expect(slug("Top services / accounts")).toBe("top-services-accounts");
    expect(slug("  EC2 — S3  ")).toBe("ec2-s3");
  });

  it("keeps the digits and hyphens of an ISO date", () => {
    expect(slug("2026-07-01")).toBe("2026-07-01");
  });

  it("folds accents to ASCII", () => {
    expect(slug("Über")).toBe("uber");
    expect(slug("Café")).toBe("cafe");
  });

  it("is empty when nothing usable is left", () => {
    expect(slug("→")).toBe("");
    expect(slug("")).toBe("");
  });
});

describe("exportFilename", () => {
  it("follows curviz-<tab>-<card>-<from>_<to>.<ext>", () => {
    expect(
      exportFilename({
        tab: "overview",
        card: "Monthly trend",
        from: "2026-07-01",
        to: "2026-09-30",
        ext: "csv",
      }),
    ).toBe("curviz-overview-monthly-trend-2026-07-01_2026-09-30.csv");
  });

  it("defaults to csv and ignores a leading dot in the extension", () => {
    expect(exportFilename({ tab: "explorer", card: "table", from: "", to: "" })).toBe(
      "curviz-explorer-table-all.csv",
    );
    expect(exportFilename({ tab: "data", card: "dimensions", ext: ".TSV" })).toBe(
      "curviz-data-dimensions-all.tsv",
    );
  });

  it("uses the one end of a half-open range", () => {
    expect(
      exportFilename({ tab: "overview", card: "top-services", from: "2026-07-01", to: "" }),
    ).toBe("curviz-overview-top-services-2026-07-01.csv");
  });

  it("drops an empty part instead of leaving a double hyphen", () => {
    expect(exportFilename({ tab: "overview", card: "", from: "", to: "" })).toBe(
      "curviz-overview-all.csv",
    );
  });
});
