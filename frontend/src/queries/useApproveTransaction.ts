import { approveTransaction } from '../api/transactions';
import { useDecisionMutation } from './decisionMutation';

export function useApproveTransaction() {
  return useDecisionMutation(approveTransaction);
}
