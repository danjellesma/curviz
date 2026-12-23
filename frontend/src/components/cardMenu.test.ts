import { describe, expect, it, vi } from "vitest";

import {
  buildCardMenuEntries,
  focusableMenuEntries,
  mergeCardContributions,
  type CardMenuEntry,
} from "./cardMenu";

const chartAll = {
  downloadPng: vi.fn(),
  copyImage: vi.fn(),
  lightBackground: { checked: false, onChange: vi.fn() },
};

const tableAll = {
  downloadCsv: vi.fn(),
  copyTable: vi.fn(),
};

function labels(entries: CardMenuEntry[]): string[] {
  return entries.map((entry) => (entry.kind === "separator" ? "sep" : entry.label));
}

describe("buildCardMenuEntries", () => {
  it("orders image actions, a separator, table actions, then the dark-mode toggle", () => {
    const entries = buildCardMenuEntries(chartAll, tableAll);
    expect(entries.map((entry) => entry.kind)).toEqual([
      "action",
      "action",
      "separator",
      "action",
      "action",
      "separator",
      "checkbox",
    ]);
    expect(labels(entries)).toEqual([
      "Download PNG",
      "Copy image",
      "sep",
      "Download CSV",
      "Copy as table",
      "sep",
      "Light background for images",
    ]);
  });

  it("omits the checkbox and its separator in light mode", () => {
    const entries = buildCardMenuEntries({ downloadPng: chartAll.downloadPng }, tableAll);
    expect(labels(entries)).toEqual([
      "Download PNG",
      "sep",
      "Download CSV",
      "Copy as table",
    ]);
    expect(entries.some((entry) => entry.kind === "checkbox")).toBe(false);
  });

  it("omits capabilities that are not offered", () => {
    const entries = buildCardMenuEntries(
      { downloadPng: chartAll.downloadPng },
      { copyTable: tableAll.copyTable },
    );
    expect(labels(entries)).toEqual(["Download PNG", "sep", "Copy as table"]);

    const copyOnly = buildCardMenuEntries({ copyImage: chartAll.copyImage }, null);
    expect(labels(copyOnly)).toEqual(["Copy image"]);
  });

  it("has no leading separator for a table-only menu", () => {
    const entries = buildCardMenuEntries(null, tableAll);
    expect(labels(entries)).toEqual(["Download CSV", "Copy as table"]);
  });

  it("separates a chart-only dark-mode toggle from the image actions", () => {
    const entries = buildCardMenuEntries(chartAll, null);
    expect(labels(entries)).toEqual([
      "Download PNG",
      "Copy image",
      "sep",
      "Light background for images",
    ]);
  });

  it("puts compact rows first among the toggles, only when a table is shown", () => {
    const onChange = vi.fn();
    const entries = buildCardMenuEntries(chartAll, tableAll, { compact: true, onChange });
    expect(labels(entries).slice(-3)).toEqual([
      "sep",
      "Compact rows",
      "Light background for images",
    ]);
    const item = entries.find((entry) => entry.id === "compact-rows");
    if (item?.kind !== "checkbox") throw new Error("missing checkbox");
    expect(item.checked).toBe(true);
    item.onChange(false);
    expect(onChange).toHaveBeenCalledWith(false);
    expect(labels(buildCardMenuEntries(null, null, { compact: false, onChange }))).toEqual([
      "Compact rows",
    ]);
  });

  it("returns no entries when nothing is available", () => {
    expect(buildCardMenuEntries(null, null)).toEqual([]);
    expect(buildCardMenuEntries({}, {})).toEqual([]);
  });

  it("keeps the handlers and checkbox state from the source actions", () => {
    const entries = buildCardMenuEntries(chartAll, tableAll);
    const action = (id: string): Extract<CardMenuEntry, { kind: "action" }> => {
      const found = entries.find((entry) => entry.id === id);
      if (!found || found.kind !== "action") throw new Error(`missing action ${id}`);
      return found;
    };
    void action("download-png").onSelect();
    void action("download-csv").onSelect();
    expect(chartAll.downloadPng).toHaveBeenCalledOnce();
    expect(tableAll.downloadCsv).toHaveBeenCalledOnce();

    const checkbox = entries.find((entry) => entry.kind === "checkbox");
    if (!checkbox || checkbox.kind !== "checkbox") throw new Error("missing checkbox");
    expect(checkbox.checked).toBe(false);
    checkbox.onChange(true);
    expect(chartAll.lightBackground.onChange).toHaveBeenCalledWith(true);
  });
});

describe("focusableMenuEntries", () => {
  it("skips separators", () => {
    const entries = buildCardMenuEntries(chartAll, tableAll);
    const focusable = focusableMenuEntries(entries);
    expect(focusable).toHaveLength(5);
    expect(focusable.map((entry) => entry.kind)).toEqual([
      "action",
      "action",
      "action",
      "action",
      "checkbox",
    ]);
  });
});

describe("mergeCardContributions", () => {
  it("merges chart and table contributions and joins non-empty statuses", () => {
    const merged = mergeCardContributions([
      { chart: { downloadPng: chartAll.downloadPng }, status: "Copied" },
      { table: { downloadCsv: tableAll.downloadCsv }, status: " " },
      { status: "Image failed" },
    ]);
    expect(merged.chart?.downloadPng).toBe(chartAll.downloadPng);
    expect(merged.table?.downloadCsv).toBe(tableAll.downloadCsv);
    expect(merged.status).toBe("Copied · Image failed");
  });

  it("returns null sections and an empty status when nothing is registered", () => {
    expect(mergeCardContributions([])).toEqual({
      chart: null,
      table: null,
      density: null,
      status: "",
    });
  });
});
