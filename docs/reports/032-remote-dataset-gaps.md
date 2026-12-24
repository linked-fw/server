---
date: 2026-12-24
summary: >
  RemoteDataset sends grouped selects and min/max (the server checks its store and refuses with 501
  `unsupported-query-feature`), resolves dates as Dates, makes a broken-off answer an unreachable
  error and knows `graph-not-routed`. It fills in query contexts when it sends, and an empty 200 is an
  error. Tested end to end over HTTP on an in-process SPARQL store.
  Shape sync, ontology mode `default`, triples reads and shapeless deletes stay refused: backlog.
packages: [server]
---

# 032 — Gaps of RemoteDataset and the query endpoints

Source: core backlog 121, findings 79 to 84, 88 and 89, and query contexts.

## PR

**Title:** RemoteDataset sends grouped selects, min, max and query contexts, and gives dates back as Dates

A client that queries through a data server now gets what a client of the store itself gets.

- **Grouping, min and max.** `RemoteDataset` did not declare these features, so core refused such a
  query before it was sent, whatever the server's stores can do. It now always declares `ask`,
  `groupBy`, `min` and `max`, with no `ping` needed. The server checks the store the query goes to. If
  that store does not support the feature, the client gets a 501 with the code
  `unsupported-query-feature` and a message that names the feature, not a bare 500.
- **Dates.** With a `url`, a date came back as `{__dt: '…'}`. It is a `Date` now, as without a `url`.
  This is a breaking change for code that read `__dt`.
- **Query contexts.** A query with `getQueryContext('user')` was always refused by the server, whose
  contexts are not the caller's. `RemoteDataset` now fills in the caller's value when it sends, in
  reads, writes and transactions. Without a value nothing is sent: a select gives `null`, a write
  rejects with `UnresolvedContextError`. A property of a context (`getQueryContext('user').name`) is
  refused before it is sent. The server still refuses a reference.
- **Broken answers.** An answer that breaks off while its body is read is a
  `RemoteDatasetUnreachableError`, not a raw network error. With a `url`, an empty 200 is a
  `RemoteDatasetError`; it used to pass for "no match" or a finished commit. Nothing is sent again.
- **`graph-not-routed`** is a refusal the client knows, like the other graph codes.

The access rules do not change, and they run before the new store check. `ping` and its answer do
not change either.

Tests go the whole way over a local HTTP server to core's `SparqlDataset` on Oxigraph, which runs in
process and is a new dev dependency: grouped rows, `having`, min and max in a select and in a
condition, dates, refusals, and a protected shape in every part of a grouped query.

What stays refused has a backlog document with options and a recommendation: shape sync (007),
ontology mode `default` (008), a delete without a shape (009), triples and terms reads (006). So has
a commit whose answer is lost, which core reports as rolled back though it may be done (010).

## Outcome per finding

| Finding | Outcome |
| --- | --- |
| 79 dates | Fixed. The url form reads an answer with `JSONParser`, the counterpart of the `JSONWriter` the server answers with. `@_linked/server-utils` is raised to `^2.1.1`: in 2.1.0 `Server.call` read dates over HTTP with `JSON.parse`, so the form without a url had the same fault in a browser. |
| 80 `keepIncoming` | Not changed: [backlog 007](../backlog/007-shape-sync-replace-through-remote-dataset.md). The sync's create is refused as well (403, a chosen id), so it fails for a new shape too. |
| 81 features | `groupBy`, `min`, `max` fixed. `shapelessDelete`: [backlog 009](../backlog/009-shapeless-delete-over-call.md). Triples and terms: [backlog 006](../backlog/006-triples-reads-over-call.md), with a proposed rule. |
| 82 `graph-not-routed` | Fixed. |
| 83 ontology mode `default` | [Backlog 008](../backlog/008-ontology-default-mode-through-remote-dataset.md). |
| 84 broken-off answer | Fixed. |
| 88 empty 200 | Fixed with a `url`. The server answers `null` for a commit and a rollback, so an empty body is never an answer. Without a `url` it is `Server.call` in server-utils that reads it as `undefined`: [backlog 010](../backlog/010-commit-without-a-clear-answer.md). |
| 89 commit without a clear answer | Core's code: [backlog 010](../backlog/010-commit-without-a-clear-answer.md). |
| Query contexts | Fixed in `RemoteDataset`, both forms. |

## Decisions

1. **`supports` is fixed, not read from `ping`** (the owner: make it work rather than limit the
   client). A list from `ping` would hold only what every store of the server has, and be empty until
   `init()` was answered. The server decides per query, on the store it goes to. Nothing is run
   wrongly: `LinkedStorage` refuses a store that does not declare the feature, and the envelope names
   the feature in `requires`. `transactions` still depends on `ping`: a query with a txId must not
   reach a server that holds no transactions.
2. **The check sits in `authorizeGenericQuery`**, after the access rules, so `/call`, `/api/*` and a
   query in a transaction share it, and a caller who may not run the query does not learn what the
   store lacks. It calls core's `assertQuerySupported`, as `LinkedStorage` does; that error is a plain
   `Error`, which the call route answers with a bare 500. In a transaction the refusal rolls it back,
   as any other.
3. **501, not 400**: the query is right, the store cannot run it. `Server.call` does not retry a 501.
4. **A chain of servers.** When the server's store is itself a `RemoteDataset`, the refusal of the
   server behind it is passed on with its own words. `RemoteDatasetError.detail` holds them, since
   `message` names the inner server's url, which a client should not see.
5. **A grouped query needs no new access rule.** `QueryAccess` walks the whole query, so a protected
   shape is found in a key, an aggregate, `having` and a condition. The tests hold that for each.
6. **An aggregate in the condition of a count or an ask** is refused by core itself, with or without
   a server.
7. **Status 0 for a broken-off answer**, as for no answer, also when the status line had arrived: the
   answer as a whole did not. The readme says that a write may have been carried out.
8. **Contexts are filled in on the JSON that is sent**, just before sending. `subject`, `subjects`,
   `targetId` and `ids` take the bare IRI, every other place `{"@id": …}`. A missing value throws
   core's own `UnresolvedContextError`, so core's builders answer as they do for a store called
   directly, and an open transaction stays open.
9. **A context without a value in `{remove}` or `.forAll`** is written by core as `null`, without its
   name. The removal would do nothing on the server and look done, so nothing is sent and the error
   names the place instead. A select with such a `.forAll` gives `null`; on `InMemoryDataset` it
   gives `[]`.
10. **Core keeps contexts per process**, not per request or task. On a backend with several users at
    once the value may be another request's. That is so for every store, and the readme says it.

## Verification

- Each fix failed its test first.
- `npm test`: `Test Suites: 2 skipped, 40 passed, 40 of 42 total`; `Tests: 2 skipped, 570 passed, 572
  total` (before: 39 suites, 550 tests). The two skipped suites need a live Fuseki, which was not
  available.
- `npm run build` (`linked build`): `✔ Build successful`. `npx tsc -p tsconfig-esm.json --noEmit`: no
  output.
- Existing tests changed: the four that pin `supports`, which lists more now.

## Follow-ups

- Backlog 006 to 010. The rules proposed in 006 and 009 belong to `@_linked/server-utils`.
- The form without `url` loses the code of a refusal over HTTP, not its message (backlog 002, item 5).
