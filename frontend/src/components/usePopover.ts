/**
 * The open state of a button's popover, and the ways out of one: Escape closes it and returns
 * focus to the button, a press outside closes it and leaves focus where the press puts it, and
 * the button itself toggles. `useMenu` adds the keyboard movement of a menu.
 *
 * There is no portal and no inline positioning (CSP `default-src 'self'`): the popover is an
 * absolutely positioned sibling of the button inside the element that takes `rootRef`.
 */
import {
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
} from "react";

import { nextRovingIndex } from "../lib/roving";

export interface PopoverOptions {
  /** Runs when the button opens the popover, to set up its draft. */
  onOpen?: () => void;
  /** Runs however the popover closes, to drop its draft. */
  onClose?: () => void;
}

export interface Popover {
  open: boolean;
  /** Open without the button, e.g. for a chip that edits its filter; `onOpen` does not run. */
  show: () => void;
  /** Close; focus returns to the button unless `refocus` is false. */
  close: (refocus?: boolean) => void;
  /** For the element around the button and the popover. */
  rootRef: RefObject<HTMLDivElement | null>;
  /** For the button. */
  triggerProps: {
    ref: RefObject<HTMLButtonElement | null>;
    "aria-haspopup": "dialog" | "menu";
    "aria-expanded": boolean;
    "aria-controls": string | undefined;
    onClick: () => void;
  };
  /** For the popover. */
  popoverProps: { id: string; role: "dialog" | "menu" };
}

export function usePopover(
  { onOpen, onClose }: PopoverOptions = {},
  role: "dialog" | "menu" = "dialog",
): Popover {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const id = useId();

  const close = (refocus = true): void => {
    setOpen(false);
    onClose?.();
    if (refocus) triggerRef.current?.focus();
  };

  const onKeyDown = useEffectEvent((event: KeyboardEvent): void => {
    if (event.key !== "Escape") return;
    // Some browsers also leave full screen on Escape.
    event.preventDefault();
    close();
  });
  const onPointerDown = useEffectEvent((event: PointerEvent): void => {
    if (!rootRef.current?.contains(event.target as Node)) close(false);
  });

  // On `document`, so Escape works wherever focus is; only while open.
  useEffect(() => {
    if (!open) return undefined;
    const keydown = (event: KeyboardEvent): void => onKeyDown(event);
    const pointerdown = (event: PointerEvent): void => onPointerDown(event);
    document.addEventListener("keydown", keydown);
    document.addEventListener("pointerdown", pointerdown);
    return () => {
      document.removeEventListener("keydown", keydown);
      document.removeEventListener("pointerdown", pointerdown);
    };
  }, [open]);

  return {
    open,
    show: () => setOpen(true),
    close,
    rootRef,
    triggerProps: {
      ref: triggerRef,
      "aria-haspopup": role,
      "aria-expanded": open,
      "aria-controls": open ? id : undefined,
      onClick: () => {
        if (open) {
          close();
          return;
        }
        onOpen?.();
        setOpen(true);
      },
    },
    popoverProps: { id, role },
  };
}

export interface Menu extends Omit<Popover, "triggerProps" | "popoverProps" | "show"> {
  triggerProps: Popover["triggerProps"] & {
    onKeyDown: (event: ReactKeyboardEvent<HTMLButtonElement>) => void;
  };
  menuProps: Popover["popoverProps"] & {
    ref: RefObject<HTMLDivElement | null>;
    onKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) => void;
  };
}

/** The menu's items in order, whatever separators sit between them. */
function menuItems(menu: HTMLElement | null): HTMLElement[] {
  return [...(menu?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? [])];
}

/**
 * A WAI-ARIA menu button on top of `usePopover`: Down on the button opens the menu, focus
 * lands on the first item, Up/Down/Home/End move between the items and Tab closes it.
 */
export function useMenu(): Menu {
  const { show, popoverProps, triggerProps, ...popover } = usePopover({}, "menu");
  const { open, close } = popover;
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open) menuItems(menuRef.current)[0]?.focus();
  }, [open]);

  return {
    ...popover,
    triggerProps: {
      ...triggerProps,
      onKeyDown: (event) => {
        if (event.key !== "ArrowDown" || open) return;
        event.preventDefault();
        show();
      },
    },
    menuProps: {
      ...popoverProps,
      ref: menuRef,
      onKeyDown: (event) => {
        if (event.key === "Tab") {
          close(false);
          return;
        }
        const items = menuItems(menuRef.current);
        const current = items.findIndex((item) => item === document.activeElement);
        const next = nextRovingIndex(event.key, current, items.length, "vertical");
        if (next === null) return;
        event.preventDefault();
        items[next].focus();
      },
    },
  };
}
