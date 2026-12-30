/** Rows that always sort after real values, in both directions and for every column. */
export const PLACEHOLDER_NAMES: readonly string[] = ["(none)", "(untagged)", "Other"];

const PLACEHOLDER_SET: ReadonlySet<string> = new Set(PLACEHOLDER_NAMES);

const NAME_COLLATOR = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });

export function isPlaceholderName(name: string): boolean {
  return PLACEHOLDER_SET.has(name);
}

/** Case-insensitive natural ordering, for names people read: `cc-2` < `cc-10`. */
export function compareNames(a: string, b: string): number {
  return NAME_COLLATOR.compare(a, b);
}

/** Code-unit ordering, the same in every locale: for canonical forms and stable ties. */
export function compareText(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/** The distinct `values` in `compareText` order. */
export function sortedUnique(values: Iterable<string>): string[] {
  return [...new Set(values)].sort(compareText);
}
