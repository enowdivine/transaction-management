import { Transform } from 'class-transformer';

/**
 * `@BlankAsAbsent()`: a query parameter that arrived empty means the caller is
 * not using it.
 *
 * ═══════════════════════════════════════════════════════════════════════════
 *  THE INCONSISTENCY THIS FIXES
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * `GET /transactions?search=&status=&page=` is one request, and before this
 * decorator the four optional query parameters answered it four different ways:
 *
 *   search=   200, no filter applied, because '' is falsy and the where-clause
 *             builder skipped it
 *   status=   400 "status must be one of the following values: ..."
 *   sort=     400 "sort must be one of: ..."
 *   page=     400 "page must not be less than 1", which is not what the caller
 *             got wrong: it sent no page at all
 *
 * Nothing justified the difference. It was a consequence of which validator
 * happened to be on which field, and `page` even produced a message describing
 * a rule the request had not broken.
 *
 * ── WHY ABSENT RATHER THAN A 400 ──────────────────────────────────────────
 * Because that is what the request means. A dashboard with a cleared filter
 * serialises to `status=`: URLSearchParams, Axios, jQuery and every HTML form
 * emit the key with an empty value rather than dropping it, so "empty" is the
 * ordinary wire spelling of "not filtering on this". Rejecting it would make
 * the common case an error, and the alternative of making every client strip
 * empty parameters is a rule enforced nowhere.
 *
 * This is not a silent repair of bad input. An empty value carries no
 * information to misread, so there is nothing to guess at: the field falls
 * back to its documented default, and the response's `meta` states the page
 * and page size actually used.
 *
 * ── WHY QUERY PARAMETERS ONLY, AND NOT BODIES ─────────────────────────────
 * A JSON body can express absence directly, by omitting the key or sending
 * null, so it has no need for an empty-string convention. `{"currency": ""}`
 * really is a mistake and stays a 400.
 */
export function BlankAsAbsent(): PropertyDecorator {
  return Transform(
    ({
      value,
      obj,
      key,
    }: {
      value: unknown;
      obj: Record<string, unknown>;
      key: string;
    }) =>
      /* ── WHY THE RAW VALUE IS READ BACK OFF `obj` ──────────────────────
         class-transformer applies `@Type(() => Number)` BEFORE a custom
         transform, so on `page` and `pageSize` the `value` handed to this
         function is already `Number('')`, which is 0 and indistinguishable
         from a real `?page=0`. `obj` is the untouched query object, so it is
         the only place the original text still exists. */
      isBlank(obj[key]) ? undefined : value,
  );
}

/**
 * Whitespace counts as blank. `?search=%20` is a caller that sent nothing and
 * a space, and treating it as a search term would return an arbitrary subset
 * of the table while looking like a deliberate filter.
 */
function isBlank(raw: unknown): boolean {
  return typeof raw === 'string' && raw.trim().length === 0;
}
