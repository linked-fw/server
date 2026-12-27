---
summary: >
  `LINKED_ONTOLOGY_GRAPH=default` needs a store with `replaceDefaultGraphTerms`; `RemoteDataset` has
  none, so an app behind a data server cannot sync its ontologies in that mode. Core refuses it with
  a clear message. Low priority; recommended to leave it, as the graph modes work.
packages: [server, core, server-utils]
---

# 008 — Ontology mode `default` through a server

Source: core backlog 121, finding 83; report 032. Low priority (the owner).

## Problem

In the mode `default` core's `syncOntologies` replaces every term of the packages in the default
graph with one update, `IDataset.replaceDefaultGraphTerms({namespaces, subjects, insert})`. Only a
SPARQL store has it. Behind a data server the sync ends with "ontologyGraph is 'default', but the
store RemoteDataset cannot replace default-graph terms"; at boot that is logged and the boot goes
on. The same happens in the mode `package` when the server's store has no graph queries and core
falls back to the default graph.

The operation deletes every subject in the namespaces the caller names, and writes any triples into
the default graph, which holds the app's data. No shape is named, so `write` cannot judge it, and
`graph` is about named graphs with a record.

## Reproduction

```ts
setGraphTargets({ ontologyGraph: 'default' });
await syncOntologies(new RemoteDataset({ url }));        // rejects, nothing is written
```

## Options

1. **Leave it**: `package` or a shared graph IRI works over HTTP, under the `graph` rule.
2. **A method on the wire**, `replaceDefaultGraphTerms`, with a permission of its own in `withAccess`
   (denied when absent), a function that sees the namespaces and the subjects, and a check that
   `insert` names no subject outside them.
3. **The server syncs itself**: the data server runs its own ontology sync at boot, so no client
   writes ontologies.

## Recommendation

Option 1. Option 2 only when an app needs the default graph behind a server; option 3 is what a host
with `LINKED_GRAPH_WRITER=host` does already.
