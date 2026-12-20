/**
 * Which tabs the export can fill, and why the others cannot (plan chunk 2.3, §3.1).
 *
 * Pure: `Meta` (or null, before it loads) in, tab lists out. The registry's own
 * `requires` stay declarative; this module is the only place that knows how a
 * requirement is probed against an export.
 *
 * `Meta.has` names the column groups present (`tags`, `usage_type`, `resources`, the
 * dimensions themselves), so a requirement is usually a membership test. `commitments`
 * is listed in `has` only when the export carries the Savings Plan or reservation
 * columns of chunk 6.1 and the commitment table has rows.
 */
import type { Meta } from "../data/source";
import { DEFAULT_TAB } from "../state/url";
import type { TabId } from "../state/url";
import type { HiddenTab, TabDefinition, TabRequirement } from "./registry";

function present(requirement: TabRequirement, meta: Meta): boolean {
  if ((meta.has ?? []).includes(requirement)) return true;
  return requirement === "tags" && meta.tag_keys.length > 0;
}

/**
 * The requirements `tab` is missing. With no `Meta` yet every requirement counts as
 * missing: a tab that needs data stays out of the bar until the export says otherwise.
 */
export function missingRequirements(
  tab: TabDefinition,
  meta: Meta | null,
): TabRequirement[] {
  if (!meta) return [...tab.requires];
  return tab.requires.filter((requirement) => !present(requirement, meta));
}

/** Split `definitions` into the tabs to show, in registry order, and the ones to hide. */
export function partitionTabs(
  definitions: readonly TabDefinition[],
  meta: Meta | null,
): { visible: TabDefinition[]; hidden: HiddenTab[] } {
  const visible: TabDefinition[] = [];
  const hidden: HiddenTab[] = [];
  for (const tab of definitions) {
    const missing = missingRequirements(tab, meta);
    if (missing.length === 0) visible.push(tab);
    else hidden.push({ tab, missing });
  }
  return { visible, hidden };
}

/**
 * The tab to render for a requested id. A tab that is not registered or whose
 * requirements the export fails falls back to Overview (§3.1), so a stale link still
 * opens a usable view instead of a blank page.
 */
export function activeTabId(requested: TabId, available: readonly TabId[]): TabId {
  if (available.includes(requested)) return requested;
  if (available.includes(DEFAULT_TAB)) return DEFAULT_TAB;
  return available[0] ?? DEFAULT_TAB;
}
