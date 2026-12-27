---
summary: >
  The server's readQuery refuses triples and terms reads (kind 'triples', 'triples_terms') with
  400, and RemoteDataset does not declare them. Answering them over /call needs an access rule for
  shapeless reads (a triples read names no shape) before the server routes them through
  LinkedStorage.readQuery and RemoteDataset declares 'triples' / 'triplesTerms'.
packages: [server]
---

# 006 — Triples and terms reads over `/call`

Source: core master plan 111 (one read method), owner decision 4; step S1 (report 028).

`LincdServerBackendProvider.readQuery` (`src/backend.ts`, decoding in `toReadQuery`,
`src/utils/queryPlane.ts`) answers select, count and ask. A body of kind `triples` or
`triples_terms` answers 400 ("This server's readQuery does not answer triples reads"), and
`RemoteDataset.readQuery` refuses both kinds without sending them; its `supports` does not list
them. A host's gateway can answer triples and terms reads on its own `readQuery`, under
its `triples` operation.

To do:

- An access rule for a shapeless read: a triples or terms read names nodes and predicates, not a
  shape, so `checkQueryAccess`'s store mapping (by the shapes a query touches) does not apply.
  Decide which stores it may reach (every dataset `LinkedStorage.readQuery` fans it out to) and
  which rule decides (a new `triples` operation in `@_linked/server-utils`' `QueryAccess`, as the
  gateway has, or `read`).
- Decode with `parseTriplesQuery` / `parseTriplesTermsQuery` after `readKindOfJSON`, run through
  `LinkedStorage.readQuery`; refuse a txId (a `Transaction` does not run them).
- `RemoteDataset` declares `'triples'`, `'triplesTerms'` and `'triplesPattern'` and sends them.

## Why no present rule covers it (report 032)

- `read` does not. Its rule belongs to a store, and `QueryAccess` picks the store by the shapes of a
  query. A triples read has none, so it would be checked under the default store's rule. Two stores
  may point at one dataset, one for the app's data (`read: 'session'`) and one for its credentials
  (`read: 'none'`), and a triples read through the first returns the triples of the second:
  `readQuery {kind: 'triples', subjects: [<a credential's IRI>]}`.
- `graph` does not. It answers for changes to one named graph, and a rule function written for those
  may admit a caller without looking at `kind`.

**Proposed rule** (`@_linked/server-utils`, `withAccess`): `triples: 'none' | (ctx) => boolean`, denied
when absent, as `graph` is, with no `'session'` value. `ctx` has the `kind` (`triples`,
`triples_terms`), the `graphs`, `subjects` and `recordClass` of the read, the store and the caller.
Every store `LinkedStorage.readQuery` would ask (all of them; for a read with a `recordClass` the one
of that class) must admit it. An app that declares it says that all of the dataset may be read this
way.

**Recommendation:** add the rule to server-utils first, then the three steps above. Until then keep
the refusal: a client that declared `'triples'` would only be refused a round trip later.
