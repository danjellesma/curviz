import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FILTER_SEARCH_DELAY_MS, createDebouncer } from "./debounce";

/** Collects every delivered value, so a test can also count deliveries. */
function recorder(): { values: string[]; settle: (value: string) => void } {
  const values: string[] = [];
  return {
    values,
    settle: (value: string) => {
      values.push(value);
    },
  };
}

describe("createDebouncer", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("exposes the 150 ms picker delay", () => {
    expect(FILTER_SEARCH_DELAY_MS).toBe(150);
  });

  it("delivers only the last scheduled value, once, after the quiet period", () => {
    const { values, settle } = recorder();
    const debouncer = createDebouncer(FILTER_SEARCH_DELAY_MS, settle);

    debouncer.schedule("a");
    vi.advanceTimersByTime(100);
    debouncer.schedule("b");
    vi.advanceTimersByTime(FILTER_SEARCH_DELAY_MS - 1);
    expect(values).toEqual([]);

    vi.advanceTimersByTime(1);
    expect(values).toEqual(["b"]);

    vi.advanceTimersByTime(1_000);
    expect(values).toEqual(["b"]);
  });

  it("waits the full delay: nothing at 149 ms, the value at 150 ms", () => {
    const { values, settle } = recorder();
    const debouncer = createDebouncer(FILTER_SEARCH_DELAY_MS, settle);
    debouncer.schedule("a");

    vi.advanceTimersByTime(149);
    expect(values).toEqual([]);

    vi.advanceTimersByTime(1);
    expect(values).toEqual(["a"]);
  });

  it("restarts the deadline on every schedule", () => {
    const { values, settle } = recorder();
    const debouncer = createDebouncer(FILTER_SEARCH_DELAY_MS, settle);

    debouncer.schedule("a");
    vi.advanceTimersByTime(100);
    debouncer.schedule("b");
    vi.advanceTimersByTime(100);
    expect(values).toEqual([]);

    vi.advanceTimersByTime(50);
    expect(values).toEqual(["b"]);
  });

  it("flush delivers the pending value early and cancels the timer", () => {
    const { values, settle } = recorder();
    const debouncer = createDebouncer(FILTER_SEARCH_DELAY_MS, settle);

    debouncer.schedule("a");
    vi.advanceTimersByTime(50);
    debouncer.flush();
    expect(values).toEqual(["a"]);

    vi.advanceTimersByTime(1_000);
    expect(values).toEqual(["a"]);
  });

  it("flush is a no-op when nothing is pending", () => {
    const { values, settle } = recorder();
    const debouncer = createDebouncer(FILTER_SEARCH_DELAY_MS, settle);

    debouncer.flush();
    expect(values).toEqual([]);

    debouncer.schedule("a");
    vi.advanceTimersByTime(FILTER_SEARCH_DELAY_MS);
    debouncer.flush();
    expect(values).toEqual(["a"]);
  });

  it("cancel drops the pending value", () => {
    const { values, settle } = recorder();
    const debouncer = createDebouncer(FILTER_SEARCH_DELAY_MS, settle);

    debouncer.schedule("a");
    vi.advanceTimersByTime(50);
    debouncer.cancel();
    vi.advanceTimersByTime(1_000);

    expect(values).toEqual([]);
  });

  it("never delivers the same value twice", () => {
    const { values, settle } = recorder();
    const debouncer = createDebouncer(FILTER_SEARCH_DELAY_MS, settle);

    debouncer.schedule("a");
    vi.advanceTimersByTime(50);
    debouncer.flush();
    debouncer.flush();
    vi.advanceTimersByTime(FILTER_SEARCH_DELAY_MS * 2);

    expect(values).toEqual(["a"]);
  });

  it("can be scheduled again after delivering", () => {
    const { values, settle } = recorder();
    const debouncer = createDebouncer(FILTER_SEARCH_DELAY_MS, settle);

    debouncer.schedule("a");
    vi.advanceTimersByTime(FILTER_SEARCH_DELAY_MS);
    debouncer.schedule("b");
    vi.advanceTimersByTime(FILTER_SEARCH_DELAY_MS);

    expect(values).toEqual(["a", "b"]);
  });
});
