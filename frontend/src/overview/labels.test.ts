import { describe, expect, it } from "vitest";

import { accountLabel, dimensionValueLabel, dimensionValueTitle } from "./labels";

describe("accountLabel", () => {
  const names = { "111111111111": "Acme Production", "222222222222": "222222222222" };

  it("shows the name and the id when the export names the account", () => {
    expect(accountLabel("111111111111", names)).toBe("Acme Production (111111111111)");
  });

  it("falls back to the id alone", () => {
    expect(accountLabel("333333333333", names)).toBe("333333333333");
    expect(accountLabel("111111111111", undefined)).toBe("111111111111");
  });

  it("does not repeat an id as its own name", () => {
    expect(accountLabel("222222222222", names)).toBe("222222222222");
  });
});

describe("dimensionValueLabel", () => {
  const names = { "111111111111": "Acme Production" };

  it("labels accounts as name (id)", () => {
    expect(dimensionValueLabel("account", "111111111111", names)).toBe(
      "Acme Production (111111111111)",
    );
    expect(dimensionValueLabel("account", "333333333333", names)).toBe("333333333333");
    expect(dimensionValueLabel("account", "111111111111", null)).toBe("111111111111");
  });

  it("shortens service codes", () => {
    expect(dimensionValueLabel("service", "AmazonEC2")).toBe("EC2");
    expect(dimensionValueLabel("service", "AmazonS3")).toBe("S3");
    expect(dimensionValueLabel("service", "Other")).toBe("Other");
  });

  it("leaves other dimensions unchanged", () => {
    expect(dimensionValueLabel("region", "us-east-1")).toBe("us-east-1");
    expect(dimensionValueLabel("tag:team", "core")).toBe("core");
    expect(dimensionValueLabel(null, "x")).toBe("x");
    expect(dimensionValueLabel(undefined, "x")).toBe("x");
  });
});

describe("dimensionValueTitle", () => {
  const names = { "111111111111": "Acme Production" };

  it("shows the long name and raw code for services", () => {
    expect(dimensionValueTitle("service", "AmazonEC2")).toBe(
      "Amazon Elastic Compute Cloud (AmazonEC2)",
    );
    expect(dimensionValueTitle("service", "AmazonS3")).toBe(
      "Amazon Simple Storage Service (AmazonS3)",
    );
  });

  it("falls back to the raw value for unknown services", () => {
    expect(dimensionValueTitle("service", "MysteryCode")).toBe("MysteryCode");
  });

  it("returns the raw code when the long name is missing or equals the code", () => {
    expect(dimensionValueTitle("service", "AmazonCloudWatch")).toBe("AmazonCloudWatch");
    expect(dimensionValueTitle("service", "AWSMarketplace")).toBe("AWSMarketplace");
    expect(dimensionValueTitle("service", "AWSFargate")).toBe("AWSFargate");
  });

  it("labels accounts like accountLabel and leaves other dimensions unchanged", () => {
    expect(dimensionValueTitle("account", "111111111111", names)).toBe(
      "Acme Production (111111111111)",
    );
    expect(dimensionValueTitle("region", "us-east-1")).toBe("us-east-1");
  });
});
