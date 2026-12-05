import type { TransactionStatus } from '../../api/types';

/**
 * Display strings for the status union. In their own module so that the badge
 * component stays a component-only file (fast refresh) and so the timeline and
 * the decision panel share one spelling of each status.
 */
const STATUS_LABELS: Record<TransactionStatus, string> = {
  PENDING: 'Pending',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
};

export function statusLabel(status: TransactionStatus): string {
  return STATUS_LABELS[status];
}
