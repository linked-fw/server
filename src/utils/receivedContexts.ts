/**
 * The query contexts (`{"@ctx": "user"}`) in the queries this server receives. Server-only.
 */
import { fillReceivedQueryContexts, InvalidQueryJSONError } from '@_linked/core/queries/ContextRef';
import { scopeQueryContexts, UnresolvedContextError } from '@_linked/core/queries/QueryContext';
import { readKindOfJSON } from '@_linked/core/queries/readQuery';
import { isLinkedError } from '@_linked/core/utils/linkedError';
import { currentRequest } from '@_linked/server-utils/utils/CallContext';
import { ServerCallError } from '@_linked/server-utils/utils/ServerCallError';
import { CONTEXT_UNRESOLVED } from '../shapes/quadstores/RemoteDataset.js';
import { containsContextRef, isLiveBuilder } from './queryPlane.js';
import { abandonTransactionOf } from './serverTransactions.js';

/** Let `setQueryContext` during a request hold for that request only. Called once, at boot. */
export function scopeContextsToCalls(): void {
  scopeQueryContexts(currentRequest);
}

/**
 * `run` the query a client sent with its query contexts filled in, once: the access check and the
 * store see the same nodes. Only what was set in this request answers, or a function set at boot.
 *
 * Without a value (nobody is signed in) nothing runs: a select answers `null`, anything else is
 * refused with {@link CONTEXT_UNRESOLVED} and leaves its transaction open, as in core. Any other
 * failure to fill in rolls the transaction back, as every refused query of it.
 *
 * The client does not know the nodes filled in, and an error can name them: it gets such an error
 * without its message.
 */
export async function withQueryContexts<R>(query: unknown, run: (query: unknown) => Promise<R>): Promise<R | null> {
  if (isLiveBuilder(query) || !containsContextRef(query)) return run(query);
  let filled: unknown;
  try {
    filled = await fillReceivedQueryContexts(query);
  } catch (err) {
    if (isLinkedError(err, UnresolvedContextError)) {
      if (isSelect(query)) return null;
      const message = `The query context "${err.contextName}" has no value for this request`;
      throw new ServerCallError(409, message, { code: CONTEXT_UNRESOLVED, detail: message });
    }
    await abandonTransactionOf(query);
    if (isLinkedError(err, InvalidQueryJSONError)) throw new ServerCallError(400, 'Invalid query');
    console.error('[queryPlane] a query context could not be filled in:', err);
    throw new ServerCallError(500, 'Query context unavailable');
  }
  try {
    return await run(filled);
  } catch (err) {
    if (ServerCallError.is(err)) throw err;
    console.error('[queryPlane] a query with a query context failed:', err);
    throw new ServerCallError(500, 'internal server error');
  }
}

function isSelect(query: unknown): boolean {
  try {
    return readKindOfJSON(query) === 'select';
  } catch {
    return false;
  }
}
