/**
 * The header's "Export" menu (plan chunk 4.3, §3.2): print the tab, or download every table
 * on screen as CSV. `useMenu` makes it a WAI-ARIA menu button.
 */
import { useState, type ReactElement } from "react";

import { downloadBlob } from "../lib/download";
import { DOWNLOAD_GAP_MS, csvFiles } from "../lib/exportAll";
import { printPage } from "../lib/print";
import { Chevron } from "./Chevron";
import { useExportRegistry } from "./exportRegistry";
import { useMenu } from "./usePopover";
import "./export.css";

export function ExportMenu(): ReactElement {
  const [status, setStatus] = useState("");
  const { open, close, rootRef, triggerProps, menuProps } = useMenu();
  const registry = useExportRegistry();

  const print = (): void => {
    close();
    void printPage();
  };

  const downloadAll = async (): Promise<void> => {
    close();
    const files = csvFiles(registry?.entries() ?? []);
    if (files.length === 0) {
      setStatus("No tables to download");
      return;
    }
    for (const [index, file] of files.entries()) {
      setStatus(`Downloading ${index + 1} of ${files.length}`);
      downloadBlob(new Blob([file.text], { type: "text/csv;charset=utf-8" }), file.filename);
      await new Promise((resolve) => window.setTimeout(resolve, DOWNLOAD_GAP_MS));
    }
    setStatus(`Downloaded ${files.length} ${files.length === 1 ? "file" : "files"}`);
    window.setTimeout(() => setStatus(""), 3000);
  };

  return (
    <div className="export-menu" ref={rootRef}>
      <button type="button" className="button export-menu-trigger" {...triggerProps}>
        Export
        <Chevron />
      </button>
      {open ? (
        <div className="export-menu-list" {...menuProps}>
          <button type="button" role="menuitem" onClick={print}>
            Print / Save as PDF (this tab)
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              void downloadAll();
            }}
          >
            Download all tables as CSV
          </button>
        </div>
      ) : null}
      <span className="export-menu-status" role="status">
        {status}
      </span>
    </div>
  );
}
