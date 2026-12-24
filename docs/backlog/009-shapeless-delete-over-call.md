---
summary: >
  A delete without a shape (`Shape.delete(ids)`) deletes the nodes in every data graph of a dataset.
  No access rule covers it: the generic plane answers 400 and `RemoteDataset` does not declare
  'shapelessDelete'. Proposed: a permission of its own in `withAccess`, denied when absent.
packages: [server, server-utils]
---

# 009 — A delete without a shape over `/call`

Source: core backlog 121, finding 81 (the part about `shapelessDelete`); report 032.

## Problem

`Shape.delete(ids)` removes the nodes, whatever their type, from every data graph of the one dataset
`LinkedStorage` knows. Through a `RemoteDataset` core refuses it before it is sent. A body posted by
hand is refused with 400 ("Query kind does not match the endpoint"): `QueryAccess` in
`@_linked/server-utils` does not know the kind `delete_shapeless`.

The `write` rule does not cover it. A rule belongs to a store, and `QueryAccess` picks the stores by
the shapes a write touches. This one has none, so the default store's rule would decide, and a caller
with `write: 'session'` there could delete nodes of a shape routed to a protected store that shares
the dataset, or nodes in graphs no shape of theirs reaches.

## Reproduction

`remote-dataset-end-to-end.test.ts`, "queries the access rules do not cover":

```ts
await Shape.delete(id).exec(remote);              // core: 'shapelessDelete' is not declared
await remote.deleteQuery(Shape.delete(id));       // 400 from the server
```

## Options

1. **Leave it**: a client deletes with a shape (`Person.delete(id)`); backend code uses
   `LinkedStorage` directly.
2. **A permission of its own** in `withAccess`: `shapelessDelete: 'none' | (ctx) => boolean`, denied
   when absent and without a `'session'` value, as `graph`. `ctx` has the ids, the store and the
   caller. It is asked of the one store there is; with several `LinkedStorage` refuses the query, and
   the access check should refuse it first. `keepIncoming` stays refused.
3. **Look up the types first** and check the rule of each shape's store. It costs a read, races with
   writes, and says nothing about a node without a known type.

## Recommendation

Option 2, when an app asks for it: the rule in server-utils, then `delete_shapeless` in the plane and
`'shapelessDelete'` in `RemoteDataset.supports`. Until then option 1.
