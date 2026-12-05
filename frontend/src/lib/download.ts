/**
 * Saves a blob the browser already holds.
 *
 * ── WHY AN ANCHOR AND NOT A NAVIGATION ─────────────────────────────────────
 * The file was fetched rather than linked to, so that a failure could be
 * reported as a failure (see requestFile). That leaves the bytes in memory
 * with no download attached to them, and a synthetic anchor carrying the
 * `download` attribute is the only way to hand them to the browser's own
 * download machinery without a dependency. It is the standard shape of this
 * operation, not a trick.
 *
 * The anchor is never in the document for longer than the click, and the
 * object URL is revoked immediately after: an unrevoked one pins the whole
 * blob in memory until the tab closes, and a reviewer exporting a filtered
 * queue repeatedly through an afternoon would accumulate every copy.
 */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    /*
     * Appended to the document before the click. A detached anchor works in
     * Chrome and does nothing in Firefox, which only dispatches the download
     * for an element that is in the tree.
     */
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    /*
     * Safe to revoke synchronously: the click has already started the
     * download, and the browser keeps its own reference to the blob for the
     * duration of it. Deferring this behind a timeout is a common
     * cargo-culted workaround for a bug that no longer exists, and it leaks
     * the URL if the tab is closed in between.
     */
    URL.revokeObjectURL(url);
  }
}
