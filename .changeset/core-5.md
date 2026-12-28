---
'@_linked/server': major
---

Works with `@_linked/core` 5 (`^5.5.0`) and `@_linked/server-utils` 3. Read core's changelog for 4.0.0 to 5.5.0 before you upgrade: queries, shape IRIs and transactions change there. Upgrade the browser app, the app server and the data server together.

- **Access rules** cover what core 5 can say, and refuse more than before: see the changelog of server-utils 3.0.0.
- **`RemoteDataset.supports`** also lists `sharedNodes` (paths that share a node) and every query extension registered in this process. The server checks them on the store the query goes to, and refuses with 501 `unsupported-query-feature`.
- **Literals of another datatype** arrive as `TypedLiteral`, or as the value of the query extension that has the datatype, in both forms.
- **Lost answers.** A commit or write without a clear answer is told from a refusal: core's `isOutcomeUnknown(err)` is true and a transaction's `state` is `'unknown'`, not `'rolledBack'`. When the server's own store gave it no clear answer, it answers 500 with the new code `outcome-unknown` (`OUTCOME_UNKNOWN`).
- **Breaking:** without a `url`, `RemoteDataset` sends a write, a commit and `beginTransaction` once. It sent them up to 3 times on a lost connection, a 502, 503 or 504, which could write twice. A 200 without a readable body is an error there too.
