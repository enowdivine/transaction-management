import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { CURRENCIES, type CreateTransactionInput, type Currency } from '../../api/types';
import {
  amountPattern,
  amountPlaceholder,
  getCurrencyDecimals,
  parseMajorToMinor,
} from '../../lib/money';
import { groupServerMessages } from '../../lib/serverErrors';
import { Alert } from '../ui/Alert';
import { Button } from '../ui/Button';
import { Field } from '../ui/Field';
import { fieldDescriptionIds } from '../ui/fieldIds';
import { Select, type SelectOption } from '../ui/Select';
import { INPUT_CLASS, TEXTAREA_CLASS } from '../ui/controls';

/** The field names the API uses, for mapping server messages back onto inputs. */
const SERVER_FIELDS = ['amountMinor', 'currency', 'description'] as const;
type ServerField = (typeof SERVER_FIELDS)[number];

interface TransactionFormProps {
  onSubmit: (input: CreateTransactionInput) => void;
  submitting: boolean;
  /** Normalised server messages, already flattened from string or string[]. */
  serverMessages: string[];
  onCancel: () => void;
}

const DEFAULT_CURRENCY: Currency = 'XAF';

/**
 * How long the "that character was refused" note stays. Long enough to be read
 * at typing speed, short enough that it is gone before the user has finished
 * correcting the value and would otherwise be looking at a stale complaint.
 */
const REFUSAL_NOTE_MS = 5000;

/** The code is the label: an operator reads XAF, not "Central African CFA franc". */
const CURRENCY_OPTIONS: ReadonlyArray<SelectOption<Currency>> = CURRENCIES.map((code) => ({
  value: code,
  label: code,
}));

/**
 * The amount field's rule, as a message.
 *
 * ── THE FIELD'S REAL PROBLEM ───────────────────────────────────────────────
 * The amount is typed in major units, and whether a major unit even HAS a
 * fractional part is decided by the currency next to it. XAF and XOF have no
 * minor unit, so "1500.50 XAF" is not an amount with an unusual precision, it
 * is not an amount. Which makes this rule a function of two inputs, and makes
 * a stored error message wrong the instant the second one changes.
 *
 * So it is derived, here, from the current pair, and there is no state holding
 * a message that the currency dropdown can invalidate behind its back.
 *
 * `minor` is passed in rather than recomputed, so the message and the value
 * that will actually be sent are produced by one call to parseMajorToMinor and
 * cannot disagree about whether the input parses.
 */
function amountRuleMessage(
  amount: string,
  currency: Currency,
  minor: string | null,
): string | null {
  if (amount.trim() === '') return null;

  const decimals = getCurrencyDecimals(currency);
  if (minor === null) {
    return decimals === 0
      ? `${currency} has no minor unit, so the amount must be a whole number.`
      : `Enter an amount with at most ${decimals} decimal places.`;
  }

  // Mirrors the server: amountMinor must be greater than zero. Tested on the
  // minor-unit string rather than a parsed number, because "0.00" and "0" and
  // "000" are the same rejection and none of them should become a float first.
  if (/^0+$/.test(minor)) return 'Amount must be greater than zero.';

  return null;
}

export function TransactionForm({
  onSubmit,
  submitting,
  serverMessages,
  onCancel,
}: TransactionFormProps) {
  // The amount is entered in major units because that is how a human says it,
  // and converted to minor units on submit. The conversion is string based, so
  // "1500.25" becomes "150025" without ever being a float.
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState<Currency>(DEFAULT_CURRENCY);
  const [description, setDescription] = useState('');
  /*
   * When to START showing the amount's message, not what the message is.
   *
   * Complaining on the first keystroke of "1500.25" is nagging: every prefix of
   * a valid amount is briefly invalid. So the message waits for the field to be
   * left, or for a submit, and from then on it updates live, which means it
   * disappears the moment the value becomes good rather than at the next blur.
   */
  const [amountTouched, setAmountTouched] = useState(false);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  /*
   * A decimal separator that was refused, reported back.
   *
   * Refusing the keystroke silently is the dangerous half of the behaviour. A
   * reviewer typing "1500.50" into XAF gets "150050" in the box, because the
   * point never arrived and the digits ran together: a hundred times the amount
   * they meant, looking entirely plausible. Saying so is what makes the
   * refusal a correction rather than a trap, and because it goes through the
   * field's error slot it is announced as well as shown, which is the only way
   * a screen reader user can perceive a keystroke that did not land.
   */
  const [refusedSeparator, setRefusedSeparator] = useState<string | null>(null);
  const refusalTimer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (refusalTimer.current !== null) window.clearTimeout(refusalTimer.current);
    },
    [],
  );

  const decimals = getCurrencyDecimals(currency);
  const amountMinorPreview = useMemo(() => parseMajorToMinor(amount, currency), [amount, currency]);

  const { fieldMessages, formMessages } = useMemo(
    () => groupServerMessages<ServerField>(serverMessages, SERVER_FIELDS),
    [serverMessages],
  );

  const amountIssue =
    amount.trim() === ''
      ? submitAttempted
        ? 'Enter an amount.'
        : null
      : amountRuleMessage(amount, currency, amountMinorPreview);

  /**
   * Mirrors the server rules: amountMinor must be an integer greater than zero,
   * and the currency must be one of the supported codes. Currency needs no
   * check of its own here, because the Select is typed to Currency and its
   * options come from CURRENCIES, so an unsupported code cannot reach it.
   */
  function validate(): CreateTransactionInput | null {
    setSubmitAttempted(true);
    // The message is derived from the same call, so there is nothing to set:
    // marking the attempt is enough to reveal it.
    if (amountMinorPreview === null || /^0+$/.test(amountMinorPreview)) return null;

    const trimmedDescription = description.trim();
    return {
      amountMinor: amountMinorPreview,
      currency,
      // Omit rather than send an empty string: description is optional, and ""
      // is a value, not an absence.
      ...(trimmedDescription === '' ? {} : { description: trimmedDescription }),
    };
  }

  /** Reports the refused separator, and takes the note down again by itself. */
  function noteRefusal() {
    setRefusedSeparator(
      `${currency} has no minor unit, so the decimal point was not accepted. Check the amount.`,
    );
    if (refusalTimer.current !== null) window.clearTimeout(refusalTimer.current);
    refusalTimer.current = window.setTimeout(() => {
      setRefusedSeparator(null);
      refusalTimer.current = null;
    }, REFUSAL_NOTE_MS);
  }

  function clearRefusal() {
    if (refusalTimer.current !== null) window.clearTimeout(refusalTimer.current);
    refusalTimer.current = null;
    setRefusedSeparator(null);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    // Controlled submit, so Enter in a field behaves exactly like the button.
    event.preventDefault();
    const input = validate();
    if (input === null) return;
    onSubmit(input);
  }

  const clientAmountError = amountTouched || submitAttempted ? amountIssue : null;
  /*
   * A live rule violation outranks the refusal note, which outranks the
   * server's last word: the most recent and most specific thing wrong with the
   * field is the thing to say, and the slot holds one message.
   */
  const amountError = clientAmountError ?? refusedSeparator ?? fieldMessages.amountMinor?.join(' ');
  const currencyError = fieldMessages.currency?.join(' ');
  const descriptionError = fieldMessages.description?.join(' ');

  /*
   * The hint carries the currency's rule, not a generic sentence, and it says
   * the quiet part out loud for the zero-decimal case. A keystroke that is
   * refused with no explanation feels like a broken field, so the field
   * explains itself before the user reaches for the decimal point.
   */
  const amountHint =
    amountMinorPreview === null
      ? decimals === 0
        ? `${currency} has no minor unit. Whole numbers only, a decimal point is not accepted.`
        : `Entered in ${currency}, with up to ${decimals} decimal places.`
      : `Sent as ${amountMinorPreview} minor units.`;

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
      {formMessages.length > 0 ? (
        <Alert tone="error" title="The server rejected this transaction" messages={formMessages} />
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          htmlFor="amount"
          label="Amount"
          required
          {...(amountError ? { error: amountError } : {})}
          hint={amountHint}
        >
          <input
            id="amount"
            name="amount"
            type="text"
            // text + inputMode rather than type="number": a number input lets
            // the browser coerce and localise the value, and silently accepts
            // exponent notation such as 1e5.
            //
            // inputMode follows the currency, which is the practical half of
            // "the right step": a zero-decimal currency gets a keypad with no
            // decimal key at all, so the wrong character is not even offered.
            inputMode={decimals === 0 ? 'numeric' : 'decimal'}
            // The machine-readable granularity. See amountPattern for why this
            // rather than `step`.
            pattern={amountPattern(currency)}
            autoComplete="off"
            className={INPUT_CLASS}
            placeholder={amountPlaceholder(currency)}
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            onBlur={() => setAmountTouched(true)}
            onKeyDown={(event) => {
              if (decimals > 0) return;
              if (event.key !== '.' && event.key !== ',') return;
              // Modifier chords are the browser's, not ours.
              if (event.ctrlKey || event.metaKey || event.altKey) return;
              /*
               * The separator is refused outright for a currency with no minor
               * unit, so "1500." cannot be typed in XAF at all. Refusing the
               * keystroke is the one correction that is not a silent one: the
               * value the user can see is always the value that will be sent,
               * and nothing was rewritten underneath them.
               *
               * A paste deliberately gets through. Stripping characters out of
               * a pasted amount WOULD be silent, and would turn 1500.50 into
               * 150050, so a paste is answered by the message instead.
               */
              event.preventDefault();
              noteRefusal();
            }}
            aria-invalid={amountError !== undefined}
            aria-describedby={fieldDescriptionIds('amount', {
              hint: true,
              error: amountError !== undefined,
            })}
            required
          />
        </Field>

        <Field
          htmlFor="currency"
          label="Currency"
          required
          {...(currencyError ? { error: currencyError } : {})}
          hint={decimals === 0 ? 'Zero decimal currency.' : 'Two decimal currency.'}
        >
          <Select
            id="currency"
            label="Currency"
            className="w-full"
            formField={{ name: 'currency', value: currency }}
            options={CURRENCY_OPTIONS}
            value={currency}
            onChange={(next) => {
              setCurrency(next);
              /*
               * A currency change can invalidate an amount the user has not
               * finished with: 1500.50 is fine in USD and meaningless in XAF.
               * The message is derived, so it is already correct for the new
               * pair; this is what makes it visible straight away, instead of
               * waiting for a blur the user has no reason to perform.
               */
              if (amount.trim() !== '') setAmountTouched(true);
              // The note named the old currency's rule, which no longer applies.
              clearRefusal();
            }}
            invalid={currencyError !== undefined}
            describedBy={fieldDescriptionIds('currency', {
              hint: true,
              error: currencyError !== undefined,
            })}
          />
        </Field>
      </div>

      <Field
        htmlFor="description"
        label="Description"
        hint="Optional. Shown in the list and searchable."
        {...(descriptionError ? { error: descriptionError } : {})}
      >
        <textarea
          id="description"
          name="description"
          rows={3}
          className={TEXTAREA_CLASS}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          aria-invalid={descriptionError !== undefined}
          aria-describedby={fieldDescriptionIds('description', {
            hint: true,
            error: descriptionError !== undefined,
          })}
        />
      </Field>

      <div className="border-line mt-1 flex items-center gap-2 border-t pt-4">
        <Button type="submit" loading={submitting}>
          {submitting ? 'Creating…' : 'Create transaction'}
        </Button>
        <Button variant="ghost" onClick={onCancel} disabled={submitting}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
