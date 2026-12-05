import type { ReactNode } from 'react';
import { cx } from '../../lib/cx';
import { AlertIcon } from './icons';

interface FieldProps {
  /** Must match the control's id: the label is tied to the input, not placed near it. */
  htmlFor: string;
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  children: ReactNode;
  className?: string;
}

export function Field({
  htmlFor,
  label,
  hint,
  error,
  required = false,
  children,
  className,
}: FieldProps) {
  const invalid = error !== undefined;

  return (
    <div className={cx('flex flex-col gap-1.5', className)}>
      <label
        htmlFor={htmlFor}
        className={cx(
          'flex items-center gap-1',
          /*
           * The caps micro-label, the same one the table heads its columns
           * with and the detail page names its facts with. It used to be a
           * 13px semibold sentence, which is the label every form framework
           * ships and which made the create page the one screen in the app
           * that named things differently from the other two.
           *
           * The two branches spell out the same treatment rather than
           * layering `text-rejected-ink` over the `label-caps` utility: both
           * are utilities of equal specificity and which one wins would be
           * decided by Tailwind's output order, which is not a thing a
           * component should bet on. If label-caps changes, change the
           * invalid branch with it.
           */
          invalid
            ? 'text-rejected-ink text-2xs font-semibold tracking-[0.1em] uppercase'
            : 'label-caps',
        )}
      >
        {label}
        {required ? (
          <span className="text-rejected-ink" aria-hidden="true">
            *
          </span>
        ) : null}
        {required ? <span className="sr-only">(required)</span> : null}
      </label>
      {children}
      {/*
       * Hint and error are both rendered, and the control points at whichever
       * exists through aria-describedby, so the error is read with the field
       * rather than discovered somewhere else on the page.
       *
       * The ids come from fieldIds.ts, which builds the describedby value from
       * the same `htmlFor`, so the two cannot drift.
       */}
      {hint ? (
        <p id={`${htmlFor}-hint`} className="text-ink-soft text-xs">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p
          id={`${htmlFor}-error`}
          // role="alert" so a message that appears after the user acted is
          // spoken, rather than sitting there waiting to be discovered.
          role="alert"
          // Icon as well as colour and position. The red on its own is the
          // weakest of the three signals and the one some readers do not get.
          className="text-rejected-ink flex items-start gap-1.5 text-xs font-medium"
        >
          <AlertIcon className="mt-px size-3.5 shrink-0" />
          <span>{error}</span>
        </p>
      ) : null}
    </div>
  );
}
