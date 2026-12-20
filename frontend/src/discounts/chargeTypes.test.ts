import { describe, expect, it } from "vitest";

import { chargeTypeRows } from "./chargeTypes";

describe("chargeTypeRows", () => {
  it("derives the discount from on-demand and net amortized cost", () => {
    const [usage] = chargeTypeRows([
      { charge_type: "Usage", on_demand: 170, amortized: 160, net_amortized: 155 },
    ]);
    expect(usage).toEqual({
      chargeType: "Usage",
      onDemand: 170,
      amortized: 160,
      netAmortized: 155,
      discount: 15,
    });
  });

  it("has no on-demand figure or discount for a type without one", () => {
    const [tax] = chargeTypeRows([
      { charge_type: "Tax", on_demand: 0, amortized: 7, net_amortized: 7 },
    ]);
    expect(tax.onDemand).toBeNull();
    expect(tax.discount).toBeNull();
  });
});
