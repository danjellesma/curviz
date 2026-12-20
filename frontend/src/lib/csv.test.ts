import { describe, expect, it } from "vitest";

import { pivotToCsvTable } from "../data/pivot";
import {
  BOM,
  exportHeader,
  guardText,
  headerSlug,
  numberText,
  quoteField,
  toCsvText,
  toTsvText,
  type CsvTable,
} from "./csv";

const SIMPLE: CsvTable = {
  header: ["service", "cost_usd"],
  rows: [
    ["AmazonEC2", 1234567.891],
    ["AmazonS3", 0.42],
  ],
};

describe("headerSlug", () => {
  it("lower-cases and folds separators to one underscore", () => {
    expect(headerSlug("Cost")).toBe("cost");
    expect(headerSlug("Line items")).toBe("line_items");
    expect(headerSlug("Oct 2026")).toBe("oct_2026");
    expect(headerSlug("tag:team")).toBe("tag_team");
    expect(headerSlug("  --What's this?-- ")).toBe("what_s_this");
  });

  it("keeps unicode letters rather than dropping the header", () => {
    expect(headerSlug("Über")).toBe("über");
    expect(headerSlug("コスト")).toBe("コスト");
  });

  it("falls back to a usable name when nothing is left", () => {
    expect(headerSlug("")).toBe("column");
    expect(headerSlug("→")).toBe("column");
  });
});

describe("exportHeader", () => {
  it("appends the lower-case currency to money columns only", () => {
    expect(exportHeader("Cost", "money", "USD")).toBe("cost_usd");
    expect(exportHeader("Net cost", "money", "EUR")).toBe("net_cost_eur");
    expect(exportHeader("Share", "percent", "USD")).toBe("share");
    expect(exportHeader("Line items", "count", "USD")).toBe("line_items");
    expect(exportHeader("Service", "text", "USD")).toBe("service");
  });

  it("leaves the name alone when there is no currency to append", () => {
    expect(exportHeader("Cost", "money", "")).toBe("cost");
  });
});

describe("guardText", () => {
  it("prefixes a leading = + - or @ so a spreadsheet keeps it as text", () => {
    expect(guardText("=SUM(A1)")).toBe("'=SUM(A1)");
    expect(guardText("+1")).toBe("'+1");
    expect(guardText("-1")).toBe("'-1");
    expect(guardText("@cmd")).toBe("'@cmd");
  });

  it("leaves ordinary text and numbers alone", () => {
    expect(guardText("AmazonEC2")).toBe("AmazonEC2");
    expect(guardText("1-2")).toBe("1-2");
    expect(guardText("")).toBe("");
  });
});

describe("numberText", () => {
  it("writes raw numbers with a dot decimal separator, never grouped", () => {
    expect(numberText(1234567.891)).toBe("1234567.891");
    expect(numberText(-12.5)).toBe("-12.5");
    expect(numberText(0.42)).toBe("0.42");
    expect(numberText(1234)).toBe("1234");
  });

  it("renders a non-finite value as an empty cell", () => {
    expect(numberText(Number.NaN)).toBe("");
    expect(numberText(Number.POSITIVE_INFINITY)).toBe("");
  });
});

describe("quoteField", () => {
  it("quotes only when the field holds a comma, quote or line break", () => {
    expect(quoteField("AmazonEC2")).toBe("AmazonEC2");
    expect(quoteField("EC2, S3")).toBe('"EC2, S3"');
    expect(quoteField('say "hi"')).toBe('"say ""hi"""');
    expect(quoteField("two\nlines")).toBe('"two\nlines"');
    expect(quoteField("cr\rlf")).toBe('"cr\rlf"');
  });
});

describe("toCsvText", () => {
  it("starts with a BOM, writes one header row and CRLF after every line", () => {
    const text = toCsvText(SIMPLE);
    expect(text.startsWith(BOM)).toBe(true);
    expect(text.slice(BOM.length)).toBe(
      "service,cost_usd\r\nAmazonEC2,1234567.891\r\nAmazonS3,0.42\r\n",
    );
  });

  it("keeps a negative number negative, with no injection guard", () => {
    const text = toCsvText({ header: ["cost"], rows: [[-12.5], [-0.0001]] });
    expect(text.slice(BOM.length)).toBe("cost\r\n-12.5\r\n-0.0001\r\n");
  });

  it("guards text cells that look like formulas", () => {
    const text = toCsvText({
      header: ["name"],
      rows: [["=1+1"], ["@boot"], ["-dash"], ["+plus"]],
    });
    expect(text.slice(BOM.length)).toBe(
      "name\r\n'=1+1\r\n'@boot\r\n'-dash\r\n'+plus\r\n",
    );
  });

  it("quotes commas, quotes and newlines inside a text cell", () => {
    const text = toCsvText({
      header: ["name"],
      rows: [["EC2, S3"], ['a "b"'], ["line\nbreak"]],
    });
    expect(text.slice(BOM.length)).toBe(
      'name\r\n"EC2, S3"\r\n"a ""b"""\r\n"line\nbreak"\r\n',
    );
  });

  it("writes missing cells as empty fields", () => {
    const text = toCsvText({ header: ["a", "b"], rows: [[null, undefined], [1, "x"]] });
    expect(text.slice(BOM.length)).toBe("a,b\r\n,\r\n1,x\r\n");
  });

  it("keeps unicode text untouched", () => {
    const text = toCsvText({ header: ["service"], rows: [["Über-Zone"], ["コスト"]] });
    expect(text.slice(BOM.length)).toBe("service\r\nÜber-Zone\r\nコスト\r\n");
  });

  it("writes just the header for an empty table", () => {
    expect(toCsvText({ header: ["a", "b"], rows: [] })).toBe(`${BOM}a,b\r\n`);
  });
});

describe("toTsvText", () => {
  it("has no BOM and tabs between cells", () => {
    const text = toTsvText(SIMPLE);
    expect(text.startsWith(BOM)).toBe(false);
    expect(text).toBe("service\tcost_usd\nAmazonEC2\t1234567.891\nAmazonS3\t0.42\n");
  });

  it("neutralises tabs and newlines inside a cell", () => {
    expect(toTsvText({ header: ["name"], rows: [["a\tb"], ["c\nd"], ["e\r\nf"]] })).toBe(
      "name\na b\nc d\ne f\n",
    );
  });

  it("guards a text cell that looks like a formula but never quotes", () => {
    expect(toTsvText({ header: ["name"], rows: [["=1+1"]] })).toBe("name\n'=1+1\n");
  });

  it("keeps a negative number negative", () => {
    expect(toTsvText({ header: ["cost"], rows: [[-12.5]] })).toBe("cost\n-12.5\n");
  });
});

describe("pivotToCsvTable", () => {
  it("puts periods in rows and one money column per series", () => {
    const table = pivotToCsvTable(
      {
        periods: ["2026-07-01", "2026-08-01"],
        series: [
          { name: "Amazon EC2", values: [10.5, 20.25] },
          { name: "Other", values: [1, 0] },
        ],
      },
      { currency: "USD" },
    );
    expect(table.header).toEqual(["period", "amazon_ec2_usd", "other_usd"]);
    expect(table.rows).toEqual([
      ["2026-07-01", 10.5, 1],
      ["2026-08-01", 20.25, 0],
    ]);
    expect(toCsvText(table).slice(BOM.length).split("\r\n")[0]).toBe(
      "period,amazon_ec2_usd,other_usd",
    );
  });

  it("renames a colliding header instead of writing it twice", () => {
    const table = pivotToCsvTable({
      periods: ["2026-07-01"],
      series: [
        { name: "Amazon EC2", values: [1] },
        { name: "amazon_ec2", values: [2] },
      ],
    });
    expect(table.header).toEqual(["period", "amazon_ec2_usd", "amazon_ec2_usd_2"]);
  });

  it("handles an empty pivot", () => {
    expect(pivotToCsvTable({ periods: [], series: [] })).toEqual({
      header: ["period"],
      rows: [],
    });
  });
});
