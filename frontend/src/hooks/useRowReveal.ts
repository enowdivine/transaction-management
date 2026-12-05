import { useState, type FocusEvent, type PointerEvent } from 'react';

/**
 * Tracks whether a row should be showing its revealed extras: the hover
 * preview and the copy control.
 *
 * ── WHY NOT CSS ────────────────────────────────────────────────────────────
 * `group-hover:` plus `group-focus-within:` would be shorter, and it is what
 * this started as. Two things make the state worth it.
 *
 * First, touch. A tap on a mobile browser produces a hover state that then
 * sticks until the user taps elsewhere, so a CSS-only reveal leaves a panel
 * stranded over the rows below. `pointerType` answers the question exactly
 * rather than approximately: a touch contact is told apart from a mouse by the
 * event itself, not inferred from a media query about the device.
 *
 * Second, the preview has to measure which way it can open before it paints.
 * That needs it mounted only while revealed, which needs the condition in
 * JavaScript. Mounting all twenty previews and hiding them with CSS would put
 * twenty panels in the DOM to show one.
 *
 * Hover and focus are tracked separately on purpose. They are two independent
 * reasons to be open, and collapsing them into one boolean means the pointer
 * leaving closes a panel that the keyboard is still inside.
 */
export interface RowRevealHandlers<T extends HTMLElement> {
  onPointerEnter: (event: PointerEvent<T>) => void;
  onPointerLeave: () => void;
  onFocus: () => void;
  onBlur: (event: FocusEvent<T>) => void;
}

export interface RowReveal<T extends HTMLElement> {
  revealed: boolean;
  /** Spread onto the row element. */
  handlers: RowRevealHandlers<T>;
}

export function useRowReveal<T extends HTMLElement>(): RowReveal<T> {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);

  return {
    revealed: hovered || focused,
    handlers: {
      onPointerEnter: (event) => {
        // Touch gets nothing. There is no hover on a touch screen, and the
        // reveal has no job there: every row is one tap from the full record.
        if (event.pointerType === 'touch') return;
        setHovered(true);
      },
      onPointerLeave: () => setHovered(false),
      // React's onFocus and onBlur are the bubbling focusin and focusout, so
      // these give focus-within semantics from the row element itself: a
      // keyboard user reaching the reference link, the copy control or a
      // decision button opens the same reveal the mouse does.
      onFocus: () => setFocused(true),
      onBlur: (event) => {
        // relatedTarget is where focus is heading. Moving between two controls
        // inside the same row is not leaving it, and treating it as a blur
        // would make the panel flicker as the user tabs along the row.
        const next = event.relatedTarget;
        if (next instanceof Node && event.currentTarget.contains(next)) return;
        setFocused(false);
      },
    },
  };
}
