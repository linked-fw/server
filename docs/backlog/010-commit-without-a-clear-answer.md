---
summary: >
  Solved with core 5 (report 033). A commit whose answer is lost (cut off, 502, 504, an empty body)
  may have been carried out, but core's `Transaction` reported it as `rolledBack`. It is `'unknown'`
  now, in both forms.
packages: [core, server-utils, server]
---

# 010 — A commit without a clear answer is reported as rolled back

Source: core backlog 121, findings 88 and 89; report 032.

**Solved** by option 2, in core 5 (`isOutcomeUnknown`, state `'unknown'`), `Server.call` of
server-utils 3 and [report 033](../reports/033-core-5.md). The text below is as it was. Option 3 stays
open for an app that needs to know how the commit ended.

## Problem

`RemoteDataset.commit(txId)` rejects when the answer breaks off, is a 502 or 504 of a gateway, is not
JSON or is empty. In each case the server may have committed. Core's `Transaction.commit()`
(`src/utils/Transaction.ts`) treats every rejection as a refusal: it rolls back the stores that have
not committed and sets the state to `'rolledBack'`, or `'failed'` when an earlier store had committed.
The rollback resolves, because the server answers a rollback of a transaction it no longer has as
done. A caller who trusts the state and runs the transaction again writes everything twice. The
writes are also not reported to live queries.

A transaction with one store is enough. The error itself is right; the state is not.

## Reproduction

A server that holds transactions, and a proxy that turns the answer to `commit` into a 502 after the
server has handled it:

```ts
const tx = LinkedStorage.begin();
await Person.create({ name: 'Zoe' }).exec(tx);
await tx.commit();   // rejects: RemoteDatasetError, status 502
tx.state;            // 'rolledBack'
// the server's store holds Zoe
```

Run on core 3.0.0 on 2026-12-24.

## Options

1. **Leave it.** The readme tells callers that a write without an answer may have been carried out.
2. **A state of its own in core**, for example `'unknown'`. A store marks an error of a commit that
   may have been carried out (a branded error or a property on it), and `commit()` then does not claim
   a rollback. `RemoteDataset` marks status 0, 502, 504, and a 200 without a readable body; a refusal
   with a code (409, 403, 501) stays `'rolledBack'`.
3. **The server remembers how a transaction ended** for a while, and a client asks after a lost
   answer. It gives certainty, but costs state on the server and a new method.

## Recommendation

Option 2, in core. Option 3 only if an app needs to know.

## The form without a `url`

There the answer goes through `Server.call` of `@_linked/server-utils`. Over HTTP it resolves
`undefined` for a 200 with an empty body or one that cannot be parsed (`LincdServerProxy`: "Could not
parse JSON from response"), also with `rejectOnError`. So a commit counts as done there and a select
as "no match". `RemoteDataset` cannot tell this from a store in the same process that answers
`undefined`, which is allowed (`call-semantics.test.ts`, "resolves an undefined result"). The fix
belongs in `Server.call`: with `rejectOnError`, reject a 200 without a readable body.
