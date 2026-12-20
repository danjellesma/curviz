/**
 * Delta direction and colour class for StatTile (docs/CONVENTIONS.md §4.2).
 *
 * Rising cost is "bad" in this product: a positive delta is "up" and wears `--div-up`.
 */

export type DeltaDirection = "up" | "down" | "flat";

/** value > 0 → "up", < 0 → "down", 0 or non-finite → "flat". */
export function deltaDirection(value: number): DeltaDirection {
  if (!Number.isFinite(value) || value === 0) return "flat";
  return value > 0 ? "up" : "down";
}

/** CSS class for the tile: "stat-delta" plus "stat-delta-up" / "-down" / "-flat". */
export function deltaClass(value: number): string {
  return `stat-delta stat-delta-${deltaDirection(value)}`;
}
