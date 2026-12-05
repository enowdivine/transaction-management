import { rejectTransaction } from '../api/transactions';
import { useDecisionMutation } from './decisionMutation';

export function useRejectTransaction() {
  return useDecisionMutation(rejectTransaction);
}
