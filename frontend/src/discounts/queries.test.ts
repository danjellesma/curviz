import { describe, expect, it } from "vitest";

import type { Meta } from "../data/source";
import { defaultState } from "../state/url";
import { buildDiscountsSpec } from "./queries";

const META: Meta = {
  currency: "USD",
  files: 1,
  warnings: [],
  tag_keys: [],
  measures: ["unblended", "net_amortized"],
  date_min: "2026-01-01",
  date_max: "2026-06-30",
};

describe("buildDiscountsSpec", () => {
  it("keeps the range, filters and toggles and leaves the measure out", () => {
    const state = {
      ...defaultState(META),
      measure: "unblended",
      includeCredits: false,
      filters: [{ key: "service", op: "in" as const, values: ["AmazonEC2"] }],
    };
    const spec = buildDiscountsSpec(state, META);
    expect(spec.measure).toBeUndefined();
    expect(JSON.parse(JSON.stringify(spec))).toMatchObject({
      include_credits: false,
      filters: [{ key: "service", op: "in", values: ["AmazonEC2"] }],
    });
    expect(spec.start).toBeTruthy();
  });
});
