---
"@_linked/server": patch
---

The generic query endpoints (`/call/@_linked/server/deleteQuery`, `/api/delete`) now refuse a delete with `keepIncoming: true` (400): it let a client delete a node and leave the links to it, past an app's checks on those links. Backend code passing a live builder is unaffected. An app whose store is a `RemoteDataset` and that writes its own shape graphs (`LINKED_GRAPH_WRITER=app`) can no longer run core's one-time shape-sync cleanup through this plane; such an app leaves graph writing to the host (`LINKED_GRAPH_WRITER=host`).
