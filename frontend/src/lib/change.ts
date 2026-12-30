/**
 * `change` as a fraction of the previous cost, or `null` when that was 0, which reads "new".
 *
 * The size of the previous cost is the base, not its sign: a period of net credits is negative,
 * and dividing by it would show a rise as a fall. The result always has the sign of `change`.
 */
export function relativeChange(change: number, previous: number): number | null {
  return previous === 0 ? null : change / Math.abs(previous);
}
