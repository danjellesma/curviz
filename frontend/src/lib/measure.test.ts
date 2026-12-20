import { describe, expect, it } from "vitest";

import { DEFAULT_MEASURE, MEASURE_LABELS, measureLabel } from "./measure";

describe("measureLabel", () => {
  it("labels every measure the API can return", () => {
    expect(measureLabel("unblended")).toBe("Unblended cost");
    expect(measureLabel("net")).toBe("Net cost");
    expect(measureLabel("amortized")).toBe("Amortized cost");
    expect(measureLabel("net_amortized")).toBe("Net amortized cost");
  });

  it("falls back to the raw name for an unknown measure", () => {
    expect(measureLabel("renewable")).toBe("renewable");
    expect(measureLabel("")).toBe("");
  });

  it("defaults to net amortized and keeps the label table in sync", () => {
    expect(DEFAULT_MEASURE).toBe("net_amortized");
    expect(Object.keys(MEASURE_LABELS).sort()).toEqual(
      ["amortized", "net", "net_amortized", "unblended"].sort(),
    );
  });
});
