import { describe, expect, it } from "vitest";

import type { Meta } from "../data/source";
import {
  DEFAULT_MEASURE,
  TAB_IDS,
  decodeState,
  defaultGroupBy,
  defaultMeasure,
  defaultPreset,
  defaultState,
  encodeState,
  resolveRange,
} from "./url";
import type { ViewState } from "./url";

function meta(overrides: Partial<Meta> = {}): Meta {
  return {
    currency: "USD",
    files: 3,
    warnings: [],
    tag_keys: ["team", "env"],
    measures: ["unblended", "net", "amortized", "net_amortized"],
    date_min: "2026-01-01",
    date_max: "2026-12-31",
    dimensions: [
      { key: "service", label: "Service", count: 4 },
      { key: "account", label: "Account", count: 2 },
    ],
    ...overrides,
  };
}

/** A default view for `meta()`, with individual fields replaced. */
function view(overrides: Partial<ViewState> = {}): ViewState {
  return { ...defaultState(meta()), ...overrides };
}

function roundTrip(state: ViewState, from: Meta = meta()): ViewState {
  return decodeState(encodeState(state), from);
}

/** Everything away from its default, with filter values already canonical. */
function fullView(): ViewState {
  return {
    tab: "explorer",
    range: { from: "2026-07-01", to: "2026-09-30" },
    measure: "unblended",
    filters: [
      { key: "service", op: "in", values: ["AmazonEC2", "AmazonS3"] },
      { key: "tag:team", op: "not_in", values: ["(untagged)"] },
    ],
    includeCredits: false,
    includeMarketplace: false,
    explorer: { groupBy: ["service", "region"], granularity: "day", chart: "area" },
    breakdown: { levels: [], path: ["AmazonEC2"] },
    compute: { groupBy: "instance_type" },
  };
}

describe("decodeState defaults", () => {
  it("opens on the default state for an empty query string", () => {
    expect(decodeState("", meta())).toEqual(defaultState(meta()));
  });

  it("accepts a leading question mark", () => {
    expect(decodeState("?tab=explorer", meta())).toEqual(decodeState("tab=explorer", meta()));
  });

  it("opens the explorer grouped by service when the export has that dimension", () => {
    expect(defaultGroupBy(meta())).toEqual(["service"]);
    expect(defaultState(meta()).explorer.groupBy).toEqual(["service"]);
    expect(decodeState("", meta()).explorer.groupBy).toEqual(["service"]);
  });

  it("falls back to no grouping when the export has no service dimension", () => {
    const noService = meta({
      dimensions: [{ key: "account", label: "Account", count: 2 }],
    });

    expect(defaultGroupBy(noService)).toEqual([]);
    expect(defaultState(noService).explorer.groupBy).toEqual([]);
    expect(decodeState("", noService).explorer.groupBy).toEqual([]);
    expect(decodeState("", meta({ dimensions: [] })).explorer.groupBy).toEqual([]);
    expect(decodeState("", meta({ dimensions: undefined })).explorer.groupBy).toEqual([]);
  });

  it("reads an explicit none as no grouping even when service is available", () => {
    expect(decodeState("g=none", meta()).explorer.groupBy).toEqual([]);
    expect(decodeState("g=none", meta({ dimensions: [] })).explorer.groupBy).toEqual([]);
  });

  it("ignores parameters it does not know", () => {
    expect(decodeState("?utm_source=x&tab=tags&junk", meta())).toEqual(view({ tab: "tags" }));
  });

  it("reads an unknown tab as overview, and every planned tab as itself", () => {
    expect(decodeState("tab=nope", meta()).tab).toBe("overview");
    expect(decodeState("tab=", meta()).tab).toBe("overview");

    for (const tab of TAB_IDS) {
      expect(roundTrip(view({ tab })).tab).toBe(tab);
    }
  });

  it("picks the measure in preference order", () => {
    expect(defaultMeasure(meta({ measures: ["unblended", "net", "amortized", "net_amortized"] }))).toBe(
      "net_amortized",
    );
    expect(defaultMeasure(meta({ measures: ["unblended", "net", "amortized"] }))).toBe("amortized");
    expect(defaultMeasure(meta({ measures: ["unblended", "net"] }))).toBe("net");
    expect(defaultMeasure(meta({ measures: ["unblended"] }))).toBe("unblended");
    expect(defaultMeasure(meta({ measures: [] }))).toBe(DEFAULT_MEASURE);
  });

  it("uses the first offered measure when none of the preferred ones exist", () => {
    expect(defaultMeasure(meta({ measures: ["custom_a", "custom_b"] }))).toBe("custom_a");
  });

  it("falls back for an unknown measure, but keeps a known one", () => {
    expect(decodeState("m=nope", meta()).measure).toBe("net_amortized");
    expect(decodeState("m=nope", meta({ measures: ["unblended"] })).measure).toBe("unblended");
    expect(decodeState("m=", meta()).measure).toBe("net_amortized");
    expect(decodeState("m=unblended", meta()).measure).toBe("unblended");
  });

  it("drops a measure the export does not offer", () => {
    expect(decodeState("m=net_amortized", meta({ measures: ["unblended"] })).measure).toBe(
      "unblended",
    );
  });

  it("falls back for an unknown granularity, chart kind and toggle", () => {
    const state = decodeState("gran=hour&chart=pie&cr=2&mp=yes", meta());

    expect(state.explorer.granularity).toBe("auto");
    expect(state.explorer.chart).toBe("bar");
    expect(state.includeCredits).toBe(true);
    expect(state.includeMarketplace).toBe(true);
  });

  it("reads the non-default granularity and chart kinds", () => {
    const state = decodeState("gran=week&chart=line&cr=0&mp=0", meta());
    expect(state.explorer.granularity).toBe("week");
    expect(state.explorer.chart).toBe("line");
    expect(state.includeCredits).toBe(false);
    expect(state.includeMarketplace).toBe(false);
  });

  it("falls back to the default preset for an unknown preset", () => {
    expect(decodeState("range=quarter", meta()).range).toEqual({ preset: "last_3m" });
  });

  it("reads each named preset", () => {
    for (const preset of ["mtd", "last_month", "last_6m", "last_12m", "ytd", "all"] as const) {
      expect(decodeState(`range=${preset}`, meta()).range).toEqual({ preset });
    }
  });

  it("reads a URL that sets most of the parameters", () => {
    const state = decodeState(
      "tab=explorer&from=2026-07-01&to=2026-09-30&m=net_amortized" +
        "&f=service~in~AmazonEC2,AmazonS3&f=tag:team~not_in~(untagged)" +
        "&g=service&gran=month&chart=bar&cr=0&mp=1",
      meta(),
    );

    expect(state).toEqual({
      ...defaultState(meta()),
      tab: "explorer",
      range: { from: "2026-07-01", to: "2026-09-30" },
      filters: [
        { key: "service", op: "in", values: ["AmazonEC2", "AmazonS3"] },
        { key: "tag:team", op: "not_in", values: ["(untagged)"] },
      ],
      includeCredits: false,
      explorer: { groupBy: ["service"], granularity: "month", chart: "bar" },
    });
  });

  it("drops filter clauses that are not <key>~<op>~<values>", () => {
    const state = decodeState("f=garbage&f=service~maybe~x&f=~in~x&f=service~in~&f=~in~", meta());
    expect(state.filters).toEqual([]);
  });

  it("drops empty group keys and keeps at most two", () => {
    expect(decodeState("g=&g=service&g=region&g=usage_type", meta()).explorer.groupBy).toEqual([
      "service",
      "region",
    ]);
    expect(decodeState("g=service&g=service&g=region", meta()).explorer.groupBy).toEqual([
      "service",
      "region",
    ]);
  });

  it("does not throw on a malformed percent sequence", () => {
    const state = decodeState("f=service~in~%E0%A4%A&p=%ZZ", meta());
    expect(state.filters).toEqual([{ key: "service", op: "in", values: ["%E0%A4%A"] }]);
    expect(state.breakdown.path).toEqual(["%ZZ"]);
  });

  it("treats a lone ? or & as an empty query string", () => {
    expect(decodeState("?", meta())).toEqual(defaultState(meta()));
    expect(decodeState("&&&", meta())).toEqual(defaultState(meta()));
  });

  it("does not mutate the meta it reads", () => {
    const value = meta();
    const copy = structuredClone(value);

    decodeState("tab=explorer&m=unblended&f=service~in~x&g=service", value);

    expect(value).toEqual(copy);
  });
});

describe("encodeState", () => {
  it("encodes the default state as an empty string", () => {
    expect(encodeState(defaultState(meta()))).toBe("");
  });

  it("writes parameters in the documented order", () => {
    expect(encodeState(fullView())).toBe(
      "tab=explorer&from=2026-07-01&to=2026-09-30&m=unblended" +
        "&f=service~in~AmazonEC2,AmazonS3&f=tag%3Ateam~not_in~(untagged)" +
        "&cr=0&mp=0&g=service&g=region&gran=day&chart=area&p=AmazonEC2",
    );
  });

  it("omits fields that sit at their default", () => {
    expect(encodeState(defaultState(meta()))).toBe("");
    expect(encodeState(view({ tab: "overview" }))).toBe("");
    expect(encodeState(view({ measure: DEFAULT_MEASURE }))).toBe("");
  });

  it("omits the default service group and writes none explicitly", () => {
    expect(
      encodeState(view({ explorer: { groupBy: ["service"], granularity: "auto", chart: "bar" } })),
    ).toBe("");
    expect(
      encodeState(view({ explorer: { groupBy: [], granularity: "auto", chart: "bar" } })),
    ).toBe("g=none");
    expect(
      encodeState(
        view({ explorer: { groupBy: ["service", "region"], granularity: "auto", chart: "bar" } }),
      ),
    ).toBe("g=service&g=region");
  });

  it("writes a non-default preset, and never beside a custom span", () => {
    expect(encodeState(view({ range: { preset: "last_6m" } }))).toBe("range=last_6m");
    expect(encodeState(view({ range: { preset: "all" } }))).toBe("range=all");
    expect(
      encodeState(view({ range: { from: "2026-07-01", to: "2026-07-31" } })),
    ).toBe("from=2026-07-01&to=2026-07-31");
  });

  it("gives equal states equal strings whatever order the input used", () => {
    const first = view({
      filters: [
        { key: "service", op: "in", values: ["AmazonS3", "AmazonEC2"] },
        { key: "region", op: "not_in", values: ["us-east-1"] },
      ],
    });
    const second = view({
      filters: [
        { key: "region", op: "not_in", values: ["us-east-1"] },
        { key: "service", op: "in", values: ["AmazonEC2", "AmazonS3", "AmazonEC2"] },
      ],
    });

    expect(encodeState(first)).toBe(encodeState(second));
  });

  it("does not mutate the state it encodes", () => {
    const state = fullView();
    const copy = structuredClone(state);

    encodeState(state);

    expect(state).toEqual(copy);
  });
});

describe("round trips", () => {
  it("survives every field of a full state", () => {
    const state = fullView();
    expect(roundTrip(state)).toEqual(state);
  });

  it("is idempotent, so a shared URL does not drift", () => {
    const once = encodeState(fullView());
    expect(encodeState(decodeState(once, meta()))).toBe(once);
  });

  it("round trips the default service grouping without writing g", () => {
    const state = defaultState(meta());

    expect(encodeState(state)).toBe("");
    expect(roundTrip(state)).toEqual(state);
  });

  it("round trips the ungrouped total through an explicit g=none", () => {
    const state = view({ explorer: { groupBy: [], granularity: "auto", chart: "bar" } });

    expect(encodeState(state)).toBe("g=none");
    expect(roundTrip(state)).toEqual(state);
  });

  it("keeps the order of two group keys, which decides what folds into Other", () => {
    const state = view({
      explorer: { groupBy: ["region", "service"], granularity: "auto", chart: "bar" },
    });

    expect(encodeState(state)).toBe("g=region&g=service");
    expect(roundTrip(state).explorer.groupBy).toEqual(["region", "service"]);
  });

  it("keeps the order of a drill path", () => {
    const state = view({ breakdown: { levels: [], path: ["AmazonEC2", "t3.medium"] } });

    expect(encodeState(state)).toBe("p=AmazonEC2&p=t3.medium");
    expect(roundTrip(state).breakdown.path).toEqual(["AmazonEC2", "t3.medium"]);
  });

  it("keeps the order of the breakdown levels and writes them before the path", () => {
    const state = view({
      breakdown: { levels: ["region", "service", "tag:team"], path: ["eu-west-1"] },
    });

    expect(encodeState(state)).toBe("bl=region&bl=service&bl=tag%3Ateam&p=eu-west-1");
    expect(roundTrip(state).breakdown).toEqual(state.breakdown);
  });

  it("reads at most three distinct breakdown levels", () => {
    const decoded = decodeState("bl=a&bl=b&bl=a&bl=c&bl=d", meta());

    expect(decoded.breakdown.levels).toEqual(["a", "b", "c"]);
  });

  it("keeps a tag key and an untagged value", () => {
    const state = view({
      filters: [{ key: "tag:team", op: "in", values: ["(untagged)", "core, platform"] }],
    });

    expect(roundTrip(state).filters).toEqual([
      { key: "tag:team", op: "in", values: ["(untagged)", "core, platform"] },
    ]);
  });

  it("survives an include and an exclude on the same key", () => {
    const state = view({
      filters: [
        { key: "service", op: "in", values: ["AmazonEC2"] },
        { key: "service", op: "not_in", values: ["AmazonS3"] },
      ],
    });

    expect(roundTrip(state).filters).toEqual(state.filters);
  });

  it("round trips the Compute tab group by and omits the default", () => {
    const state = view({ compute: { groupBy: "purchase_option" } });

    expect(encodeState(view())).toBe("");
    expect(encodeState(state)).toBe("cg=purchase_option");
    expect(roundTrip(state).compute.groupBy).toBe("purchase_option");
    expect(decodeState("", meta()).compute.groupBy).toBe("instance_type");
    expect(decodeState("cg=nope", meta()).compute.groupBy).toBe("instance_type");
  });

  it("writes cg before the breakdown parameters", () => {
    const state = view({
      compute: { groupBy: "purchase_option" },
      breakdown: { levels: [], path: ["m5.large"] },
    });

    expect(encodeState(state)).toBe("cg=purchase_option&p=m5.large");
  });

  it("turns the toggles off and back on", () => {
    const off = view({ includeCredits: false, includeMarketplace: false });
    const on = view();

    expect(roundTrip(off)).toEqual(off);
    expect(roundTrip(on)).toEqual(on);
    expect(encodeState(on)).toBe("");
  });
});

describe("filter values", () => {
  const awkward = "a,b~c d&e=f%20+g ünïcode 日本語 🚀";

  it("round trips commas, tildes and unicode", () => {
    const state = view({ filters: [{ key: "service", op: "in", values: [awkward, "AmazonS3"] }] });

    expect(roundTrip(state).filters).toEqual([
      { key: "service", op: "in", values: ["AmazonS3", awkward] },
    ]);
  });

  it("escapes the clause separators, so a value cannot split its clause", () => {
    const state = view({ filters: [{ key: "service", op: "in", values: [awkward] }] });
    const encoded = encodeState(state);

    expect(encoded.split("~")).toHaveLength(3);
    expect(encoded).toContain("%2C");
    expect(encoded).toContain("%7E");
    expect(encoded).toContain("%20");
    expect(encoded).not.toContain("+");
    expect(encoded).not.toContain(" ");

    const [clause] = decodeState(encoded, meta()).filters;
    expect(clause?.values).toEqual([awkward]);
  });

  it("keeps no empty string in a clause", () => {
    expect(decodeState("f=service~in~A,,B", meta()).filters).toEqual([
      { key: "service", op: "in", values: ["A", "B"] },
    ]);
  });

  it("sorts and deduplicates values so the URL is canonical", () => {
    expect(decodeState("f=region~in~us-west-1,eu-west-1,us-west-1", meta()).filters).toEqual([
      { key: "region", op: "in", values: ["eu-west-1", "us-west-1"] },
    ]);
  });
});

describe("range presets", () => {
  it("resolves every preset against the data, not today", () => {
    const dateMin = "2025-02-01";
    const dateMax = "2026-01-15";

    expect(resolveRange({ preset: "mtd" }, dateMax, dateMin)).toEqual({
      from: "2026-01-01",
      to: "2026-01-15",
    });
    expect(resolveRange({ preset: "last_month" }, dateMax, dateMin)).toEqual({
      from: "2025-12-01",
      to: "2025-12-31",
    });
    expect(resolveRange({ preset: "last_3m" }, dateMax, dateMin)).toEqual({
      from: "2025-11-01",
      to: "2026-01-31",
    });
    expect(resolveRange({ preset: "last_6m" }, dateMax, dateMin)).toEqual({
      from: "2025-08-01",
      to: "2026-01-31",
    });
    expect(resolveRange({ preset: "last_12m" }, dateMax, dateMin)).toEqual({
      from: "2025-02-01",
      to: "2026-01-31",
    });
    expect(resolveRange({ preset: "ytd" }, dateMax, dateMin)).toEqual({
      from: "2026-01-01",
      to: "2026-01-15",
    });
    expect(resolveRange({ preset: "all" }, dateMax, dateMin)).toEqual({
      from: "2025-02-01",
      to: "2026-01-15",
    });
  });

  it("crosses a year boundary and a leap February intact", () => {
    const dateMin = "2023-01-01";
    const dateMax = "2024-03-10";

    expect(resolveRange({ preset: "last_month" }, dateMax, dateMin)).toEqual({
      from: "2024-02-01",
      to: "2024-02-29",
    });
    expect(resolveRange({ preset: "last_3m" }, dateMax, dateMin)).toEqual({
      from: "2024-01-01",
      to: "2024-03-31",
    });
    expect(resolveRange({ preset: "mtd" }, dateMax, dateMin)).toEqual({
      from: "2024-03-01",
      to: "2024-03-10",
    });
    expect(resolveRange({ preset: "ytd" }, dateMax, dateMin)).toEqual({
      from: "2024-01-01",
      to: "2024-03-10",
    });
  });

  it("ends the trailing presets with December when the data does", () => {
    const dateMin = "2024-06-10";
    const dateMax = "2026-12-31";

    expect(resolveRange({ preset: "mtd" }, dateMax, dateMin)).toEqual({
      from: "2026-12-01",
      to: "2026-12-31",
    });
    expect(resolveRange({ preset: "last_3m" }, dateMax, dateMin)).toEqual({
      from: "2026-10-01",
      to: "2026-12-31",
    });
    expect(resolveRange({ preset: "last_6m" }, dateMax, dateMin)).toEqual({
      from: "2026-07-01",
      to: "2026-12-31",
    });
    expect(resolveRange({ preset: "last_12m" }, dateMax, dateMin)).toEqual({
      from: "2026-01-01",
      to: "2026-12-31",
    });
  });

  it("measures months by the calendar, so a short February does not shift the span", () => {
    expect(resolveRange({ preset: "last_month" }, "2026-03-31", "2025-05-01")).toEqual({
      from: "2026-02-01",
      to: "2026-02-28",
    });
    expect(resolveRange({ preset: "last_3m" }, "2026-03-31", "2025-05-01")).toEqual({
      from: "2026-01-01",
      to: "2026-03-31",
    });
  });

  it("gives month-to-date a single day when the data ends on the first", () => {
    expect(resolveRange({ preset: "mtd" }, "2025-02-01", "2024-01-01")).toEqual({
      from: "2025-02-01",
      to: "2025-02-01",
    });
  });

  it("passes a custom span through", () => {
    expect(
      resolveRange({ from: "2026-07-01", to: "2026-09-30" }, "2026-12-31", "2020-01-01"),
    ).toEqual({ from: "2026-07-01", to: "2026-09-30" });
  });

  it("falls back to the data span for an inverted custom range", () => {
    expect(resolveRange({ from: "2026-09-30", to: "2026-07-01" }, "2026-01-15", "2025-02-01")).toEqual(
      { from: "2025-02-01", to: "2026-01-15" },
    );
  });

  it("anchors on whichever date the export has", () => {
    expect(resolveRange({ preset: "all" }, null, "2026-05-04")).toEqual({
      from: "2026-05-04",
      to: "2026-05-04",
    });
    expect(resolveRange({ preset: "last_3m" }, "2026-05-04", null)).toEqual({
      from: "2026-03-01",
      to: "2026-05-31",
    });
  });

  it("returns an empty span when the export has no dates at all", () => {
    expect(resolveRange({ preset: "last_3m" }, null, null)).toEqual({ from: "", to: "" });
    expect(resolveRange({ preset: "all" }, undefined, undefined)).toEqual({ from: "", to: "" });
  });

  it("rejects an impossible date in the data instead of guessing", () => {
    expect(resolveRange({ preset: "ytd" }, "2026-02-30", "2026-01-01")).toEqual({
      from: "2026-01-01",
      to: "2026-01-01",
    });
  });
});

describe("preset default", () => {
  it("opens on last 3 months when the data covers three months or more", () => {
    expect(defaultPreset(meta())).toBe("last_3m");
    expect(defaultPreset(meta({ date_min: "2026-07-01", date_max: "2026-09-30" }))).toBe(
      "last_3m",
    );
    expect(defaultPreset(meta({ date_min: "2025-12-01", date_max: "2026-02-28" }))).toBe(
      "last_3m",
    );
  });

  it("falls back to all when the data has under three months", () => {
    expect(defaultPreset(meta({ date_min: "2026-09-01", date_max: "2026-10-31" }))).toBe("all");
    expect(defaultPreset(meta({ date_min: "2026-09-15", date_max: "2026-09-30" }))).toBe("all");
  });

  it("falls back to all when the data has no usable dates", () => {
    expect(defaultPreset(meta({ date_min: null, date_max: null }))).toBe("all");
    expect(defaultPreset(meta({ date_min: "2026-01-01", date_max: null }))).toBe("all");
  });

  it("makes the all fallback survive a round trip", () => {
    const short = meta({ date_min: "2026-09-01", date_max: "2026-10-31" });
    const state = defaultState(short);

    expect(state.range).toEqual({ preset: "all" });
    expect(encodeState(state)).toBe("range=all");
    expect(decodeState("", short).range).toEqual({ preset: "all" });
    expect(decodeState("range=all", meta()).range).toEqual({ preset: "all" });
  });

  it("does not let a short export override an explicit preset in the URL", () => {
    const short = meta({ date_min: "2026-09-01", date_max: "2026-10-31" });
    expect(decodeState("range=last_month", short).range).toEqual({ preset: "last_month" });
  });
});

describe("bad input", () => {
  it("opens the default view for a URL of nonsense", () => {
    const state = decodeState(
      "?tab=nope&gran=hour&chart=pie&cr=2&mp=off&range=quarter" +
        "&from=2026-13-40&to=yesterday&f=garbage&m=nope&g=&p=",
      meta(),
    );

    expect(state).toEqual(defaultState(meta()));
  });

  it("drops an inverted custom range and keeps the preset beside it", () => {
    expect(
      decodeState("from=2026-09-30&to=2026-07-01&range=last_6m", meta()).range,
    ).toEqual({ preset: "last_6m" });
  });

  it("needs both ends of a custom range", () => {
    expect(decodeState("from=2026-07-01", meta()).range).toEqual({ preset: "last_3m" });
    expect(decodeState("to=2026-07-01", meta()).range).toEqual({ preset: "last_3m" });
  });

  it("normalises the ends of a valid custom range", () => {
    expect(decodeState("from=2026-07-01&to=2026-07-31", meta()).range).toEqual({
      from: "2026-07-01",
      to: "2026-07-31",
    });
  });
});
