/**
 * File downloads without a server (plan chunk 4.1, §4.6).
 *
 * `URL.createObjectURL` plus a temporary `<a download>` click is allowed by the CSP
 * (`default-src 'self'`) where a `data:` URL would not be. The object URL is revoked once
 * the browser has had a chance to start the download.
 */

/**
 * Save `blob` under `filename` through a throwaway anchor in the document.
 *
 * The anchor is removed and the object URL revoked on the next macro task: revoking in the
 * same tick can cancel the download in some browsers.
 */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.style.display = "none";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
