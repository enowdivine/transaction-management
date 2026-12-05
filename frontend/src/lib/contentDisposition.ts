/**
 * Reads the filename out of a `Content-Disposition` header.
 *
 * The export endpoint names its file after the filters that produced it, as in
 * `transactions-2026-12-05-pending-search-douala.csv`. That is the whole reason
 * the client bothers to read this header instead of inventing a name: the
 * server knows what is in the file, and a reviewer with four exports sitting in
 * one downloads folder needs them told apart.
 *
 * ── WHY THE VALUE IS SANITISED ─────────────────────────────────────────────
 * It lands in an anchor's `download` attribute, which is to say it becomes a
 * filename on somebody's disk. Browsers do defend themselves here, but a client
 * that forwards `../../.bashrc` because the server said so is trusting the
 * wrong party. Anything carrying a path separator is reduced to its last
 * segment, and a value that reduces to nothing usable returns null so the
 * caller falls back to a name of its own.
 */

/*
 * RFC 6266 allows both `filename` and the extended `filename*`, and says the
 * extended form wins where a client understands it. This API only ever sends
 * the plain quoted form, so the extended branch is defence against a proxy or
 * a future server that does otherwise, not a code path this app exercises.
 */
const EXTENDED_PARAM = /filename\*\s*=\s*([^;]+)/i;
const QUOTED_PARAM = /filename\s*=\s*"((?:[^"\\]|\\.)*)"/i;
const BARE_PARAM = /filename\s*=\s*([^;]+)/i;

export function filenameFromContentDisposition(header: string | null): string | null {
  if (header === null) return null;

  const extended = EXTENDED_PARAM.exec(header)?.[1];
  if (extended !== undefined) {
    const decoded = decodeExtended(extended.trim());
    if (decoded !== null) return sanitise(decoded);
  }

  const quoted = QUOTED_PARAM.exec(header)?.[1];
  // Unescape the backslash pairs a quoted-string is allowed to carry, so a
  // name containing a quote survives rather than being truncated at it.
  if (quoted !== undefined) return sanitise(quoted.replace(/\\(.)/g, '$1'));

  const bare = BARE_PARAM.exec(header)?.[1];
  if (bare !== undefined) return sanitise(bare.trim());

  return null;
}

/** `UTF-8''transactions%20all.csv` to `transactions all.csv`. */
function decodeExtended(value: string): string | null {
  const parts = value.split("'");
  // charset'language'value. Fewer than three segments is not the extended
  // form at all, so it falls through to the plain parameter beside it.
  const charset = parts[0];
  if (parts.length < 3 || charset === undefined) return null;

  /*
   * Only the charsets this runtime can actually decode. ISO-8859-1 is
   * permitted by the RFC, and decodeURIComponent would turn its high bytes
   * into mojibake or throw; falling through to the plain `filename` parameter
   * is a better answer than a confidently wrong name.
   */
  const normalised = charset.toLowerCase();
  if (normalised !== 'utf-8' && normalised !== 'us-ascii' && normalised !== '') return null;

  try {
    // Re-join on the apostrophe: only the first two are delimiters, and a
    // filename is allowed to contain one.
    return decodeURIComponent(parts.slice(2).join("'"));
  } catch {
    // A malformed percent escape. The header is not trustworthy, so the
    // caller names the file itself.
    return null;
  }
}

function sanitise(raw: string): string | null {
  // Control characters are stripped before the path split, so a name made
  // entirely of them cannot survive as a non-empty string.
  // eslint-disable-next-line no-control-regex
  const printable = raw.replace(/[\u0000-\u001f\u007f]/g, '');
  // Both separators, because the header may have been written on one platform
  // and the file saved on another.
  const segments = printable.split(/[/\\]/);
  const name = (segments[segments.length - 1] ?? '').trim();

  if (name === '' || name === '.' || name === '..') return null;
  return name;
}
