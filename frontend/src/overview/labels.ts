/**
 * Display labels the Overview cards add on top of the raw group values (plan chunk 3.2).
 *
 * Account values are ids in the `daily` table; `Meta.account_names` maps them to the
 * names the export carries, and §3.2's picker convention is "name (id)". An id without a
 * name stays as it is, and a name equal to the id is not repeated.
 *
 * This module is the one central dimension-label hook: every pure layer that renders a
 * group value asks it, so accounts and services read the same everywhere while the raw
 * value stays the key in state, filters, specs and exports.
 */
import { serviceLongName, serviceShortName } from "../lib/serviceNames";

export function accountLabel(id: string, names?: Record<string, string> | null): string {
  const name = names?.[id];
  if (!name || name === id) return id;
  return `${name} (${id})`;
}

/** The compact display label for one group value of a dimension. */
export function dimensionValueLabel(
  dimension: string | null | undefined,
  value: string,
  accountNames?: Record<string, string> | null,
): string {
  if (dimension === "account") return accountLabel(value, accountNames);
  if (dimension === "service") return serviceShortName(value);
  return value;
}

/** The hover title for one group value: services include their long name and raw code. */
export function dimensionValueTitle(
  dimension: string | null | undefined,
  value: string,
  accountNames?: Record<string, string> | null,
): string {
  if (dimension === "service") {
    const long = serviceLongName(value);
    return long && long !== value ? `${long} (${value})` : value;
  }
  if (dimension === "account") return accountLabel(value, accountNames);
  return value;
}

/** `dimensionValueLabel` and `dimensionValueTitle` for the cards that only show services. */
export const serviceLabel = (value: string): string => dimensionValueLabel("service", value);
export const serviceTitle = (value: string): string => dimensionValueTitle("service", value);
