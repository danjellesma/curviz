/**
 * The ordered entries of a card's "⋯" actions menu, and how the chart and table actions
 * mounted inside a card combine into one menu. Pure, so the item order, separators and
 * visibility rules are tested without a DOM.
 */
export type CardMenuAction = {
  kind: "action";
  id: string;
  label: string;
  /** Longer tooltip; the visible label is the accessible name. */
  title: string;
  onSelect: () => void | Promise<void>;
};

export type CardMenuCheckbox = {
  kind: "checkbox";
  id: string;
  label: string;
  title: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
};

export type CardMenuSeparator = {
  kind: "separator";
  id: string;
};

export type CardMenuEntry = CardMenuAction | CardMenuCheckbox | CardMenuSeparator;

export interface ChartMenuActions {
  downloadPng?: () => void | Promise<void>;
  copyImage?: () => void | Promise<void>;
  /** Present only in dark mode, where a light export background can be chosen. */
  lightBackground?: {
    checked: boolean;
    onChange: (checked: boolean) => void;
  };
}

export interface TableMenuActions {
  downloadCsv?: () => void | Promise<void>;
  copyTable?: () => void | Promise<void>;
}

/** Row density of the tables; offered only while a table is on screen. */
export interface DensityMenuToggle {
  compact: boolean;
  onChange: (compact: boolean) => void;
}

/** What one ChartActions / TableActions instance contributes to its card's menu. */
export interface CardExportContribution {
  chart?: ChartMenuActions;
  table?: TableMenuActions;
  density?: DensityMenuToggle;
  /** Transient "Copied" / error message shown beside the ⋯ button. */
  status?: string;
}

export interface MergedCardExport {
  chart: ChartMenuActions | null;
  table: TableMenuActions | null;
  density: DensityMenuToggle | null;
  status: string;
}

/** Combine the contributions registered by a card's chart and table actions. */
export function mergeCardContributions(
  contributions: readonly CardExportContribution[],
): MergedCardExport {
  let chart: ChartMenuActions | null = null;
  let table: TableMenuActions | null = null;
  let density: DensityMenuToggle | null = null;
  const statuses: string[] = [];

  for (const contribution of contributions) {
    if (contribution.chart) chart = { ...(chart ?? {}), ...contribution.chart };
    if (contribution.table) table = { ...(table ?? {}), ...contribution.table };
    if (contribution.density) density = contribution.density;
    const status = contribution.status?.trim();
    if (status) statuses.push(status);
  }

  return { chart, table, density, status: statuses.join(" · ") };
}

/**
 * Build the menu for a card, in the fixed order: image actions, table actions, then the
 * toggles (compact rows, the dark-mode light background). Missing capabilities disappear, and
 * a separator is emitted only between two non-empty groups.
 */
export function buildCardMenuEntries(
  chart: ChartMenuActions | null,
  table: TableMenuActions | null,
  density: DensityMenuToggle | null = null,
): CardMenuEntry[] {
  const entries: CardMenuEntry[] = [];

  const imageItems: CardMenuEntry[] = [];
  if (chart?.downloadPng) {
    imageItems.push({
      kind: "action",
      id: "download-png",
      label: "Download PNG",
      title: "Download PNG: title, subtitle and chart at 2x",
      onSelect: chart.downloadPng,
    });
  }
  if (chart?.copyImage) {
    imageItems.push({
      kind: "action",
      id: "copy-image",
      label: "Copy image",
      title: "Copy image: pastes into a document or chat",
      onSelect: chart.copyImage,
    });
  }

  const tableItems: CardMenuEntry[] = [];
  if (table?.downloadCsv) {
    tableItems.push({
      kind: "action",
      id: "download-csv",
      label: "Download CSV",
      title: "Download CSV: raw numbers, UTF-8 with BOM",
      onSelect: table.downloadCsv,
    });
  }
  if (table?.copyTable) {
    tableItems.push({
      kind: "action",
      id: "copy-table",
      label: "Copy as table",
      title: "Copy table: tab-separated, pastes into a spreadsheet",
      onSelect: table.copyTable,
    });
  }

  entries.push(...imageItems);
  if (imageItems.length > 0 && tableItems.length > 0) {
    entries.push({ kind: "separator", id: "separator-image-table" });
  }
  entries.push(...tableItems);

  const toggles: CardMenuEntry[] = [];
  if (density) {
    toggles.push({
      kind: "checkbox",
      id: "compact-rows",
      label: "Compact rows",
      title: "Fit more rows on the screen, in every table",
      checked: density.compact,
      onChange: density.onChange,
    });
  }
  if (chart?.lightBackground) {
    toggles.push({
      kind: "checkbox",
      id: "light-background",
      label: "Light background for images",
      title: "Export with a light background",
      checked: chart.lightBackground.checked,
      onChange: chart.lightBackground.onChange,
    });
  }

  if (entries.length > 0 && toggles.length > 0) {
    entries.push({ kind: "separator", id: "separator-toggles" });
  }
  entries.push(...toggles);

  return entries;
}

/** Only actions and checkboxes take focus; separators are skipped by keyboard navigation. */
export function focusableMenuEntries(
  entries: readonly CardMenuEntry[],
): Array<CardMenuAction | CardMenuCheckbox> {
  return entries.filter(
    (entry): entry is CardMenuAction | CardMenuCheckbox => entry.kind !== "separator",
  );
}
