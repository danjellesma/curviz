import { describe, expect, it } from "vitest";

import { cardState } from "./hooks";

const ok = { isError: false, error: null, isFetching: false, data: {} };

describe("cardState", () => {
  it("is neither failed nor dimmed when every answer is in", () => {
    expect(cardState(ok, ok)).toEqual({ error: null, dimmed: false });
  });

  it("reports the first failure", () => {
    const failed = (message: string) => ({ ...ok, isError: true, error: new Error(message) });
    expect(cardState(ok, failed("first"), failed("second")).error).toBe("first");
  });

  it("dims only while an earlier answer is on screen", () => {
    expect(cardState(ok, { ...ok, isFetching: true }).dimmed).toBe(true);
    expect(cardState({ ...ok, isFetching: true, data: undefined }).dimmed).toBe(false);
  });
});
