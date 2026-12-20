/**
 * Clipboard text (plan chunk 4.1, §4.6: "Copy table" pastes into spreadsheets).
 *
 * One wrapper so components never touch `navigator.clipboard` directly: it can be absent
 * (an insecure context) and `writeText` can reject (the user denied permission). Both
 * become `false`, which the caller turns into a visible "Copy failed".
 */
export async function copyText(text: string): Promise<boolean> {
  const clipboard = typeof navigator === "undefined" ? undefined : navigator.clipboard;
  if (!clipboard || typeof clipboard.writeText !== "function") return false;
  try {
    await clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Whether the browser can put an image on the clipboard (`ClipboardItem` is missing in some). */
export function canCopyImage(): boolean {
  return (
    typeof ClipboardItem !== "undefined" &&
    typeof navigator !== "undefined" &&
    typeof navigator.clipboard?.write === "function"
  );
}

/** Put a PNG `blob` on the clipboard; `false` when unsupported or the write is refused. */
export async function copyImage(blob: Blob): Promise<boolean> {
  if (!canCopyImage()) return false;
  try {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
    return true;
  } catch {
    return false;
  }
}
