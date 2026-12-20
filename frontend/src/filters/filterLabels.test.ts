import { describe, expect, it } from "vitest";

import type { Meta, ValueRow } from "../data/source";
import type { FilterClause } from "../state/url";
import {
  accountLabel,
  filterChipHoverTitle,
  filterChipLabel,
  filterChipTitle,
  filterDimensionOptions,
  mergeSelected,
} from "./filterLabels";

function meta(overrides: Partial<Meta> = {}): Meta {
  return {
    currency: "USD",
    files: 1,
    warnings: [],
    tag_keys: [],
    measures: ["net_amortized"],
    ...overrides,
  };
}

function clause(key: string, op: FilterClause["op"], values: string[]): FilterClause {
  return { key, op, values };
}

describe("filterDimensionOptions", () => {
  it("lists Meta.dimensions in their order, then each tag key", () => {
    const full = meta({
      dimensions: [
        { key: "service", label: "Service", count: 12 },
        { key: "account", label: "Account", count: 4 },
        { key: "region", label: "Region", count: 7 },
      ],
      tag_keys: ["team", "cost-center"],
    });

    expect(filterDimensionOptions(full)).toEqual([
      { key: "service", label: "Service", count: 12 },
      { key: "account", label: "Account", count: 4 },
      { key: "region", label: "Region", count: 7 },
      { key: "tag:team", label: "tag: team" },
      { key: "tag:cost-center", label: "tag: cost-center" },
    ]);
  });

  it("follows Meta.dimensions rather than alphabetical order", () => {
    const full = meta({
      dimensions: [
        { key: "charge_type", label: "Charge type", count: 2 },
        { key: "service", label: "Service", count: 12 },
      ],
    });

    expect(filterDimensionOptions(full).map((option) => option.key)).toEqual([
      "charge_type",
      "service",
    ]);
  });

  it("offers only tag keys when dimensions is missing or empty", () => {
    expect(filterDimensionOptions(meta({ tag_keys: ["team"] }))).toEqual([
      { key: "tag:team", label: "tag: team" },
    ]);
    expect(filterDimensionOptions(meta({ dimensions: [], tag_keys: ["team"] }))).toEqual([
      { key: "tag:team", label: "tag: team" },
    ]);
  });

  it("deduplicates keys, keeping the first occurrence", () => {
    const duplicate = meta({
      dimensions: [
        { key: "service", label: "Service (first)", count: 3 },
        { key: "service", label: "Service (second)", count: 9 },
        { key: "tag:team", label: "Team dimension", count: 2 },
      ],
      tag_keys: ["team", "team"],
    });

    expect(filterDimensionOptions(duplicate)).toEqual([
      { key: "service", label: "Service (first)", count: 3 },
      { key: "tag:team", label: "Team dimension", count: 2 },
    ]);
  });

  it("returns no options for a Meta with nothing to offer", () => {
    expect(filterDimensionOptions(meta())).toEqual([]);
  });
});

describe("accountLabel", () => {
  const names = { "123456789012": "Prod", "999999999999": "999999999999" };

  it("shows the name and the id when the export names the account", () => {
    expect(accountLabel("123456789012", names)).toBe("Prod (123456789012)");
  });

  it("shows the bare id when the export has no name for it", () => {
    expect(accountLabel("555555555555", names)).toBe("555555555555");
  });

  it("shows the bare id when the name merely repeats the id", () => {
    expect(accountLabel("999999999999", names)).toBe("999999999999");
  });

  it("ignores an empty name", () => {
    expect(accountLabel("123456789012", { "123456789012": "" })).toBe("123456789012");
  });

  it("uses the bare id without a map or with an empty one", () => {
    expect(accountLabel("123456789012")).toBe("123456789012");
    expect(accountLabel("123456789012", null)).toBe("123456789012");
    expect(accountLabel("123456789012", {})).toBe("123456789012");
  });
});

describe("filterChipLabel", () => {
  const names = {
    "111111111111": "Prod",
    "222222222222": "Staging",
    "333333333333": "Dev",
  };

  it("labels one value with the key verbatim and short service names", () => {
    expect(filterChipLabel(clause("service", "in", ["AmazonEC2"]))).toBe("service: EC2");
    expect(filterChipLabel(clause("charge_type", "in", ["Usage"]))).toBe(
      "charge_type: Usage",
    );
  });

  it("joins two values with a comma and a space", () => {
    expect(filterChipLabel(clause("service", "in", ["AmazonEC2", "AmazonS3"]))).toBe(
      "service: EC2, S3",
    );
  });

  it("shortens three values to the first plus two hidden", () => {
    expect(
      filterChipLabel(clause("service", "in", ["AmazonEC2", "AmazonS3", "AmazonRDS"])),
    ).toBe("service: EC2 +2");
  });

  it("shortens four values to the first plus three hidden", () => {
    expect(
      filterChipLabel(
        clause("service", "in", ["AmazonEC2", "AmazonS3", "AmazonRDS", "AmazonVPC"]),
      ),
    ).toBe("service: EC2 +3");
  });

  it("prefixes the values with the not-equal sign for a not_in clause", () => {
    expect(filterChipLabel(clause("service", "not_in", ["AmazonEC2"]))).toBe(
      "service: ≠ EC2",
    );
    expect(
      filterChipLabel(
        clause("service", "not_in", ["AmazonEC2", "AmazonS3", "AmazonRDS", "AmazonVPC"]),
      ),
    ).toBe("service: ≠ EC2 +3");
  });

  it("names account values and shortens them like any other", () => {
    expect(filterChipLabel(clause("account", "in", ["111111111111"]), names)).toBe(
      "account: Prod (111111111111)",
    );
    expect(
      filterChipLabel(clause("account", "in", ["111111111111", "222222222222"]), names),
    ).toBe("account: Prod (111111111111), Staging (222222222222)");
    expect(
      filterChipLabel(
        clause("account", "in", ["111111111111", "222222222222", "333333333333"]),
        names,
      ),
    ).toBe("account: Prod (111111111111) +2");
  });

  it("leaves account ids bare when no names map is given", () => {
    expect(filterChipLabel(clause("account", "in", ["111111111111"]))).toBe(
      "account: 111111111111",
    );
  });

  it("keeps a tag key verbatim", () => {
    expect(filterChipLabel(clause("tag:team", "in", ["core"]))).toBe("tag:team: core");
  });

  it("returns the key alone for a clause with no values", () => {
    expect(filterChipLabel(clause("service", "in", []))).toBe("service");
    expect(filterChipLabel(clause("service", "not_in", []))).toBe("service");
  });
});

describe("filterChipTitle", () => {
  const names = {
    "111111111111": "Prod",
    "222222222222": "Staging",
    "333333333333": "Dev",
  };

  it("spells out every short value instead of shortening it", () => {
    expect(
      filterChipTitle(
        clause("service", "in", ["AmazonEC2", "AmazonS3", "AmazonRDS", "AmazonVPC"]),
      ),
    ).toBe("service: EC2, S3, RDS, VPC");
  });

  it("spells out every account name and keeps the not-equal sign", () => {
    expect(
      filterChipTitle(
        clause("account", "not_in", ["111111111111", "222222222222", "333333333333"]),
        names,
      ),
    ).toBe(
      "account: ≠ Prod (111111111111), Staging (222222222222), Dev (333333333333)",
    );
  });

  it("returns the key alone for a clause with no values", () => {
    expect(filterChipTitle(clause("service", "in", []))).toBe("service");
  });
});

describe("filterChipHoverTitle", () => {
  const names = {
    "111111111111": "Prod",
    "222222222222": "Staging",
  };

  it("shows each service's long name and raw code", () => {
    expect(
      filterChipHoverTitle(
        clause("service", "in", ["AmazonEC2", "AmazonS3", "AmazonRDS", "AmazonVPC"]),
      ),
    ).toBe(
      "service: Amazon Elastic Compute Cloud (AmazonEC2), Amazon Simple Storage Service (AmazonS3), Amazon Relational Database Service (AmazonRDS), Amazon Virtual Private Cloud (AmazonVPC)",
    );
  });

  it("keeps accounts and other dimensions as short labels", () => {
    expect(
      filterChipHoverTitle(
        clause("account", "not_in", ["111111111111", "222222222222"]),
        names,
      ),
    ).toBe("account: ≠ Prod (111111111111), Staging (222222222222)");
    expect(filterChipHoverTitle(clause("region", "in", ["us-east-1"]))).toBe(
      "region: us-east-1",
    );
  });

  it("returns the key alone for a clause with no values", () => {
    expect(filterChipHoverTitle(clause("service", "not_in", []))).toBe("service");
  });
});

describe("mergeSelected", () => {
  const rows: ValueRow[] = [
    { value: "beta", cost: 20 },
    { value: "alpha", cost: 10 },
  ];

  it("prepends values the list does not contain, in selected order, at cost 0", () => {
    expect(mergeSelected(rows, ["charlie", "alpha", "delta"])).toEqual([
      { value: "charlie", cost: 0 },
      { value: "delta", cost: 0 },
      { value: "beta", cost: 20 },
      { value: "alpha", cost: 10 },
    ]);
  });

  it("only prepends values that are actually missing", () => {
    expect(mergeSelected(rows, ["alpha", "beta"])).toEqual(rows);
  });

  it("ignores duplicates in the selected list", () => {
    expect(mergeSelected(rows, ["charlie", "charlie"])).toEqual([
      { value: "charlie", cost: 0 },
      { value: "beta", cost: 20 },
      { value: "alpha", cost: 10 },
    ]);
  });

  it("handles an empty selection and a list with no rows", () => {
    expect(mergeSelected(rows, [])).toEqual(rows);
    expect(mergeSelected([], ["charlie"])).toEqual([{ value: "charlie", cost: 0 }]);
  });

  it("does not mutate the rows", () => {
    const snapshot = structuredClone(rows);
    mergeSelected(rows, ["charlie"]);

    expect(rows).toEqual(snapshot);
  });
});
