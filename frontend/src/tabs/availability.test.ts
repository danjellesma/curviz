import { describe, expect, it } from "vitest";

import type { Meta } from "../data/source";
import { activeTabId, missingRequirements, partitionTabs } from "./availability";
import type { TabDefinition, TabRequirement } from "./registry";
import { tabs } from "./registry";

function meta(overrides: Partial<Meta> = {}): Meta {
  return {
    currency: "USD",
    files: 1,
    warnings: [],
    tag_keys: ["Team"],
    measures: ["unblended", "net", "amortized", "net_amortized"],
    has: ["service", "account", "region", "charge_type", "tags", "usage_type", "resources"],
    ...overrides,
  };
}

const Dummy = () => null;

function tab(id: string, requires: TabRequirement[] = []): TabDefinition {
  return { id: id as TabDefinition["id"], label: id, requires, component: Dummy };
}

describe("missingRequirements", () => {
  it("is empty for a tab without requirements", () => {
    expect(missingRequirements(tab("plain"), meta())).toEqual([]);
  });

  it("names the dimension the export lacks", () => {
    const withoutRegion = meta({
      has: ["service", "account", "charge_type"],
    });

    expect(missingRequirements(tab("by-region", ["region"]), withoutRegion)).toEqual([
      "region",
    ]);
  });

  it("accepts a dimension named only in `has`", () => {
    const viaHas = meta({ has: ["service", "region"] });

    expect(missingRequirements(tab("by-region", ["region"]), viaHas)).toEqual([]);
  });

  it("needs tag keys or the tags column group", () => {
    expect(missingRequirements(tab("tags", ["tags"]), meta({ tag_keys: [] }))).toEqual([]);
    expect(
      missingRequirements(tab("tags", ["tags"]), meta({ tag_keys: [], has: ["service"] })),
    ).toEqual(["tags"]);
  });

  it("needs the resource table for resources and the commitment table for commitments", () => {
    expect(missingRequirements(tab("resources", ["resources"]), meta())).toEqual([]);
    expect(missingRequirements(tab("commitments", ["commitments"]), meta())).toEqual([
      "commitments",
    ]);

    // A pricing term alone no longer shows the tab: the server lists `commitments` in
    // `has` only when the export has the Savings Plan or reservation columns.
    const withTerm = meta({ has: ["service", "pricing_term"] });
    expect(missingRequirements(tab("commitments", ["commitments"]), withTerm)).toEqual([
      "commitments",
    ]);
    const withTable = meta({ has: ["service", "commitments"] });
    expect(missingRequirements(tab("commitments", ["commitments"]), withTable)).toEqual([]);
  });

  it("needs public on-demand cost and a charge type for the discounts waterfall", () => {
    const discounts = tabs.find((entry) => entry.id === "discounts");
    expect(discounts).toBeDefined();
    const full = meta({ has: ["service", "charge_type", "public_on_demand_cost"] });
    expect(missingRequirements(discounts as TabDefinition, full)).toEqual([]);
    expect(missingRequirements(discounts as TabDefinition, meta({ has: ["service", "charge_type"] })))
      .toEqual(["public_on_demand_cost"]);
    expect(
      missingRequirements(discounts as TabDefinition, meta({ has: ["service", "public_on_demand_cost"] })),
    ).toEqual(["charge_type"]);
  });

  it("treats every requirement as missing before Meta loads", () => {
    expect(missingRequirements(tab("needs", ["account", "tags"]), null)).toEqual([
      "account",
      "tags",
    ]);
    expect(missingRequirements(tab("plain"), null)).toEqual([]);
  });
});

describe("partitionTabs", () => {
  it("keeps registry order and reports each hidden tab with its reasons", () => {
    const definitions = [
      tab("first"),
      tab("second", ["account"]),
      tab("third", ["region", "tags"]),
    ];
    const sparse = meta({ tag_keys: [], has: ["service"] });

    const result = partitionTabs(definitions, sparse);

    expect(result.visible.map((entry) => entry.id)).toEqual(["first"]);
    expect(result.hidden.map((entry) => entry.tab.id)).toEqual(["second", "third"]);
    expect(result.hidden.map((entry) => entry.missing)).toEqual([["account"], ["region", "tags"]]);
  });

  it("shows the real registry while Meta is missing only where nothing is required", () => {
    const beforeMeta = partitionTabs(tabs, null);
    const unrequired = tabs.filter((entry) => entry.requires.length === 0);
    expect(beforeMeta.visible.map((entry) => entry.id)).toEqual(unrequired.map((entry) => entry.id));
    expect(beforeMeta.visible.map((entry) => entry.id)).toEqual(
      expect.arrayContaining(["overview", "explorer", "data"]),
    );
    // A tab that requires something waits for Meta, so it is hidden with its requirement.
    expect(beforeMeta.hidden.map((entry) => entry.tab.id)).toEqual(
      tabs.filter((entry) => entry.requires.length > 0).map((entry) => entry.id),
    );
  });
});

describe("activeTabId", () => {
  it("keeps an available tab, including one that comes last", () => {
    expect(activeTabId("data", ["overview", "data"])).toBe("data");
    expect(activeTabId("overview", ["overview", "data"])).toBe("overview");
  });

  it("falls back to overview for an unregistered tab", () => {
    expect(activeTabId("breakdown", ["overview", "data"])).toBe("overview");
    expect(activeTabId("explorer", ["overview"])).toBe("overview");
  });

  it("falls back to the first available tab when overview is hidden", () => {
    expect(activeTabId("breakdown", ["data"])).toBe("data");
  });

  it("returns overview when nothing is available", () => {
    expect(activeTabId("data", [])).toBe("overview");
  });
});
