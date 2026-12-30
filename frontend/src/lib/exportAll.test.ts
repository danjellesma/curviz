import { describe, expect, it } from "vitest";

import { csvFiles } from "./exportAll";

const target = (card: string) => ({ tab: "overview", card, from: "2026-07-01", to: "2026-09-30" });
const table = (n: number) => () => ({ header: ["n"], rows: [[n]] });

describe("csvFiles", () => {
  it("makes one file per card, named like the single-card export", () => {
    const files = csvFiles([
      { table: table(1), target: target("Monthly trend") },
      { table: table(2), target: target("Top movers") },
    ]);
    expect(files.map((f) => f.filename)).toEqual([
      "curviz-overview-monthly-trend-2026-07-01_2026-09-30.csv",
      "curviz-overview-top-movers-2026-07-01_2026-09-30.csv",
    ]);
    expect(files[0].text).toContain("n");
  });

  it("keeps the later of two registrations of the same table", () => {
    const files = csvFiles([
      { table: table(1), target: target("a") },
      { table: table(9), target: target("a") },
    ]);
    expect(files).toHaveLength(1);
    expect(files[0].text).toContain("9");
  });

  it("is empty when nothing is registered", () => {
    expect(csvFiles([])).toEqual([]);
  });
});
