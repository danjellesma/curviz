/**
 * Debounced value delivery for the filter picker's search (plan chunk 2.5).
 *
 * Typing in the picker's search box fires `/api/values` per keystroke; waiting a short
 * quiet period instead means one request for the word the person meant, not one per
 * letter. `createDebouncer` owns that timing as a plain object over the global
 * `setTimeout`/`clearTimeout`, so it is testable with fake timers and usable outside
 * React; `useDebouncedValue` is the thin hook the component actually calls.
 *
 * The debouncer always delivers the last scheduled value exactly once: a later schedule
 * replaces the pending one and restarts the clock, `flush` delivers early, and `cancel`
 * drops what is pending (the hook does that when the input changes or unmounts, so a
 * stale result never wins a race).
 */
import { useEffect, useState } from "react";

/** Long enough to swallow a burst of keystrokes, short enough to feel immediate. */
export const FILTER_SEARCH_DELAY_MS = 150;

export interface Debouncer<T> {
  /** Queue `value`, replacing anything pending and restarting the delay. */
  schedule(value: T): void;
  /** Deliver the pending value now; a no-op when nothing is pending. */
  flush(): void;
  /** Drop the pending value without delivering it. */
  cancel(): void;
}

/**
 * A debouncer that calls `settle` with the last value scheduled, once, after `delayMs`
 * of quiet. The pending value is kept as an object rather than a bare variable so
 * "nothing pending" is a real state: `flush` and the timer callback can then ask for it
 * without a cast, and a delivered value is cleared before `settle` runs, so a second
 * `flush` cannot deliver it again.
 */
export function createDebouncer<T>(
  delayMs: number,
  settle: (value: T) => void,
): Debouncer<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: { value: T } | null = null;

  const stopTimer = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };

  const deliver = (): void => {
    if (pending === null) return;
    const { value } = pending;
    pending = null;
    settle(value);
  };

  return {
    schedule(value: T): void {
      pending = { value };
      stopTimer();
      timer = setTimeout(() => {
        timer = null;
        deliver();
      }, delayMs);
    },

    flush(): void {
      if (pending === null) return;
      stopTimer();
      deliver();
    },

    cancel(): void {
      stopTimer();
      pending = null;
    },
  };
}

/**
 * `value`, settled: the state only changes once `value` has been stable for `delayMs`.
 * It starts at the first `value` so the first render already has something to show, and
 * the effect's cleanup cancels the pending delivery whenever `value` or `delayMs`
 * changes, which is what makes only the last one win.
 */
export function useDebouncedValue<T>(
  value: T,
  delayMs = FILTER_SEARCH_DELAY_MS,
): T {
  const [settled, setSettled] = useState(value);

  useEffect(() => {
    const debouncer = createDebouncer(delayMs, setSettled);
    debouncer.schedule(value);
    return () => debouncer.cancel();
  }, [value, delayMs]);

  return settled;
}
