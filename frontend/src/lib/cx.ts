/**
 * Minimal class joiner. A 30 line utility beats a dependency here, and it keeps
 * conditional Tailwind classes readable at the call site.
 */
export function cx(...values: Array<string | false | null | undefined>): string {
  return values.filter((value): value is string => Boolean(value)).join(' ');
}
