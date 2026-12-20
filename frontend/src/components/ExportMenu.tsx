/**
 * The header's "Export" menu (plan chunk 4.3, §3.2): print the tab, or download every table
 * on screen as CSV. A menu button in the WAI-ARIA sense: `aria-haspopup`, `aria-expanded`,
 * Escape and a click outside close it, Up/Down/Home/End move between the items.
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactElement } from "react";

import { downloadBlob } from "../lib/download";
import { DOWNLOAD_GAP_MS, csvFiles } from "../lib/exportAll";
import { printPage } from "../lib/print";
import { Chevron } from "./Chevron";
import { nextMenuIndex } from "./exportMenu";
import { useExportRegistry } from "./exportRegistry";
import "./export.css";

export function ExportMenu(): ReactElement {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState("");
  const root = useRef<HTMLDivElement | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const items = useRef<Array<HTMLButtonElement | null>>([]);
  const registry = useExportRegistry();
  const menuId = useId();

  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (event: PointerEvent): void => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [open]);

  useEffect(() => {
    if (open) items.current[0]?.focus();
  }, [open]);

  const close = (refocus: boolean): void => {
    setOpen(false);
    if (refocus) trigger.current?.focus();
  };

  const print = (): void => {
    close(true);
    void printPage();
  };

  const downloadAll = async (): Promise<void> => {
    close(true);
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

  const onMenuKey = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === "Escape") {
      event.preventDefault();
      close(true);
      return;
    }
    if (event.key === "Tab") {
      setOpen(false);
      return;
    }
    const count = items.current.length;
    const current = items.current.findIndex((item) => item === document.activeElement);
    const next = nextMenuIndex(event.key, current, count);
    if (next === null) return;
    event.preventDefault();
    items.current[next]?.focus();
  };

  const onTriggerKey = (event: KeyboardEvent<HTMLButtonElement>): void => {
    if (event.key === "ArrowDown" && !open) {
      event.preventDefault();
      setOpen(true);
    }
  };

  return (
    <div className="export-menu" ref={root}>
      <button
        type="button"
        className="button export-menu-trigger"
        ref={trigger}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={onTriggerKey}
      >
        Export
        <Chevron />
      </button>
      {open ? (
        <div className="export-menu-list" role="menu" id={menuId} onKeyDown={onMenuKey}>
          <button
            type="button"
            role="menuitem"
            ref={(node) => {
              items.current[0] = node;
            }}
            onClick={print}
          >
            Print / Save as PDF (this tab)
          </button>
          <button
            type="button"
            role="menuitem"
            ref={(node) => {
              items.current[1] = node;
            }}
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
