import { useEffect, useRef, useState } from 'react';
import { cx } from '../../lib/cx';
import { CheckIcon } from './icons';

/**
 * Copies one value, says so, and says so out loud.
 *
 * Identifiers on the detail page exist to be pasted somewhere else: into a
 * support ticket, a log search, a curl. Rendering them as dead text makes the
 * reviewer select fourteen characters of monospace by hand and hope they did
 * not clip the last one.
 */

/** How long the confirmation stays before the control returns to rest. */
const CONFIRMATION_MS = 2000;

type CopyState = 'idle' | 'copied' | 'failed';

interface CopyButtonProps {
  /** The exact text written to the clipboard, never a formatted version of it. */
  value: string;
  /**
   * What is being copied, lower case, completing the name "Copy ...".
   *
   * It is required rather than optional because this page has three of these
   * controls and a screen reader lists them by name: three buttons called
   * "Copy" are three identical rows in that list and the user has to guess.
   */
  label: string;
  className?: string;
}

/**
 * The fallback path. `document.execCommand` is deprecated, and it is still the
 * only copy that works where the async clipboard API is absent: an insecure
 * origin, which is exactly how an internal back office tends to be served. The
 * alternative is a button that silently does nothing on those deployments.
 *
 * It returns false rather than throwing, so the caller has one boolean to
 * report either way.
 */
function copyBySelection(value: string): boolean {
  const textarea = document.createElement('textarea');
  textarea.value = value;
  // Off screen rather than display:none, because a hidden element cannot be
  // selected, and readOnly so no software keyboard opens on the way past.
  textarea.readOnly = true;
  textarea.style.position = 'fixed';
  textarea.style.top = '-9999px';
  document.body.appendChild(textarea);

  // Whatever the user had selected before pressing the button is theirs, and
  // it is restored below: copying an id should not wipe their selection.
  const selection = document.getSelection();
  const previous = selection !== null && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;

  textarea.select();
  let copied: boolean;
  try {
    copied = document.execCommand('copy');
  } catch {
    copied = false;
  }
  textarea.remove();

  if (selection !== null && previous !== null) {
    selection.removeAllRanges();
    selection.addRange(previous);
  }

  return copied;
}

async function writeToClipboard(value: string): Promise<boolean> {
  // The async clipboard API is the real path. It is absent on insecure origins
  // and can be refused by the browser's permission model, so a failure here
  // falls through to the selection path instead of ending the attempt.
  if (typeof navigator.clipboard?.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      // Deliberately swallowed: the fallback below is the answer to it, and
      // whether that also fails is what the user is actually told about.
    }
  }
  return copyBySelection(value);
}

export function CopyButton({ value, label, className }: CopyButtonProps) {
  const [state, setState] = useState<CopyState>('idle');
  // Held so a second press restarts the confirmation rather than being cut
  // short by the first press's timer, and so an unmount cancels it.
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  function report(next: Exclude<CopyState, 'idle'>) {
    setState(next);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      setState('idle');
      timerRef.current = null;
    }, CONFIRMATION_MS);
  }

  function handleClick() {
    void writeToClipboard(value).then(
      (copied) => {
        report(copied ? 'copied' : 'failed');
      },
      () => {
        // A rejection here is a bug in the copy path rather than a refused
        // clipboard, and either way the value is not on the clipboard, which
        // is the only thing the user needs told.
        report('failed');
      },
    );
  }

  const announcement =
    state === 'copied'
      ? { text: 'Copied', detail: ` ${label}` }
      : state === 'failed'
        ? { text: 'Copy failed', detail: ` for ${label}. Select the value and copy it by hand.` }
        : null;

  return (
    <span className={cx('inline-flex items-center gap-1.5', className)}>
      <button
        type="button"
        onClick={handleClick}
        // A real button, so Enter and Space work and the global focus-visible
        // ring applies without this control restating it.
        aria-label={`Copy ${label}`}
        className={cx(
          'rounded-control inline-flex size-6 shrink-0 items-center justify-center transition-colors',
          state === 'failed'
            ? 'text-rejected-ink'
            : 'text-ink-soft hover:text-accent hover:bg-surface-hover',
        )}
      >
        {/* The mark swaps to the app's own "succeeded" tick, so the outcome is
            glanceable at the button itself and not only in the text beside it. */}
        {state === 'copied' ? (
          <CheckIcon className="size-3.5" />
        ) : (
          <CopyIcon className="size-3.5" />
        )}
      </button>

      {/*
       * One region that is both the visible confirmation and the announced one.
       * It is mounted empty from the start, so a copy changes the text of a
       * live region that already existed, which is what screen readers
       * reliably announce; a region that appears with its text already in it
       * is frequently missed.
       */}
      <span
        role="status"
        aria-live="polite"
        className={cx(
          'text-2xs font-medium whitespace-nowrap',
          state === 'failed' ? 'text-rejected-ink' : 'text-approved-ink',
        )}
      >
        {announcement === null ? (
          ''
        ) : (
          <>
            {announcement.text}
            {/* The visible word stays short; the announcement names the value,
                because "Copied" alone is useless when three controls say it. */}
            <span className="sr-only">{announcement.detail}</span>
          </>
        )}
      </span>
    </span>
  );
}

/**
 * The copy mark, on the same 16 unit grid and 1.6 stroke as the shared icon
 * set. It lives here because this control is the only thing that uses it.
 */
function CopyIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={cx('shrink-0', className)}
    >
      <rect x="6" y="6" width="8" height="8" rx="1.7" />
      <path d="M10 6V3.7A1.7 1.7 0 0 0 8.3 2H3.7A1.7 1.7 0 0 0 2 3.7v4.6A1.7 1.7 0 0 0 3.7 10H6" />
    </svg>
  );
}
