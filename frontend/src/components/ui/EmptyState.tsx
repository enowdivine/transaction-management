import type { ComponentType, ReactNode } from 'react';

interface EmptyStateProps {
  icon: ComponentType<{ className?: string }>;
  title: string;
  description: string;
  action?: ReactNode;
}

/**
 * Generic on purpose: the dashboard renders it twice with different icons,
 * wording and actions for "nothing exists yet" and "nothing matched", which are
 * different problems and need different next steps.
 */
export function EmptyState({ icon: Icon, title, description, action }: EmptyStateProps) {
  return (
    // Deliberately roomy, unlike everything else in this app. An empty state is
    // the one moment the surface has nothing to show, so crowding it into the
    // density the table is tuned for would make an absence look like a fault.
    <div className="flex flex-col items-center gap-4 px-6 py-20 text-center">
      <span className="border-line bg-surface-muted text-ink-soft rounded-panel flex size-11 items-center justify-center border">
        <Icon className="size-5" />
      </span>
      <div className="space-y-1.5">
        <p className="text-ink text-lg font-semibold tracking-tight">{title}</p>
        <p className="text-ink-muted mx-auto max-w-md text-base">{description}</p>
      </div>
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}
