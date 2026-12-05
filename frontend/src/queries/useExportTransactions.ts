import { useMutation } from '@tanstack/react-query';
import { exportTransactionsCsv } from '../api/transactions';
import type { TransactionExportQuery } from '../api/types';
import { downloadBlob } from '../lib/download';
import type { FileResponse } from '../lib/http';

/**
 * The CSV export, as a mutation rather than a query.
 *
 * ── WHY A MUTATION FOR A GET ───────────────────────────────────────────────
 * Nothing on the server changes, so by HTTP it is a read. By cache semantics
 * it is nothing like one: the result is a file that leaves the application,
 * it must happen exactly when the reviewer asks and never on a mount, a
 * refocus or a retry, and a cached copy of it would be a stale extract of
 * financial records saved under today's date. useMutation is the hook that
 * means "run this once, when I say so", which is the behaviour wanted, and it
 * brings the pending and error states with it.
 *
 * It also settles the one failure mode that matters on a control like this:
 * a mutation leaves the pending state on rejection as reliably as on success,
 * so a failed export cannot leave the button spinning for the rest of the
 * session.
 */

/**
 * Used only if the server's Content-Disposition is missing or unreadable,
 * which on this API means a proxy stripped the header. A plain name is better
 * than the browser's own fallback, which is the object URL's UUID with no
 * extension at all.
 */
const FALLBACK_FILENAME = 'transactions.csv';

export function useExportTransactions() {
  return useMutation<FileResponse, Error, TransactionExportQuery>({
    mutationFn: exportTransactionsCsv,
    onSuccess: (file) => {
      /*
       * The save is done here rather than at the call site so that the
       * download cannot be forgotten by a future caller, and so that the
       * component tree holds no reference to the blob: the mutation's data is
       * the only one, and it goes when the next export replaces it.
       */
      downloadBlob(file.blob, file.filename ?? FALLBACK_FILENAME);
    },
    /*
     * No retry. A retried export would silently download the file twice if
     * the first attempt actually succeeded and only the connection dropped
     * on the way back, and the user is standing right there with a button.
     */
    retry: false,
  });
}
