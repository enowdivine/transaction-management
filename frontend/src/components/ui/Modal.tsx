import { useEffect, useId, useRef } from 'react';
import type { KeyboardEvent, PointerEvent, ReactNode, RefObject } from 'react';
import { createPortal } from 'react-dom';
import { cx } from '../../lib/cx';
import { PANEL_CLASS } from './surfaces';

/** Everything inside the dialog that can take focus, in DOM order. */
const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

interface ModalProps {
  /** The heading, which is also the dialog's accessible name. */
  title: string;
  /** Escape, a press on the backdrop and the cancel control all arrive here. */
  onDismiss: () => void;
  /**
   * Focused when the dialog opens. Never point it at the confirming control:
   * on a dialog that moves money, a stray Enter must not be the decision.
   */
  initialFocusRef: RefObject<HTMLElement | null>;
  children: ReactNode;
  className?: string;
}

/**
 * A modal dialog: rendered over the page, labelled by its own heading, with
 * focus held inside it until it closes.
 *
 * It is hand-rolled for the same reason the Select is, so that it sits on the
 * app's own tokens rather than a library's, and it owns the four things that
 * are forgotten when a modal is improvised per call site: focus in, focus
 * trapped, focus returned, and the page behind frozen.
 *
 * The content is the caller's, including the form and its buttons. This
 * component is only the shell and the behaviour, which is why there is one of
 * it rather than one per dialog.
 */
export function Modal({ title, onDismiss, initialFocusRef, children, className }: ModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  // The page behind must not scroll: a modal that lets the background move
  // under a trackpad gesture reads as broken, and on a long table it also
  // scrolls the row being decided out of sight.
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  useEffect(() => {
    // Captured before focus moves into the dialog, so this is the control that
    // opened it.
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    // Read here and used in the cleanup below, rather than read again from the
    // ref: by the time the cleanup runs the ref has been detached, and a null
    // there would make the check below silently take the wrong branch.
    const panel = panelRef.current;

    // The panel itself is the fallback, so focus is never left outside a modal
    // dialog even if the caller's target has not rendered.
    (initialFocusRef.current ?? panel)?.focus();

    return () => {
      /*
       * Focus goes back where it came from. Without this the browser drops
       * focus on <body> when the dialog unmounts, and the reviewer's next Tab
       * restarts at the top of the document: after deciding row fourteen of
       * twenty, that is the difference between a usable keyboard flow and
       * finding your place again by hand.
       *
       * Two escape hatches. If the caller has already moved focus somewhere
       * deliberate, that wins, which is how a row whose buttons are about to
       * be disabled by the request redirects focus into the row instead. And
       * an opener that has since been disabled or unmounted is skipped,
       * because focusing it would silently land on <body> anyway.
       */
      const active = document.activeElement;
      const callerMovedFocus =
        active !== null && active !== document.body && panel?.contains(active) !== true;
      if (callerMovedFocus) return;
      if (opener === null || !opener.isConnected) return;
      if (opener instanceof HTMLButtonElement && opener.disabled) return;
      opener.focus();
    };
  }, [initialFocusRef]);

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      // Dismissal, not submission: the handler runs on the dialog, and the
      // form inside it never sees a submit event from this key.
      event.preventDefault();
      onDismiss();
      return;
    }
    if (event.key !== 'Tab') return;

    const node = panelRef.current;
    if (node === null) return;

    // Queried per keystroke rather than cached, because the set changes while
    // the dialog is open: the confirm button leaves the tab order whenever its
    // form is incomplete.
    const focusables = Array.from(node.querySelectorAll<HTMLElement>(FOCUSABLE));
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (first === undefined || last === undefined) return;

    const leavingAtEdge = event.shiftKey
      ? document.activeElement === first
      : document.activeElement === last;
    if (!leavingAtEdge) return;

    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  }

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    if (!(event.target instanceof Node)) return;
    // A press that started inside the panel is not a backdrop press, even if
    // it is released out here.
    if (panelRef.current?.contains(event.target) === true) return;
    /*
     * The browser's own default for this press is to move focus to the nearest
     * focusable ancestor of the backdrop, which is nothing, so focus would land
     * on <body> immediately after this dialog has handed it back to the control
     * that opened it. Preventing the default keeps the handover.
     */
    event.preventDefault();
    onDismiss();
  }

  // Portalled to the body: every ancestor on the way to a table row clips with
  // overflow, and a dialog rendered in place would be cropped by its own row.
  return createPortal(
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4 sm:p-6"
      onPointerDown={handlePointerDown}
    >
      <div aria-hidden="true" className="bg-ink/25 absolute inset-0" />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        // Focusable so the dialog itself can hold focus as a last resort, but
        // out of the tab order, so Tab still cycles the controls only.
        tabIndex={-1}
        onKeyDown={handleKeyDown}
        /*
         * A dialog is the one surface that can afford a shadow and space at
         * once, because it genuinely floats. max-w-md rather than max-w-sm,
         * and p-6 rather than p-4, so a confirmation that stops a payment
         * reads as a deliberate moment rather than as a tooltip.
         *
         * ── IT SCROLLS, IT DOES NOT OVERFLOW ───────────────────────────────
         * The reject dialog carries a required reason box, and on a short
         * phone in landscape, or with a software keyboard up, that pushes the
         * confirm button past the bottom of the screen. A dialog whose only
         * way out is off screen is a trap, so the panel is capped at the
         * viewport less its own margin and scrolls inside that cap. `dvh`
         * rather than `vh`, because `vh` on mobile measures the viewport with
         * the browser chrome retracted, which is the one state the user is
         * not in while the keyboard is up.
         */
        className={cx(
          PANEL_CLASS,
          // The one place a data surface is also a floating one, so it takes
          // the shadow the panel class no longer carries.
          'shadow-panel',
          'relative flex max-h-[calc(100dvh-2rem)] w-full max-w-md flex-col gap-4 overflow-y-auto p-5 sm:max-h-[calc(100dvh-3rem)] sm:p-6',
          className,
        )}
      >
        {/* One step below a page title: a dialog heading is the top of its own
            little document, so it takes the section-heading size. */}
        <h2 id={titleId} className="text-ink text-lg font-semibold tracking-tight">
          {title}
        </h2>
        {children}
      </div>
    </div>,
    document.body,
  );
}
