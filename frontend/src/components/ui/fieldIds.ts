/**
 * Builds the aria-describedby value for a control. It lives next to Field, in
 * its own module, so the ids generated here and the ids Field renders cannot
 * drift apart while keeping Field a component-only file.
 */
export function fieldDescriptionIds(
  id: string,
  parts: { hint?: boolean; error?: boolean },
): string | undefined {
  const ids = [parts.hint ? `${id}-hint` : null, parts.error ? `${id}-error` : null].filter(
    (value): value is string => value !== null,
  );
  return ids.length > 0 ? ids.join(' ') : undefined;
}
