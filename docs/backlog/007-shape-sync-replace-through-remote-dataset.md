---
summary: >
  Core's `syncShapes` writes a shape with a delete that carries `keepIncoming` and a create with a
  chosen IRI; the generic plane refuses both (400, 403), so the sync cannot write a shape through a
  `RemoteDataset`. Both refusals protect data and stay. Recommended: core writes shapes through a
  server with graph queries, which the store's `graph` rule covers.
packages: [server, core, server-utils]
---

# 007 — `syncShapes` cannot write a shape through a server

Source: core backlog 121, finding 80; report 032.

## Problem

`writeShape` in core (`shapes/syncShapes`) sends two queries for each shape, also for one the store
does not hold yet, and the plane refuses both:

1. A delete of the `NodeShape` with `keepIncoming: true`, which leaves the links of other shapes to
   it. `toQueryBuilder` (`src/utils/queryPlane.ts`) answers 400. Since 4.0.2 that is on purpose: with
   `keepIncoming` a client can delete a node and leave the links to it, past an app's checks on those
   links. Only backend code, passing a live builder, may do that. (The default-graph cleanup in
   `shapes/syncShapeGraphs` sends the same delete.)
2. A create at the shape's IRI. `QueryAccess` answers 403 ("the server assigns the ids of new
   nodes"): an id the client chose could be that of a node that exists. So allowing the delete alone
   would make things worse: the stored shape would be gone, and the create refused.

The syncs that write whole graphs (`LINKED_SHAPE_GRAPH=package` or a shared graph) send
`graph_create` and `graph_replace` under the store's `graph` rule, and are not affected but for the
one-time cleanup.

## Reproduction

```ts
const remote = new RemoteDataset({ url, token });
await syncShape(Person, remote)();   // 400 keepIncoming is not accepted by the generic query endpoints
await Person.create({ name: 'Z' }).withId('http://example.org/z').exec(remote);   // 403
```

`query-plane-hardening.test.ts`, "deletes that keep incoming links", pins the first refusal.

## Options

1. **Core's sync does not need it.** Through a store with graph queries it writes the shapes as a
   graph (as `syncShapeGraphs` does), and it refuses, with that advice, a store that takes neither.
   Nothing changes in what a client may do.
2. **Allow both queries for shapes only**, when their shape is `NodeShape`. The exception would hang
   on a shape IRI the client sends, and `write` on that store does not say that links may be left
   behind or ids chosen. A create that fails leaves links to nothing.
3. **An explicit permission** in `withAccess` for each (`keepIncoming`, chosen ids), a function,
   denied when absent. Sound, but two rules for one internal caller, and the pair of queries is not
   atomic on a store without transactions.
4. **Leave it**: apps behind a server use the package graphs, or `LINKED_GRAPH_WRITER=host`.

## Recommendation

Option 1, in core. Until then option 4, which the readme states. Do not lift the refusals here.
