---
date: 2026-12-27
summary: >
  `RemoteDataset` sends paths of a query context with core's `fillQueryContexts`, and the server reads
  them under the access rules. Tested over HTTP that a wrong stated shape gives nothing back, and what
  happens when the node is in another store.
packages: [server, server-utils]
---

# 034 — Paths of a query context

Part 1 of core's plan 130, on top of report 033.

## PR

**Title:** Paths of a query context through RemoteDataset

- `RemoteDataset` fills contexts in with core's `fillQueryContexts`, so a path goes along. Its own
  function for it is gone, and with it the refusal of a property of a context.
- The server accepts `{"@id", "@path"}` and still refuses `@ctx`, also with a path and in a quantifier.
- `@_linked/core` is `^5.5.0`.

## Decisions

1. **The server needed no code.** Core decodes the new form; server-utils judges it (its report 012).
2. **What the caller says of the node is not trusted.** The rules ask the store of the stated shape,
   and the query has the type of the node in it. The test compares every answer, and the store after
   every write, for a node with a matching value, one with another value and no node at all: all the
   same, in 28 places of a query. The same values on an instance do change it.
3. **One store runs the query**, that of its own shape. A node that is only in another store has no
   value: a comparison is false and its negation true, a count is 0. The other store is not asked, but
   its rule still has to allow the query.

## Open

- Core refuses a count as a computed value of an update, of a context as of any path.
- A shape without a target class cannot be stated: the store has no type to ask for, and the query
  fails with 500, as a query of such a shape does.

## Verification

Run against `@_linked/core` 5.5.0 from npm and a packed local build of server-utils' `feature/query-context-paths`.

- `npm run build`: `✔ Build successful`.
- `npm test`: 582 passed, 2 skipped (before: 579 and 2). The skipped ones need a live Fuseki.

**Release order:** server-utils 3.0.0, then this one. Until then `npm ci` fails here, and with it every
CI job. After it, add that version's `integrity` to its entry in the lockfile (`npm view
@_linked/server-utils@3.0.0 dist.integrity`): `npm install` does not add a missing one.
