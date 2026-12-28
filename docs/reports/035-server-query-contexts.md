---
date: 2026-12-27
summary: >
  The server fills in the query contexts of the queries it receives, for the running request and
  before the access check, on `/call` and `/api`. Who may answer, what it says without a value, and
  why a backend does not send an open name to a data server without the user's token.
packages: [server]
---

# 035 — Query contexts in received queries

The server side of part 2 of core's plan 130 (core report 132), on top of report 034.

## PR

**Title:** The server fills in the query contexts of a client's query

- A client names a context (`{"@ctx": "user"}`); the server knows who that is for the request.
- Filled in once per query, before the catalog, the access check and the store.
- `setQueryContext` during a request holds for that request only.
- `RemoteDataset` sends the names that its process does not know.

## Decisions

1. **One function for both routes**, `withQueryContexts` (`utils/receivedContexts.ts`), around the whole
   handling of a query. A query without a context goes straight through.
2. **The scope is the HTTP request** (`currentRequest` of server-utils), connected as the first step of
   boot. `runAsSystem` within a request has no request, so it sees the plain nodes of the process.
3. **No value: `null` for a select, else 409 `query-context-unresolved`.** Not a 401, which clients take
   for a refused token. The transaction stays open, as core leaves it open in the client. A name that was
   never set, set to a plain node at boot, or answered with nothing are told apart nowhere.
4. **`RemoteDataset` finds the name for the `UnresolvedContextError`** in the server's message, among the
   names it sent.
5. **A backend sends an open name to a data server only with the user's token.** The bearer of a
   `RemoteDataset` stands for the backend, so the data server would fill in the backend's own account. Core
   ends a query on a name the backend knows to be nobody; this rule is for a name it never set. With
   `@_linked/auth` that is every signed-out request, since it then sets nothing. It holds in any call,
   `runAsSystem` too; outside a call the process is its own user, and the name is sent.
6. **`RemoteDataset` fills in what the process knows itself too** (core's `fillKnownQueryContexts`). `exec` has done so already; a store that is called directly would send a name that
   is `null` here, and get an answer for whoever the server knows.
7. **Errors of a function, and of a query that was filled in, go out without their message.** They can hold
   a node the client did not send. The log of the server has them.
8. **The backstop stays:** `toQueryBuilder` still refuses any `{"@ctx"}` that is left (400).

## Delegated calls (server-utils #125)

A delegated call has no HTTP request, so `currentRequest` answers nothing: a function finds nobody, and what
the call itself sets would hold for the process. Once #125 is in, the scope has to know it:

```ts
scopeQueryContexts(() => {
  const ctx = getCallContext();
  return ctx?.kind === 'delegated' ? ctx : currentRequest();
});
```

## Open

- A live builder that backend code passes to this package's provider methods itself is not filled in with
  functions. `LinkedStorage`, `exec` and `await` do.
- `@_linked/auth` sets `user` and `userAccount` in its token middleware, which runs inside the request. That
  was read in 4.1.0 and tested with a middleware that does the same, not with the package: it has to move
  to core 5 first. It sets nothing when nobody is signed in, which is right.

## Verification

Run against packed local builds of core's part 2 (core #462, e0e58bf) and of server-utils'
`feature/query-context-paths`.

- `npm run build`: `✔ Build successful`.
- `npm test`: 603 passed, 2 skipped (before: 582 and 2). The skipped ones need a live Fuseki.

**Release order:** core 5.6.0 and the release of report 034, then this one. Until then `npm ci` fails here. After
it, add the `integrity` of core 5.6.0 to its entry in the lockfile: `npm install` does not add a missing one.

Tested over HTTP on both routes: every kind of query; users and signed-out callers at the same time with a
slow function; a plain user set at boot; unknown names; functions that fail or answer no node; transactions
with a changed value, another login and a failure; a backend's own queries to a data server, reads and
writes, signed in and out, with its own token and with the user's; a store called without `exec`; a query kept over requests.
