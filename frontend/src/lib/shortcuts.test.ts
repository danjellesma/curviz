import { describe, expect, it } from "vitest";

import { shortcutFor, takesText } from "./shortcuts";
import type { ShortcutInput } from "./shortcuts";

function press(key: string, overrides: Partial<ShortcutInput> = {}) {
  return shortcutFor({
    key,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    typing: false,
    overlayOpen: false,
    ...overrides,
  });
}

describe("shortcutFor", () => {
  it("maps / to search and f to the filter picker", () => {
    expect(press("/")).toBe("search");
    expect(press("f")).toBe("filter");
    expect(press("g")).toBeNull();
    expect(press("Enter")).toBeNull();
  });

  it("accepts Shift+/ and Caps Lock, but not Shift+F", () => {
    expect(press("/", { shiftKey: true })).toBe("search");
    expect(press("F")).toBe("filter");
    expect(press("F", { shiftKey: true })).toBeNull();
  });

  it("leaves modified keys to the browser", () => {
    for (const modifier of ["ctrlKey", "metaKey", "altKey"] as const) {
      expect(press("f", { [modifier]: true })).toBeNull();
      expect(press("/", { [modifier]: true })).toBeNull();
    }
  });

  it("does nothing while typing or while a dialog or menu is open", () => {
    expect(press("f", { typing: true })).toBeNull();
    expect(press("/", { overlayOpen: true })).toBeNull();
  });
});

describe("takesText", () => {
  it("is true for text fields, selects and editable content", () => {
    expect(takesText({ tagName: "INPUT", type: "search" })).toBe(true);
    expect(takesText({ tagName: "INPUT", type: "date" })).toBe(true);
    expect(takesText({ tagName: "INPUT" })).toBe(true);
    expect(takesText({ tagName: "TEXTAREA" })).toBe(true);
    expect(takesText({ tagName: "SELECT" })).toBe(true);
    expect(takesText({ tagName: "DIV", isContentEditable: true })).toBe(true);
  });

  it("is false for buttons, checkboxes and plain elements", () => {
    expect(takesText({ tagName: "BUTTON" })).toBe(false);
    expect(takesText({ tagName: "INPUT", type: "checkbox" })).toBe(false);
    expect(takesText({ tagName: "BODY" })).toBe(false);
  });
});
