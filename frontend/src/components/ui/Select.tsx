import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { cx } from '../../lib/cx';
import { SELECT_TRIGGER_CLASS } from './controls';
import { CheckIcon, ChevronDownIcon } from './icons';
import { POPOVER_CLASS } from './surfaces';

export interface SelectOption<T> {
  value: T;
  label: string;
}

export type SelectSize = 'sm' | 'md';

interface SelectProps<T> {
  /** Required, because the control is named by an external <label htmlFor>. */
  id: string;
  /**
   * The same text as the visible or sr-only label. It becomes the trigger's
   * aria-label and the listbox's, rather than being left to `label[for]`:
   * `for` does point at a <button>, but on a role="combobox" the button's own
   * text is read as the *value*, and implementations disagree about whether the
   * label element still wins as the *name*. Naming it explicitly removes the
   * disagreement. The label element stays in the markup, so clicking it still
   * focuses the trigger and Field's layout is untouched.
   */
  label: string;
  options: readonly SelectOption<T>[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
  size?: SelectSize;
  /**
   * Mirrors the selection into a hidden input, for a call site inside a <form>.
   * The serialised value is passed in rather than derived, because T is not
   * necessarily a string and String(value) would invent one.
   */
  formField?: { name: string; value: string };
  /** Shown when no option carries the current value, instead of an empty box. */
  placeholder?: string;
  invalid?: boolean;
  /** Explicitly `| undefined` so a call site can forward an optional id list
   *  straight through under exactOptionalPropertyTypes. */
  describedBy?: string | undefined;
  className?: string;
}

const SIZE_CLASSES: Record<SelectSize, { trigger: string; option: string }> = {
  sm: { trigger: 'h-7 px-2 text-xs', option: 'px-2 py-1 text-xs' },
  md: { trigger: 'h-10 px-3 text-sm', option: 'px-2.5 py-2 text-sm' },
};

/** Gap between the trigger and the panel, and the panel's margin to the viewport edge. */
const PANEL_GAP = 4;
const VIEWPORT_MARGIN = 8;
/** Roughly nine `md` options before the panel starts scrolling. */
const MAX_PANEL_HEIGHT = 288;

/** How long a typeahead search stays open before the next letter starts a new one. */
const TYPEAHEAD_RESET_MS = 600;

/**
 * The panel is fixed-positioned, so it is placed from the trigger's viewport
 * rect. Anchoring upwards uses `bottom` rather than `top` so the flip needs no
 * measurement of the panel itself, which would otherwise take a second paint.
 */
type PanelPosition =
  | { placement: 'below'; top: number; left: number; width: number; maxHeight: number }
  | { placement: 'above'; bottom: number; left: number; width: number; maxHeight: number };

function measure(trigger: HTMLElement): PanelPosition {
  const rect = trigger.getBoundingClientRect();
  const roomBelow = window.innerHeight - rect.bottom - PANEL_GAP - VIEWPORT_MARGIN;
  const roomAbove = rect.top - PANEL_GAP - VIEWPORT_MARGIN;
  const shared = { left: rect.left, width: rect.width };

  // Prefer downwards, and only flip when there is genuinely less room below.
  // The page-size dropdown sits on the bottom edge of the table panel, so
  // without the flip its options would open off screen.
  if (roomBelow >= MAX_PANEL_HEIGHT || roomBelow >= roomAbove) {
    return {
      placement: 'below',
      top: rect.bottom + PANEL_GAP,
      maxHeight: Math.max(roomBelow, 0),
      ...shared,
    };
  }

  return {
    placement: 'above',
    bottom: window.innerHeight - rect.top + PANEL_GAP,
    maxHeight: Math.max(roomAbove, 0),
    ...shared,
  };
}

/**
 * A select-only combobox, following the ARIA listbox pattern: a button that
 * owns a listbox, with focus never leaving the button and the active option
 * reported through aria-activedescendant.
 *
 * It replaces the native <select> because an OS-drawn widget ignores the design
 * tokens the rest of the app is built from. The cost of that choice is that
 * every keyboard behaviour the native control gave away free has to be written
 * out, which is what the handler below is.
 */
export function Select<T>({
  id,
  label,
  options,
  value,
  onChange,
  disabled = false,
  size = 'md',
  formField,
  placeholder = 'Select',
  invalid = false,
  describedBy,
  className,
}: SelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [position, setPosition] = useState<PanelPosition | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const listboxRef = useRef<HTMLUListElement>(null);
  const typeaheadRef = useRef('');
  const typeaheadTimerRef = useRef<number | null>(null);

  const listboxId = `${id}-listbox`;
  const optionDomId = (index: number) => `${id}-option-${index}`;

  const selectedIndex = options.findIndex((option) => option.value === value);
  const selectedOption = selectedIndex === -1 ? undefined : options[selectedIndex];

  const reposition = useCallback(() => {
    const trigger = triggerRef.current;
    if (trigger === null) return;
    setPosition(measure(trigger));
  }, []);

  useEffect(() => {
    if (!open) return;

    // Capture phase, because scroll events do not bubble: a listener on window
    // without it would never hear the table panel or any other ancestor
    // scrolling, and the fixed panel would be left floating away from its
    // trigger. Resize matters for the same reason.
    window.addEventListener('scroll', reposition, true);
    window.addEventListener('resize', reposition);
    return () => {
      window.removeEventListener('scroll', reposition, true);
      window.removeEventListener('resize', reposition);
    };
  }, [open, reposition]);

  useEffect(() => {
    if (!open) return;

    // pointerdown rather than click, so the panel closes on press like a native
    // menu does, and before the pressed element can act on the same gesture.
    function handlePointerDown(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (triggerRef.current?.contains(target) === true) return;
      if (listboxRef.current?.contains(target) === true) return;
      // No refocus here: the user is on their way somewhere else.
      setOpen(false);
    }

    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [open]);

  // Keep the active option in view while arrowing through a scrolling panel.
  // `nearest` scrolls by the minimum needed, so the list does not jump.
  useEffect(() => {
    if (!open || activeIndex < 0) return;
    const node = listboxRef.current?.children[activeIndex];
    if (node instanceof HTMLElement) node.scrollIntoView({ block: 'nearest' });
  }, [open, activeIndex]);

  useEffect(
    () => () => {
      if (typeaheadTimerRef.current !== null) window.clearTimeout(typeaheadTimerRef.current);
    },
    [],
  );

  function closeAndRefocus() {
    setOpen(false);
    // Escape, Tab and selection all leave the user on the trigger, so focus
    // never lands on <body> and the next Tab continues from the right place.
    triggerRef.current?.focus();
  }

  function openPanel(nextActive: number) {
    const trigger = triggerRef.current;
    if (trigger === null) return;
    // Measured here, not in an effect after mounting: the panel's first paint is
    // already in the right place, so it never flashes at the top left corner.
    setPosition(measure(trigger));
    setActiveIndex(nextActive);
    setOpen(true);
  }

  /** Opening lands on the current value, so arrowing starts where the user is. */
  function initialActiveIndex(): number {
    return selectedIndex === -1 ? 0 : selectedIndex;
  }

  function commit(index: number) {
    const option = options[index];
    closeAndRefocus();
    if (option === undefined) return;
    // Match a native select: re-picking the current value is not a change, and
    // firing anyway would push an identical query param and refetch for nothing.
    if (option.value !== value) onChange(option.value);
  }

  function moveActive(delta: number) {
    if (options.length === 0) return;
    const from = activeIndex === -1 ? initialActiveIndex() : activeIndex;
    // Clamped, not wrapped: Home and End exist for the ends, and a list that
    // silently teleports from last to first is easy to overshoot.
    setActiveIndex(Math.min(Math.max(from + delta, 0), options.length - 1));
  }

  function runTypeahead(character: string) {
    if (typeaheadTimerRef.current !== null) window.clearTimeout(typeaheadTimerRef.current);
    typeaheadTimerRef.current = window.setTimeout(() => {
      typeaheadRef.current = '';
    }, TYPEAHEAD_RESET_MS);

    const buffer = typeaheadRef.current + character.toLowerCase();
    typeaheadRef.current = buffer;

    const from = activeIndex === -1 ? initialActiveIndex() : activeIndex;
    // A repeated single letter cycles, so searching starts one past the active
    // option; a longer buffer re-searches from the active one so that refining
    // "o" into "ol" does not skip the match already under the cursor.
    const start = buffer.length === 1 ? from + 1 : from;

    for (let step = 0; step < options.length; step += 1) {
      const index = (start + step) % options.length;
      const option = options[index];
      if (option === undefined) continue;
      if (!option.label.toLowerCase().startsWith(buffer)) continue;
      if (open) {
        setActiveIndex(index);
      } else {
        // Typing with the panel shut selects directly, as a native select does.
        commit(index);
      }
      return;
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (disabled) return;
    const { key } = event;

    if (key === 'Escape') {
      if (!open) return;
      event.preventDefault();
      closeAndRefocus();
      return;
    }

    if (key === 'Tab') {
      // Deliberately no preventDefault: the browser moves focus on, and the
      // panel must not be left hanging over the page behind it.
      if (open) setOpen(false);
      return;
    }

    if (key === 'ArrowDown' || key === 'ArrowUp') {
      event.preventDefault();
      if (open) moveActive(key === 'ArrowDown' ? 1 : -1);
      else openPanel(initialActiveIndex());
      return;
    }

    if (key === 'Home' || key === 'End') {
      event.preventDefault();
      const edge = key === 'Home' ? 0 : options.length - 1;
      if (open) setActiveIndex(edge);
      else openPanel(edge);
      return;
    }

    if (key === 'Enter') {
      event.preventDefault();
      if (open) commit(activeIndex);
      else openPanel(initialActiveIndex());
      return;
    }

    if (key === ' ') {
      // A space in the middle of a typeahead search belongs to the search term,
      // not to selection: "Oldest first" is only reachable that way.
      if (open && typeaheadRef.current !== '') {
        event.preventDefault();
        runTypeahead(key);
        return;
      }
      event.preventDefault();
      if (open) commit(activeIndex);
      else openPanel(initialActiveIndex());
      return;
    }

    // Printable single characters only, so Ctrl/Cmd chords and named keys such
    // as PageDown are left to the browser.
    if (key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      runTypeahead(key);
    }
  }

  const sizeClasses = SIZE_CLASSES[size];

  return (
    <>
      {/* The trigger keeps the id, so the existing <label htmlFor> and the
          aria-describedby ids from fieldIds.ts both still point at it. */}
      <button
        ref={triggerRef}
        type="button"
        id={id}
        role="combobox"
        aria-label={label}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={listboxId}
        // Movement is reported from the trigger, because focus never leaves it:
        // without this a screen reader would announce nothing while arrowing.
        aria-activedescendant={open && activeIndex >= 0 ? optionDomId(activeIndex) : undefined}
        aria-invalid={invalid}
        aria-describedby={describedBy}
        disabled={disabled}
        onClick={() => {
          if (open) closeAndRefocus();
          else openPanel(initialActiveIndex());
        }}
        onKeyDown={handleKeyDown}
        // A native select's dropdown does not outlive its focus. Mousedown on
        // the panel is prevented, so picking an option never blurs the trigger
        // and this only fires when focus genuinely leaves the control.
        onBlur={() => setOpen(false)}
        className={cx(SELECT_TRIGGER_CLASS, sizeClasses.trigger, className)}
      >
        <span className={cx('truncate', selectedOption === undefined && 'text-ink-soft')}>
          {selectedOption?.label ?? placeholder}
        </span>
        <ChevronDownIcon
          className={cx('text-ink-soft size-3.5 transition-transform', open && 'rotate-180')}
        />
      </button>

      {/* Hidden input so a <form> still serialises this control under `name`,
          which a div-and-button dropdown otherwise quietly drops. */}
      {formField === undefined ? null : (
        <input type="hidden" name={formField.name} value={formField.value} />
      )}

      {/* Portalled to the body: the table panel and the page both clip with
          overflow-hidden, and an in-flow panel would be cut off rather than
          float over them. */}
      {open && position !== null
        ? createPortal(
            <ul
              ref={listboxRef}
              id={listboxId}
              role="listbox"
              aria-label={label}
              // Mousedown is swallowed so pressing an option cannot blur the
              // trigger, which would drop aria-activedescendant mid-gesture.
              onMouseDown={(event) => event.preventDefault()}
              style={
                position.placement === 'below'
                  ? {
                      top: position.top,
                      left: position.left,
                      minWidth: position.width,
                      maxHeight: Math.min(position.maxHeight, MAX_PANEL_HEIGHT),
                    }
                  : {
                      bottom: position.bottom,
                      left: position.left,
                      minWidth: position.width,
                      maxHeight: Math.min(position.maxHeight, MAX_PANEL_HEIGHT),
                    }
              }
              className={cx(POPOVER_CLASS, 'fixed z-30 overflow-y-auto overscroll-contain p-1')}
            >
              {options.map((option, index) => {
                const selected = index === selectedIndex;
                const active = index === activeIndex;
                return (
                  <li
                    key={optionDomId(index)}
                    id={optionDomId(index)}
                    role="option"
                    aria-selected={selected}
                    onClick={() => commit(index)}
                    // Hover follows the keyboard cursor, so there is only ever
                    // one highlighted row and the two inputs cannot disagree.
                    onMouseMove={() => setActiveIndex(index)}
                    className={cx(
                      'rounded-[0.3rem] flex cursor-pointer items-center justify-between gap-2',
                      sizeClasses.option,
                      // The active row carries an outline as well as a tint, so
                      // it is not told apart by colour alone.
                      active
                        ? 'bg-accent-tint text-ink outline-accent outline outline-offset-[-1px]'
                        : 'text-ink-muted',
                      selected && 'font-semibold',
                    )}
                  >
                    <span className="truncate">{option.label}</span>
                    {/* A tick, not just weight: the chosen option has to be
                        findable without reading the whole list. */}
                    <CheckIcon className={cx('text-accent size-3.5', !selected && 'invisible')} />
                  </li>
                );
              })}
            </ul>,
            document.body,
          )
        : null}
    </>
  );
}
