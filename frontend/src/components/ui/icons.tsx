/**
 * Inline icons, drawn on a 16 unit grid with a 1.6 stroke so they sit at the
 * same optical weight as the 13px and 14px text they appear beside.
 *
 * They are inline rather than from an icon package because the app needs a
 * handful of them: a dependency would cost more to justify in review than it
 * saves. Each is aria-hidden, because every icon in this UI sits next to a
 * text label.
 */

type IconProps = { className?: string };

const BASE = 'shrink-0';

function svgProps(className: string | undefined) {
  return {
    viewBox: '0 0 16 16',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.6,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
    focusable: 'false' as const,
    className: `${BASE} ${className ?? 'size-4'}`,
  };
}

export function CheckIcon({ className }: IconProps) {
  return (
    <svg {...svgProps(className)}>
      <path d="M3 8.5 6.2 11.7 13 5" />
    </svg>
  );
}

export function CrossIcon({ className }: IconProps) {
  return (
    <svg {...svgProps(className)}>
      <path d="M4 4l8 8M12 4l-8 8" />
    </svg>
  );
}

export function ClockIcon({ className }: IconProps) {
  return (
    <svg {...svgProps(className)}>
      <circle cx="8" cy="8" r="5.6" />
      <path d="M8 5v3.2l2.2 1.4" />
    </svg>
  );
}

export function ChevronRightIcon({ className }: IconProps) {
  return (
    <svg {...svgProps(className)}>
      <path d="M6 3.5 10.5 8 6 12.5" />
    </svg>
  );
}

export function ChevronDownIcon({ className }: IconProps) {
  return (
    <svg {...svgProps(className)}>
      <path d="M3.5 6 8 10.5 12.5 6" />
    </svg>
  );
}

export function SearchIcon({ className }: IconProps) {
  return (
    <svg {...svgProps(className)}>
      <circle cx="7.2" cy="7.2" r="4.4" />
      <path d="M10.6 10.6 13.5 13.5" />
    </svg>
  );
}

export function InboxIcon({ className }: IconProps) {
  return (
    <svg {...svgProps(className)}>
      <path d="M2.5 9.5h3l1 1.8h3l1-1.8h3" />
      <path d="M4.3 3h7.4l1.8 6.5v3h-11v-3L4.3 3Z" />
    </svg>
  );
}

export function AlertIcon({ className }: IconProps) {
  return (
    <svg {...svgProps(className)}>
      <path d="M8 2.8 14.2 13H1.8L8 2.8Z" />
      <path d="M8 6.6v2.6" />
      <path d="M8 11.2h.01" />
    </svg>
  );
}

/** An arrow into a tray: the export control, and nothing else. */
export function DownloadIcon({ className }: IconProps) {
  return (
    <svg {...svgProps(className)}>
      <path d="M8 2.6v7.2" />
      <path d="M5 7.2 8 10.2l3-3" />
      <path d="M2.8 11.4v1.2a.8.8 0 0 0 .8.8h8.8a.8.8 0 0 0 .8-.8v-1.2" />
    </svg>
  );
}

export function InfoIcon({ className }: IconProps) {
  return (
    <svg {...svgProps(className)}>
      <circle cx="8" cy="8" r="5.8" />
      <path d="M8 7.4v3.4" />
      <path d="M8 5.2h.01" />
    </svg>
  );
}
