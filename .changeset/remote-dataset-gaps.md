---
'@_linked/server': minor
---

`RemoteDataset` sends grouped selects and `min`/`max`, and its answers and errors are what a store called directly gives:

- `supports` is `['ask', 'groupBy', 'min', 'max']` in both forms, without a `ping` first (`'transactions'` still only after a `ping` that listed them). Until now core refused such a query before it was sent, whatever the server's stores can do. The server checks the store the query routes to, after the access rules, and answers one the store does not support with 501, the code `unsupported-query-feature` (exported as `UNSUPPORTED_QUERY_FEATURE`) and core's message, on `/call` and `/api/*`; a server whose own store is a `RemoteDataset` passes that refusal on.
- **Breaking:** the url form resolves a date as a `Date`, as the form without `url` does, not as `{__dt: '…'}`. Code that read `__dt` drops that. The `@_linked/server-utils` range is raised to `^2.1.1`, whose `Server.call` reads dates the same way over HTTP.
- An answer that breaks off while its body is read is a `RemoteDatasetUnreachableError` (status 0), not the raw network error. A write that ends so may have been carried out.
- A graph query refused with `graph-not-routed` arrives as a `GraphQueryError` with that code.
- `RemoteDatasetError.detail` is the server's own message (the body's `error`), without the url that `message` names.
