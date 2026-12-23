import { describe, expect, it } from "vitest";

import {
  clickedValue,
  countSpenders,
  orderedMovers,
  selectMovers,
  toMovers,
  topRanking,
  withChanges,
} from "./rankings";

const entries = (...pairs: Array<[string, number]>) =>
  pairs.map(([name, cost]) => ({ name, cost }));

describe("topRanking", () => {
  it("sorts by cost descending and keeps only the limit", () => {
    const ranked = topRanking(
      entries(["B", 10], ["A", 30], ["C", 20], ["D", 5]),
      2,
    );

    expect(ranked.map((row) => row.name)).toEqual(["A", "C"]);
  });

  it("breaks ties by name", () => {
    const ranked = topRanking(entries(["Beta", 10], ["Alpha", 10], ["Gamma", 10]), 3);

    expect(ranked.map((row) => row.name)).toEqual(["Alpha", "Beta", "Gamma"]);
  });

  it("drops zero and non-finite costs", () => {
    const ranked = topRanking(
      entries(["Gone", 0], ["Broken", Number.NaN], ["Kept", 1]),
      10,
    );

    expect(ranked.map((row) => row.name)).toEqual(["Kept"]);
  });

  it("returns nothing for a non-positive limit", () => {
    expect(topRanking(entries(["A", 1]), 0)).toEqual([]);
    expect(topRanking(entries(["A", 1]), -3)).toEqual([]);
  });

  it("does not mutate the input", () => {
    const input = entries(["B", 1], ["A", 2]);
    topRanking(input, 2);
    expect(input.map((row) => row.name)).toEqual(["B", "A"]);
  });
});

describe("countSpenders", () => {
  it("counts non-zero costs only", () => {
    expect(countSpenders(entries(["A", 5], ["B", 0], ["C", -2]))).toBe(2);
  });
});

describe("toMovers", () => {
  it("joins both periods, including new and gone services", () => {
    expect(
      toMovers(entries(["A", 120], ["B", 50], ["New", 10]), entries(["A", 100], ["B", 50], ["Gone", 40])),
    ).toEqual([
      { name: "A", current: 120, previous: 100, change: 20 },
      { name: "New", current: 10, previous: 0, change: 10 },
      { name: "Gone", current: 0, previous: 40, change: -40 },
    ]);
  });

  it("omits services whose cost did not change", () => {
    expect(toMovers(entries(["A", 5]), entries(["A", 5]))).toEqual([]);
  });
});

describe("selectMovers", () => {
  const current = entries(["A", 200], ["B", 90], ["C", 10], ["D", 60], ["E", 5]);
  const previous = entries(["A", 100], ["B", 80], ["C", 60], ["D", 40], ["E", 5]);

  it("splits into the biggest increases and decreases", () => {
    const selection = selectMovers(current, previous, 2);

    expect(selection.increases.map((mover) => mover.name)).toEqual(["A", "D"]);
    expect(selection.decreases.map((mover) => mover.name)).toEqual(["C"]);
  });

  it("orders decreases most negative first", () => {
    const selection = selectMovers(entries(["A", 1], ["B", 2]), entries(["A", 100], ["B", 40]), 5);

    expect(selection.decreases.map((mover) => mover.name)).toEqual(["A", "B"]);
    expect(selection.decreases[0].change).toBe(-99);
  });

  it("caps each side at the limit", () => {
    const ups = entries(["A", 10], ["B", 20], ["C", 30], ["D", 40]);
    const downs = entries(["A", 100], ["B", 200], ["C", 300], ["D", 400]);
    const selection = selectMovers(ups, downs, 2);

    expect(selection.increases).toEqual([]);
    expect(selection.decreases.map((mover) => mover.name)).toEqual(["D", "C"]);
  });

  it("is empty when nothing moved", () => {
    expect(selectMovers(entries(["A", 5]), entries(["A", 5]))).toEqual({
      increases: [],
      decreases: [],
    });
  });
});

describe("orderedMovers", () => {
  it("puts every increase before every decrease", () => {
    const ordered = orderedMovers({
      increases: [{ name: "Up2", current: 5, previous: 0, change: 5 }],
      decreases: [{ name: "Down", current: 1, previous: 9, change: -8 }],
    });

    expect(ordered.map((mover) => mover.name)).toEqual(["Up2", "Down"]);
  });
});

describe("clickedValue", () => {
  const bars = [{ name: "AmazonEC2" }, { name: "" }, { name: "(untagged)" }];

  it("maps a bar's position to its raw value", () => {
    expect(clickedValue(bars, 0)).toBe("AmazonEC2");
    // The server filters by this bucket like any other value.
    expect(clickedValue(bars, 2)).toBe("(untagged)");
  });

  it("is null for an empty value and for a position without a bar", () => {
    expect(clickedValue(bars, 1)).toBeNull();
    expect(clickedValue(bars, 3)).toBeNull();
    expect(clickedValue(bars, undefined)).toBeNull();
  });
});

describe("withChanges", () => {
  it("adds the amount and the ratio to the previous cost, null for a new value", () => {
    const rows = withChanges(
      [
        { name: "A", cost: 110 },
        { name: "B", cost: 5 },
        { name: "C", cost: 10 },
      ],
      [
        { name: "A", cost: 100 },
        { name: "C", cost: -10 },
      ],
    );
    expect(rows[0]).toMatchObject({ name: "A", cost: 110, change: 10 });
    expect(rows[0].changeRatio).toBeCloseTo(0.1);
    expect(rows[1]).toMatchObject({ change: 5, changeRatio: null });
    // A rise from a credit is still a rise.
    expect(rows[2]).toMatchObject({ change: 20, changeRatio: 2 });
  });
});
