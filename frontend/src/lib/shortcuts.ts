/**
 * The page's single-key shortcuts: `/` focuses the search field of the current tab, `f` opens
 * the "+ Filter" picker. `shortcutFor` decides and is pure; `handleShortcut` reads the page and
 * acts. A key does nothing while the user is typing, with a modifier held (those belong to the
 * browser), or while a dialog or menu is open.
 */
export type Shortcut = "search" | "filter";

export interface ShortcutInput {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  /** The key goes to a text field, a select or editable content. */
  typing: boolean;
  /** A dialog, popover or menu is open. */
  overlayOpen: boolean;
}

export function shortcutFor(input: ShortcutInput): Shortcut | null {
  if (input.ctrlKey || input.metaKey || input.altKey) return null;
  if (input.typing || input.overlayOpen) return null;
  // Shift is allowed for "/": several keyboard layouts need it.
  if (input.key === "/") return "search";
  // "F" without Shift is Caps Lock.
  if (input.key.toLowerCase() === "f" && !input.shiftKey) return "filter";
  return null;
}

/** Inputs that take no text, so a letter pressed on them is not typing. */
const NON_TEXT_INPUTS = new Set(["button", "checkbox", "file", "radio", "reset", "submit"]);

/** Whether a focused element of this kind consumes letters. */
export function takesText(element: {
  tagName: string;
  type?: string;
  isContentEditable?: boolean;
}): boolean {
  if (element.isContentEditable) return true;
  switch (element.tagName.toLowerCase()) {
    case "textarea":
    case "select":
      return true;
    case "input":
      return !NON_TEXT_INPUTS.has(element.type ?? "text");
    default:
      return false;
  }
}

const OVERLAYS = '[role="dialog"], [role="alertdialog"], [role="menu"], dialog[open]';

export function handleShortcut(event: KeyboardEvent): void {
  if (event.defaultPrevented || event.repeat || event.isComposing) return;
  const shortcut = shortcutFor({
    key: event.key,
    ctrlKey: event.ctrlKey,
    metaKey: event.metaKey,
    altKey: event.altKey,
    shiftKey: event.shiftKey,
    typing: event.target instanceof HTMLElement && takesText(event.target),
    overlayOpen: document.querySelector(OVERLAYS) !== null,
  });
  if (shortcut === null) return;

  if (shortcut === "search") {
    const field = document.querySelector<HTMLInputElement>('.tab-panel input[type="search"]');
    if (!field) return;
    event.preventDefault();
    field.focus();
    field.select();
    return;
  }

  const button = document.querySelector<HTMLButtonElement>(".filter-bar .add-filter-button");
  if (!button) return;
  event.preventDefault();
  button.click();
}
