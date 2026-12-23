import { describe, expect, it } from "vitest";

import { COALESCE_MS, changeKind, decideHistory } from "./history";
import type { HistoryInput, LastEntry } from "./history";
import { viewStateReducer } from "./reducer";
import type { ViewAction } from "./reducer";
import { decodeState } from "./url";

const state = decodeState("", {
  currency: "USD",
  files: 1,
  warnings: [],
  tag_keys: [],
  measures: ["net_amortized", "unblended"],
  date_min: "2025-01-01",
  date_max: "2025-12-31",
});

const after = (...actions: ViewAction[]) => actions.reduce(viewStateReducer, state);

const last: LastEntry = { kind: "filters", at: 5000, base: "" };

function decide(overrides: Partial<HistoryInput>) {
  return decideHistory({
    current: "?a",
    next: "?b",
    fromUrl: false,
    kind: "filters",
    last: null,
    now: 5100,
    ...overrides,
  });
}

describe("changeKind", () => {
  it("names each deliberate change", () => {
    const cases: [ViewAction, string][] = [
      [{ type: "setTab", tab: "explorer" }, "tab"],
      [{ type: "setRange", range: { preset: "ytd" } }, "range"],
      [{ type: "setMeasure", measure: "unblended" }, "measure"],
      [{ type: "addFilter", filter: { key: "service", op: "in", values: ["S3"] } }, "filters"],
      [{ type: "setToggles", includeCredits: false }, "toggles"],
      [{ type: "setToggles", includeMarketplace: false }, "toggles"],
      [{ type: "setExplorer", explorer: { chart: "line" } }, "explorer"],
      [{ type: "setBreakdownPath", path: ["S3"] }, "breakdown"],
      [{ type: "setBreakdownLevels", levels: ["region"] }, "breakdown"],
      [{ type: "setCompute", compute: { groupBy: "purchase_option" } }, "compute"],
    ];
    for (const [action, kind] of cases) expect(changeKind(state, after(action))).toBe(kind);
  });

  it("is null for no change and mixed for several", () => {
    expect(changeKind(state, state)).toBeNull();
    expect(changeKind(state, after({ type: "setTab", tab: "overview" }))).toBeNull();
    expect(
      changeKind(
        state,
        after({ type: "setTab", tab: "data" }, { type: "setMeasure", measure: "unblended" }),
      ),
    ).toBe("mixed");
  });
});

describe("decideHistory", () => {
  it("pushes a deliberate change and remembers what it left", () => {
    expect(decide({})).toEqual({
      write: "push",
      last: { kind: "filters", at: 5100, base: "?a" },
    });
  });

  it("writes nothing when the query string already matches", () => {
    expect(decide({ next: "?a", last })).toEqual({ write: "none", last });
  });

  it("never pushes a state read from the URL, and ends any run of changes", () => {
    expect(decide({ fromUrl: true, last })).toEqual({ write: "replace", last: null });
    expect(decide({ fromUrl: true, next: "?a", last })).toEqual({ write: "none", last: null });
  });

  it("folds a quick change of the same kind into the last entry", () => {
    expect(decide({ last })).toEqual({ write: "replace", last: { ...last, at: 5100 } });
  });

  it("pushes again after a pause, for another kind, and for every tab", () => {
    expect(decide({ last, now: last.at + COALESCE_MS }).write).toBe("push");
    expect(decide({ last, kind: "range" }).write).toBe("push");
    expect(decide({ last: { ...last, kind: "tab" }, kind: "tab" }).write).toBe("push");
  });

  it("pushes when a quick change returns to the entry before", () => {
    expect(decide({ last: { ...last, base: "?b" } }).write).toBe("push");
  });
});
