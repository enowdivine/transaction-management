import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import { cx } from '../../lib/cx';
import { Spinner } from './Spinner';

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';
export type ButtonSize = 'sm' | 'md';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Renders a spinner and blocks the click without changing the button's width. */
  loading?: boolean;
  /** React 19 passes `ref` as an ordinary prop, so no forwardRef wrapper is needed. */
  ref?: Ref<HTMLButtonElement>;
  children: ReactNode;
}

/**
 * Four variants and no more. `danger` is an outline rather than a solid red:
 * approve and reject sit side by side, and two saturated buttons would compete
 * for attention and make the destructive one easier to hit by accident.
 */
const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-accent text-white hover:bg-accent-strong disabled:bg-accent-weak disabled:text-white/90',
  secondary:
    'bg-surface text-ink border-line-strong border hover:bg-surface-hover disabled:text-ink-soft disabled:bg-surface',
  danger:
    'bg-surface text-rejected-ink border-rejected-line border hover:bg-rejected-tint disabled:text-ink-soft disabled:border-line',
  ghost: 'bg-transparent text-ink-muted hover:bg-surface-hover disabled:text-ink-soft',
};

/*
 * `md` is 40px, not the 36px it was. 36 is below every published touch
 * target minimum, and this app's primary action on a phone is a decision
 * about a payment. `sm` stays at 28px because it only ever appears in the
 * dense table, which is a pointer-only layout by construction: below 80rem
 * the rows are cards and those use `md`.
 */
const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'h-7 px-2.5 text-xs',
  md: 'h-10 px-4 text-sm',
};

/** On the inner span, so a multi-part label still spaces itself. */
const CONTENT_GAP: Record<ButtonSize, string> = { sm: 'gap-1.5', md: 'gap-2' };

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled = false,
  className,
  children,
  type = 'button',
  ref,
  ...rest
}: ButtonProps) {
  return (
    <button
      // A real <button> with an explicit type, never a clickable <div>:
      // keyboard activation, form semantics and the correct role come free.
      type={type}
      ref={ref}
      disabled={disabled || loading}
      // aria-busy states what the spinner only implies.
      aria-busy={loading}
      className={cx(
        'rounded-control relative inline-flex items-center justify-center font-medium whitespace-nowrap',
        'transition-colors duration-100 disabled:cursor-not-allowed',
        SIZE_CLASSES[size],
        VARIANT_CLASSES[variant],
        className,
      )}
      {...rest}
    >
      {/*
       * The spinner is laid over the label rather than placed beside it, so the
       * button is exactly as wide working as it is at rest. That matters most in
       * the transactions table, where the decision buttons sit in a fixed-width
       * column and must not shuffle sideways mid-request. The label fades to
       * opacity-0 rather than being hidden, because `visibility: hidden` would
       * take the button's accessible name out of the tree while it is busy.
       */}
      <span className={cx('inline-flex items-center', CONTENT_GAP[size], loading && 'opacity-0')}>
        {children}
      </span>
      {loading ? (
        <Spinner className="absolute top-1/2 left-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2" />
      ) : null}
    </button>
  );
}
