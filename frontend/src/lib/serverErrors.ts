/**
 * Splits a server validation payload into per-field and form-level messages.
 *
 * class-validator emits messages that begin with the property name, for example
 * "amountMinor must be a positive integer". Matching on that prefix lets each
 * message land under the field it is about, which is where a user looks for it.
 *
 * It is a heuristic, so it fails safe: anything that does not match a known
 * field stays in `formMessages` and is still shown. No message is ever dropped.
 */
export interface GroupedServerMessages<TField extends string> {
  fieldMessages: Partial<Record<TField, string[]>>;
  formMessages: string[];
}

export function groupServerMessages<TField extends string>(
  messages: string[],
  fields: readonly TField[],
): GroupedServerMessages<TField> {
  const fieldMessages: Partial<Record<TField, string[]>> = {};
  const formMessages: string[] = [];

  for (const message of messages) {
    const field = fields.find((candidate) => startsWithField(message, candidate));
    if (field === undefined) {
      formMessages.push(message);
      continue;
    }
    const existing = fieldMessages[field] ?? [];
    fieldMessages[field] = [...existing, message];
  }

  return { fieldMessages, formMessages };
}

function startsWithField(message: string, field: string): boolean {
  // Word boundary check, so "description" does not swallow a message about a
  // hypothetical "descriptionLabel".
  const lowered = message.toLowerCase();
  const lowerField = field.toLowerCase();
  if (!lowered.startsWith(lowerField)) return false;
  const next = lowered.charAt(lowerField.length);
  return next === '' || next === ' ' || next === '.';
}
