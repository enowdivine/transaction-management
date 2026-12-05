import type { ComponentType, ReactNode } from 'react';
import { cx } from '../../lib/cx';
import { AlertIcon, CheckIcon, ClockIcon, InfoIcon } from './icons';

export type AlertTone = 'error' | 'warning' | 'success' | 'info';

interface AlertProps {
  tone: AlertTone;
  title: string;
  /** Rendered as a list when there is more than one, which is the class-validator case. */
  messages?: string[];
  children?: ReactNode;
  className?: string;
}

const TONE_CLASSES: Record<AlertTone, string> = {
  error: 'border-rejected-line bg-rejected-tint text-rejected-ink',
  warning: 'border-pending-line bg-pending-tint text-pending-ink',
  success: 'border-approved-line bg-approved-tint text-approved-ink',
  info: 'border-line bg-surface-muted text-ink-muted',
};

const TONE_ICONS: Record<AlertTone, ComponentType<{ className?: string }>> = {
  error: AlertIcon,
  warning: ClockIcon,
  success: CheckIcon,
  info: InfoIcon,
};

/** Prefix text, so the tone never rests on hue alone. */
const TONE_LABELS: Record<AlertTone, string> = {
  error: 'Error',
  warning: 'Warning',
  success: 'Success',
  info: 'Note',
};

export function Alert({ tone, title, messages, children, className }: AlertProps) {
  const Icon = TONE_ICONS[tone];

  return (
    <div
      // assertive for errors: the user has just acted and needs to know it
      // failed. Everything else announces politely so it does not interrupt.
      role={tone === 'error' ? 'alert' : 'status'}
      aria-live={tone === 'error' ? 'assertive' : 'polite'}
      className={cx(
        'rounded-control flex gap-2.5 border px-3 py-2.5',
        TONE_CLASSES[tone],
        className,
      )}
    >
      <Icon className="mt-0.5 size-4" />
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-semibold">
          <span className="sr-only">{TONE_LABELS[tone]}: </span>
          {title}
        </p>
        {messages && messages.length > 0 ? (
          messages.length === 1 ? (
            <p className="mt-0.5 opacity-90">{messages[0]}</p>
          ) : (
            <ul className="mt-1 list-disc space-y-0.5 pl-4 opacity-90">
              {messages.map((message) => (
                <li key={message}>{message}</li>
              ))}
            </ul>
          )
        ) : null}
        {children ? <div className="mt-2.5">{children}</div> : null}
      </div>
    </div>
  );
}
