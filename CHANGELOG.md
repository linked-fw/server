# @\_linked/server

## 5.1.0

### Minor Changes

- [#250](https://github.com/linked-fw/server/pull/250) [`4a89a81`](https://github.com/linked-fw/server/commit/4a89a819f25d481621b8237cae9839effd65d9b2) Thanks [@flyon](https://github.com/flyon)! - A client can use a query context that only the server knows, such as who is signed in: `getQueryContext('user', Person)` (needs `@_linked/core` `^5.6.0`). The query names it, and the server fills it in on `/call` and `/api/*`, before the access rules are checked. `@_linked/auth` sets `user` and `userAccount` for each request already; without it, one line in `backend.ts`:

  ```ts
  setQueryContext(
    "user",
    () => currentRequest()?.linkedAuth?.user ?? null,
    Person,
  );
  ```

  - Only a function set at boot answers a client, or what was set during that request. A plain node set at boot does not.
  - Without a value a select answers `null`; a count, an ask and a write are refused with 409 `query-context-unresolved` (`CONTEXT_UNRESOLVED`). This was a 400 for every query context.
  - `RemoteDataset` sends the names of contexts that its process never set, or set to `undefined`. It did not send such a query, and still does not for one that is `null`: nobody. A frontend that sets nothing calls `setQueryContext('user', undefined)` after signing in or out, so that its live queries run again. A backend with a `url` sends them only with the user's token: without it the data server would answer for the backend's own account.
  - **Changed:** `setQueryContext` during a request holds for that request only, and a request does not see a plain node that was set outside it. Both were shared by all requests. Give a value that all requests use as a function.
  - `/api/*` sends the `code` of a refusal beside its `error`.

## 5.0.0

### Major Changes

- [#249](https://github.com/linked-fw/server/pull/249) [`1f17fa5`](https://github.com/linked-fw/server/commit/1f17fa517a87d1c6d0861b373328e3ae53c8af4d) Thanks [@flyon](https://github.com/flyon)! - Works with `@_linked/core` 5 (`^5.5.0`) and `@_linked/server-utils` 3. Read core's changelog for 4.0.0 to 5.5.0 before you upgrade: queries, shape IRIs and transactions change there. Upgrade the browser app, the app server and the data server together.

  - **Access rules** cover what core 5 can say, and refuse more than before: see the changelog of server-utils 3.0.0.
  - **`RemoteDataset.supports`** also lists `sharedNodes` (paths that share a node) and every query extension registered in this process. The server checks them on the store the query goes to, and refuses with 501 `unsupported-query-feature`.
  - **Literals of another datatype** arrive as `TypedLiteral`, or as the value of the query extension that has the datatype, in both forms.
  - **Lost answers.** A commit or write without a clear answer is told from a refusal: core's `isOutcomeUnknown(err)` is true and a transaction's `state` is `'unknown'`, not `'rolledBack'`. When the server's own store gave it no clear answer, it answers 500 with the new code `outcome-unknown` (`OUTCOME_UNKNOWN`).
  - **Breaking:** without a `url`, `RemoteDataset` sends a write, a commit and `beginTransaction` once. It sent them up to 3 times on a lost connection, a 502, 503 or 504, which could write twice. A 200 without a readable body is an error there too.

### Minor Changes

- [#249](https://github.com/linked-fw/server/pull/249) [`1f17fa5`](https://github.com/linked-fw/server/commit/1f17fa517a87d1c6d0861b373328e3ae53c8af4d) Thanks [@flyon](https://github.com/flyon)! - `RemoteDataset` sends paths of a query context, of any length, with `@_linked/core` 5.5 (`^5.5.0`):

  ```ts
  const user = getQueryContext("user", Person);
  Person.select((p) => p.name).where((p) =>
    p.hobby.equals(user.bestFriend.hobby),
  );
  ```

  Such a query was refused before it was sent. Now the caller's node is filled in and the server reads the path in the query itself, under the access rules of every shape on it. The node has to be an instance of the stated shape in the store the query goes to, else it has no value.

## 4.1.0

### Minor Changes

- [#246](https://github.com/linked-fw/server/pull/246) [`d9e7473`](https://github.com/linked-fw/server/commit/d9e747391a1ae73dce02c60417b82c25fe8939f8) Thanks [@flyon](https://github.com/flyon)! - `RemoteDataset` sends grouped selects and `min`/`max`, and its answers and errors are what a store called directly gives:

  - `supports` is `['ask', 'groupBy', 'min', 'max']` in both forms, without a `ping` first (`'transactions'` still only after a `ping` that listed them). Until now core refused such a query before it was sent, whatever the server's stores can do. The server checks the store the query routes to, after the access rules, and answers one the store does not support with 501, the code `unsupported-query-feature` (exported as `UNSUPPORTED_QUERY_FEATURE`) and core's message, on `/call` and `/api/*`; a server whose own store is a `RemoteDataset` passes that refusal on.
  - **Breaking:** the url form resolves a date as a `Date`, as the form without `url` does, not as `{__dt: '…'}`. Code that read `__dt` drops that. The `@_linked/server-utils` range is raised to `^2.1.1`, whose `Server.call` reads dates the same way over HTTP.
  - An answer that breaks off while its body is read is a `RemoteDatasetUnreachableError` (status 0), not the raw network error. A write that ends so may have been carried out.
  - A graph query refused with `graph-not-routed` arrives as a `GraphQueryError` with that code.
  - `RemoteDatasetError.detail` is the server's own message (the body's `error`), without the url that `message` names.
  - Query contexts (`getQueryContext('user')`) work: the caller's value is filled in when the query is sent, in both forms, also in a write and in a transaction. Until now the server refused every such query with 400. Without a value nothing is sent: a select resolves `null`, a write rejects with core's `UnresolvedContextError`. A property of a context (`getQueryContext('user').name`) is refused before it is sent: read the value first.
  - With a `url`, a 200 with an empty body is a `RemoteDatasetError`. It was read as `undefined`, so a commit counted as done and a select as no match.

## 4.0.2

### Patch Changes

- [#243](https://github.com/linked-fw/server/pull/243) [`65d7819`](https://github.com/linked-fw/server/commit/65d781957d7bd4dd417ae493b325ae12898a245f) Thanks [@carlenmy](https://github.com/carlenmy)! - The generic query endpoints (`/call/@_linked/server/deleteQuery`, `/api/delete`) now refuse a delete with `keepIncoming: true` (400): it let a client delete a node and leave the links to it, past an app's checks on those links. Backend code passing a live builder is unaffected. An app whose store is a `RemoteDataset` and that writes its own shape graphs (`LINKED_GRAPH_WRITER=app`) can no longer run core's one-time shape-sync cleanup through this plane; such an app leaves graph writing to the host (`LINKED_GRAPH_WRITER=host`).

## 4.0.1

### Patch Changes

- [#237](https://github.com/linked-fw/server/pull/237) [`99c0013`](https://github.com/linked-fw/server/commit/99c0013ca23f625b97b5fbbc26794d8dd31c6c44) Thanks [@flyon](https://github.com/flyon)! - Depends on @_linked/cli ^2.0.0 (was ^1.58.0)

## 4.0.0

### Major Changes

- [#235](https://github.com/linked-fw/server/pull/235) [`6307b9f`](https://github.com/linked-fw/server/commit/6307b9f39ba38cdf2bd05b7044505be564aaa309) Thanks [@flyon](https://github.com/flyon)! - The ontology is registered by `src/ontologies/index.ts` (core's `registerOntologies`), which the package entry imports; the package registers no prefix (an app's prefix map, `linked.app.json`, holds the prefixes; the ontology's data suggests one). `src/package.ts` exports `registerOntologies` instead of `linkedOntology`. Requires the `@_linked/core` major with `registerOntologies`. Removed: `ontologies/server.register`, `ontologies/lincd-server.register`, the `dataFiles` and `loadData` exports of `ontologies/server`, and the deprecated `lincd-server` prefix. The boot sync's source-package loader imports `src/ontologies/index.ts`.

### Patch Changes

- [#235](https://github.com/linked-fw/server/pull/235) [`723350d`](https://github.com/linked-fw/server/commit/723350db62241ca4dfa992a91ea0dc72abc0b806) Thanks [@flyon](https://github.com/flyon)! - Comments and the readme name `linked.app.json` as the file that holds `syncShapesOnBoot` (the app settings `linked start` passes to `LinkedServer`), and the ontology's name as the last segment of a first-party ontology namespace.

- [#235](https://github.com/linked-fw/server/pull/235) [`d10d6a1`](https://github.com/linked-fw/server/commit/d10d6a1068cd463071b0ffa81882ad54cbda0450) Thanks [@flyon](https://github.com/flyon)! - The ontology is declared in `package.json` `"linkedOntologies"` and its data states its suggested prefix and namespace (`vann:preferredNamespacePrefix`, `vann:preferredNamespaceUri`); the module stays hand-written (`"generated": false`). No import path or export changes.

## 3.14.1

### Patch Changes

- [#228](https://github.com/linked-fw/server/pull/228) [`0055400`](https://github.com/linked-fw/server/commit/0055400780a740ea3736f1fa8dad3d0efeb471a0) Thanks [@flyon](https://github.com/flyon)! - In dev, the shape generator for the app's own packages and the loading of a linked package's index go through core's `importPackageModule` (`@_linked/core/utils/importPackageModule`) instead of Vite's `ssrLoadModule`. Under `linked start` that is the host module loader, which gives each specifier the copy the app's own import gets, so an app that installs `@_linked/core` from npm no longer loads a second, Vite-evaluated core at boot (`[linked] 2 copies of @_linked/core's shape registry have loaded in this process`). Without a host loader the server keeps `ssrLoadModule` when it runs with Vite, and Node's `import()` otherwise. Requires `@_linked/core` 2.47.0 or later.

## 3.14.0

### Minor Changes

- [#223](https://github.com/linked-fw/server/pull/223) [`47f7d72`](https://github.com/linked-fw/server/commit/47f7d7294ef433e46c1098576286a5311ad55fb5) Thanks [@flyon](https://github.com/flyon)! - `POST /admin/sync-shapes` is removed from the admin channel. A host that changed an app's shape
  code asks `POST /admin/graph-content {reload: [packages]}`: it reloads those packages (in dev),
  registers the ontologies again, runs the shape check and answers the content of the app's graphs,
  writing nothing; the host writes them (`LINKED_GRAPH_WRITER=host`). The route answers 404, and
  `ShapeSyncResult`, `parseSyncShapesBody`, the `syncShapes` admin handler and
  `syncOntologiesThenShapes` are gone.

  The env boot flags `LINKED_SYNC_SHAPES_ON_BOOT` and `LINKED_SYNC_ONTOLOGIES_ON_BOOT` are removed.
  The boot syncs the shapes and the ontologies when the app writes its own graphs
  (`LINKED_GRAPH_WRITER` unset or `app`) and `linked.config` does not set `syncShapesOnBoot: false`,
  the one switch for both. `shapeSyncOn(configFlag)` takes the config switch only;
  `bootSyncsOntologies` is gone.

- [#223](https://github.com/linked-fw/server/pull/223) [`c7e09cc`](https://github.com/linked-fw/server/commit/c7e09cc4e8c1d04d418e5d730890e517f1406c62) Thanks [@flyon](https://github.com/flyon)! - The boot's ontology and shape syncs follow the app's storage
  routing through core's routed syncs: each package's graphs go into every dataset the routing needs
  them in, a graph routing no longer sends to the default dataset is dropped there, and one left in
  another dataset is reported. With pins the boot logs one line naming the target datasets; the
  earlier warning that the syncs write into the default dataset only is gone.

  New `LINKED_GRAPH_WRITER=app|host`: under `host` the app writes no shape or ontology graph, and
  `GET /admin/routes` reports `graphWriter`. New `POST /admin/graph-content {packages?, reload?}` on
  the admin channel answers, writing nothing, each package's shape and ontology graph and the app's
  own shape graph as `{graph, mediaType, text, hash, sources}`: the exact bytes and hash the
  `'package'`-mode sync writes.

- [#223](https://github.com/linked-fw/server/pull/223) [`34ac38d`](https://github.com/linked-fw/server/commit/34ac38d7f5f7a8c695504598bd4b7b82dca77485) Thanks [@flyon](https://github.com/flyon)! - One read method, for `@_linked/core`'s `IDataset.readQuery` (core 2.46, DSL-JSON 1.10; the `@_linked/core` range is raised to `^2.46.0`). The generic provider's `selectQuery` and `askQuery` endpoints are replaced by one, `POST /call/@_linked/server/readQuery` (`@callable('public')`), which answers a select, a count or an ask: the body's kind is read before it is decoded (`readKindOfJSON`) and picks the access rule (`select` for a select or a count, `ask` for an ask), and the decoded query must be of that kind. A triples or terms read, a graph query and a write posted to it answer 400 (and roll back the caller's transaction they name). `/api/select` checks its read by kind the same way (an ask posted there is now answered, under the ask rule, where it was refused with 400; a body naming a transaction that does not decode now rolls it back). A store's function `read` rule sees `operation: 'ask'` for an ask, as it did from `askQuery`. `RemoteDataset` implements `readQuery` (select, count and ask go to the `readQuery` endpoint; triples and terms reads are refused without being sent) and declares `supports: ['ask']`, plus `'transactions'` after a ping that lists them. `graphQuery` and the write endpoints are unchanged. A client on an older `@_linked/server` gets `501 No provider` for its reads from this server.

- [#223](https://github.com/linked-fw/server/pull/223) [`6538642`](https://github.com/linked-fw/server/commit/653864235823695adbc1a1a21739226bace334bc) Thanks [@flyon](https://github.com/flyon)! - Store transactions over `/call`: `beginTransaction`, `commit(txId)` and `rollback(txId)` on the generic provider, and queries that carry a `txId` run in the caller's transaction (checked against the store rules as if sent alone; a refusal rolls it back). The server holds transactions only when every dataset `LinkedStorage` routes to declares `'transactions'`, and its `ping` then answers `supports: ['transactions']`. A txId is bound to the session's user; another caller's is refused. `RemoteDataset` declares `'transactions'` after such a ping (the no-url form now pings its backend for this), and gains `beginTransaction`, `commit` and `rollback`. A query with a txId on `/api/*`, and a graph query with one, are refused; any refusal of a request naming the caller's own transaction rolls it back.

## 3.13.0

### Minor Changes

- [#219](https://github.com/linked-fw/server/pull/219) [`bc51824`](https://github.com/linked-fw/server/commit/bc51824cd00843498e46d1267b34369e1eea9d5f) Thanks [@flyon](https://github.com/flyon)! - Boot loading decides which installed packages are linked from their `linked.kind` (any kind but `app`), through `linkedKind(json)` in `@_linked/server/utils/linkedDependencies` (the twin of `@_linked/cli`'s). `linkedPackage: true` is no longer read. `discoverLinkedDependencies` takes an optional third argument, the test for a linked package (default `isLinkedPackageJson`). This package's own `package.json` says `"kind": "library"`, merged into its `linked.serverOnly`.

- [#219](https://github.com/linked-fw/server/pull/219) [`865740c`](https://github.com/linked-fw/server/commit/865740c5ba110acede9941c208556cbe516dc09b) Thanks [@flyon](https://github.com/flyon)! - Quieter boot log:

  - The ontology and shape graph sync lines list the packages written and count the unchanged ones (`shape graph sync: written dep; 3 unchanged; app graph unchanged`), instead of listing every skipped package.
  - `shape check: …` is logged only when the check has findings.
  - The routing-pin warning is logged only for a boot sync that runs: `syncPinWarning` takes `{shapeSync, ontologySync}` and watches only the shapes those syncs write, so a boot with `syncShapesOnBoot: false` does not warn. A store without an `id` is named by its endpoint's dataset (`FusekiStore "app-main"`).

- [#219](https://github.com/linked-fw/server/pull/219) [`4580aa7`](https://github.com/linked-fw/server/commit/4580aa76c72e980a902c897a5df9e891cf498556) Thanks [@flyon](https://github.com/flyon)! - The packages an app lists in `linked.unpublishedPackages` (and, transitively, the lists of those packages) are its direct dependencies: boot loading finds them by npm name (npm's workspace link into `packages-local/`, else the checkout there), the shape sync's reload check accepts them, and the shape check reads each list as dependencies. Lists are read with `@_linked/cli/installed-packages`' `unpublishedPackages`, so a malformed list is an error.

- [#219](https://github.com/linked-fw/server/pull/219) [`47dc659`](https://github.com/linked-fw/server/commit/47dc6590562fd064b12a9c43b2573912593b9f4d) Thanks [@flyon](https://github.com/flyon)! - `RemoteDataset`'s url form sends the signed-in user's own Solid-OIDC access token instead of their
  WebID: for a query made in a user's HTTP request it asks `@_linked/auth`'s hook
  (`globalThis[Symbol.for('@_linked/auth:userTokenHeaders')]`, exported as `USER_TOKEN_HEADERS_HOOK`)
  and sends `x-linked-user-token` (`USER_TOKEN_HEADER`) with a fresh `DPoP` proof for that request.
  `forwardUserToken: false` turns it off.

  **Breaking:** `x-linked-end-user` is no longer sent; `forwardEndUser`, `END_USER_HEADER` and
  `currentEndUserWebId` are removed. A data server that read the WebID header verifies the token
  with `@_linked/auth`'s `verifySolidAccessToken` instead.

### Patch Changes

- [#219](https://github.com/linked-fw/server/pull/219) [`3d946b4`](https://github.com/linked-fw/server/commit/3d946b41fffdcd2189bdfb1592ed132a95b9ae10) Thanks [@flyon](https://github.com/flyon)! - The boot ontology sync log no longer has a "(default graph: the store has no graph queries)"
  case: core's ontology sync refuses such a store instead of falling back (core report 080), which
  the server reports as a failed ontology sync. The unused `fallback` field is gone from the
  `OntologyCore` type.

- [#219](https://github.com/linked-fw/server/pull/219) [`b39cddb`](https://github.com/linked-fw/server/commit/b39cddb14cc904b268edcebcba6a10b2b959b033) Thanks [@flyon](https://github.com/flyon)! - `RemoteDataset`'s url form never follows a redirect: a 3xx answer is a `RemoteDatasetError` with
  its status, so the bearer, the user's token and its proof are sent to the configured data server
  only.

- [#219](https://github.com/linked-fw/server/pull/219) [`757655e`](https://github.com/linked-fw/server/commit/757655e5a548eb2129742c7eedbee6b46908b6b8) Thanks [@flyon](https://github.com/flyon)! - Boot loading reads a `package.json` without `linked.kind` by the retired flags (`linkedPackage: true` is a `library`, `linkedApp: true` an `app`), so packages published before `linked.kind` still load until they are republished.

- [#219](https://github.com/linked-fw/server/pull/219) [`c457627`](https://github.com/linked-fw/server/commit/c45762703c589d91b52661c820b19f33c711548f) Thanks [@flyon](https://github.com/flyon)! - `POST /admin/sync-shapes` answers 200 with `shapeCheck.failed` when the shape check throws and both syncs succeeded (it answered 500). The sync-pin warning counts a sub-shape under the target class it declares, so a sub-shape with its own class is no longer reported as its parent's; `owl:Restriction` is watched with the ontology term classes.

## 3.12.1

### Patch Changes

- [#214](https://github.com/linked-fw/server/pull/214) [`654a3c2`](https://github.com/linked-fw/server/commit/654a3c2941ef49e317dd2ba58324f0221e894ca3) Thanks [@flyon](https://github.com/flyon)! - License: MIT (data under its original license)

## 3.12.0

### Minor Changes

- [#212](https://github.com/linked-fw/server/pull/212) [`2ac07c4`](https://github.com/linked-fw/server/commit/2ac07c49918f31d94bcec03821a0ab29b1811f85) Thanks [@flyon](https://github.com/flyon)! - The graph targets are one global setting (`@_linked/core` 2.42). At boot the server reads `LINKED_ONTOLOGY_GRAPH` / `LINKED_SHAPE_GRAPH` (an invalid value is still a fatal boot error) and calls core's `setGraphTargets` once, before the boot initialises the stores and before the syncs; it no longer sets targets on each store. `GET /admin/routes` reports the setting as `graphTargets` (`{ontologyGraph, shapeGraph}`) next to `graphTargetEnv`; the per-dataset `ontologyGraph` / `shapeGraph` fields are gone. New boot warning: when routing pins `NodeShape` / `PropertyShape` or the ontology term shapes (`rdfs:Class`, `owl:Class`, `rdf:Property`, `owl:ObjectProperty`, `owl:DatatypeProperty`, `owl:AnnotationProperty`) to a dataset other than the default one, the server names them and the dataset and says the syncs write into the default dataset only. `applyGraphTargetsFromEnv(env)` takes no stores any more. Requires `@_linked/core` 2.42.0.

## 3.11.0

### Minor Changes

- [#210](https://github.com/linked-fw/server/pull/210) [`f494caa`](https://github.com/linked-fw/server/commit/f494caadb531d8acdbd3729a31df7ffe3dfbd525) Thanks [@flyon](https://github.com/flyon)! - `LINKED_ONTOLOGY_GRAPH` and `LINKED_SHAPE_GRAPH` set where the stores keep the packages' ontology data and shapes (core 2.41's graph targets): `package` (default), `default`, or the absolute IRI of one shared graph. The server checks them at boot (an invalid value stops the boot, naming the variable) and fills them into every store that takes graph targets, where the store's own options leave them unset; a store that takes none (`RemoteDataset`) runs `package`, with a warning when the variables ask for another mode. `GET /admin/routes` reports each store's `ontologyGraph` / `shapeGraph` and the variables (`graphTargetEnv`). The boot log names a shared graph or the default graph when the syncs wrote there, and `shapeGraphs` reports `target`. The ontology phase's `graphs` / `droppedGraphs` no longer list the inference probe's temporary graphs. Needs `@_linked/core` ^2.41.0.

## 3.10.0

### Minor Changes

- [#208](https://github.com/linked-fw/server/pull/208) [`94a7776`](https://github.com/linked-fw/server/commit/94a77765eb3009fd531e0db2bfdfd1b59a9a2d79) Thanks [@flyon](https://github.com/flyon)! - The host control channel no longer reads the deprecated `CN_APP_ADMIN_SECRET` and
  `x-cn-admin-secret` names that 3.9.0 still accepted. Its secret comes from `APP_ADMIN_SECRET` and
  the `x-app-admin-secret` header only.

  Breaking changes:

  - `CN_APP_ADMIN_SECRET` is no longer read: a process started with only that variable has no
    control channel (every `/admin/*` route answers 404). Set `APP_ADMIN_SECRET`.
  - The `x-cn-admin-secret` header is no longer read: a request that carries the secret only there
    answers 401. Send `x-app-admin-secret`.
  - `LEGACY_ADMIN_SECRET_ENV`, `LEGACY_ADMIN_SECRET_HEADER` and the `warn` handler of
    `registerAdminRoutes` are removed, and `resolveAdminSecret` takes only the environment.

## 3.9.0

### Minor Changes

- [#206](https://github.com/linked-fw/server/pull/206) [`dc25a49`](https://github.com/linked-fw/server/commit/dc25a490a9a115e366d99f8db644d236043d609e) Thanks [@flyon](https://github.com/flyon)! - The host control channel reads its secret from `APP_ADMIN_SECRET` and its requests carry it in the
  `x-app-admin-secret` header. New route `GET /admin/routes` answers the graph routes the process
  runs with: `{datasets: [{store, id?, default, routes, defaultGraphShapes}]}`, one entry per dataset
  the router knows, `routes` as `{<shape IRI>: <graph IRI>}` as core's routing holds them once the
  app's storage file has run, and the shapes each dataset writes to its default graph. Like every
  `/admin/*` route it answers 404 when the process has no admin secret.

  Renamed, with a fallback (each old name logs one deprecation warning per process):

  - `CN_APP_ADMIN_SECRET` → `APP_ADMIN_SECRET`; the old variable is read when the new one is unset.
  - The `x-cn-admin-secret` header → `x-app-admin-secret`; the old header is read when the new one
    is absent.

  The secret is compared through sha256 digests of both sides, so the comparison does not reveal
  its length.

  No breaking changes: an app or host that sets only the old names keeps working. Requires
  `@_linked/core` `^2.39.1` (`getShapeGraphs` and `graphRoutingFor` in `utils/graphRouting`).

- [#206](https://github.com/linked-fw/server/pull/206) [`fe012b1`](https://github.com/linked-fw/server/commit/fe012b1291d45763d779e8a8b0e9c18900efbca4) Thanks [@flyon](https://github.com/flyon)! - Shape graphs in the app. The boot and `POST /admin/sync-shapes` sync the registered shapes with
  core's `syncShapeGraphs`: each package's shapes in its own named graph
  (`{package IRI}/graph/shapes`, a `ShapesGraph` record in the graph registry), skipped when the
  stored content hash matches. An installed package's graph comes from its built
  `lib/esm/data/shapes.ttl`; the app's own packages (the app and its workspace packages) are
  generated in process, in dev through Vite's loader; the app's single-owner shapes go in
  `{DATA_ROOT}/graph/shapes`. The boot logs the graphs it writes, and the route reports them as
  `shapeGraphs`. A graph refusal `graph-not-routed`, and any graph refusal code the server does not
  know, is answered 400.

  Breaking changes:

  - The default-graph shape sync is replaced: shapes are written into shape graphs, and the shapes an
    earlier server wrote into the default graph are removed there once their package's graph holds
    them. A store without graph queries still gets the default-graph sync.
  - An installed package without `lib/esm/data/shapes.ttl` gets no shape graph, and its shapes are
    not generated: packages need a release built with a cli that writes `shapes.ttl`.
  - `ShapeSyncResult.written` (the route's `written`) counts the shape graphs written, not shapes;
    `shapeGraphs` holds the detail.
  - `LINKED_SYNC_SHAPES_PRUNE_ORPHANS=true` drops the shape graphs of packages no longer registered
    (never the app's own graph), instead of default-graph node shapes; it is skipped, with a warning,
    while a registered package has no `shapes.ttl`.
  - Requires `@_linked/core` `^2.39.1` (`shapes/syncShapeGraphs`, `shapes/shapesToTurtle`).

  Deprecated: `materializeShapes` and `SyncShapesFn` in `utils/syncShapes` stay as they were, for
  code built against an earlier server; `syncShapeGraphsInto` replaces them.

  An own package whose shapes could not be generated (the dev loader failed and the server's core
  holds none of them) is listed in `withoutTurtle`, with a warning, instead of being left out of the
  report.

## 3.8.0

### Minor Changes

- [#204](https://github.com/linked-fw/server/pull/204) [`f1dc1a6`](https://github.com/linked-fw/server/commit/f1dc1a6fec0abae90c711daec51e929a9587b582) Thanks [@flyon](https://github.com/flyon)! - Graph queries through the server (named graphs and the graph registry, `@_linked/core`'s
  `graphQuery`):

  - `RemoteDataset.graphQuery`: graph queries (`graph_create`, `graph_replace`, `graph_patch`,
    `graph_drop`) go out on the query wire like every other query, with the same token and
    end-user header. A refusal comes back as core's `GraphQueryError` with its code; a server or
    gateway without the method (404, 501) reads as `unsupported-query-kind`, so the ontology sync
    falls back to the default graph there.
  - In the url form, `RemoteDataset` expands `graphs.allOntologies` and `graphs.allShapes` in a
    read's `.from()` set from its own graph-registry cache (per dataset, keyed by the url and the
    dataset the server names in its `ping`, updated by its own graph queries, re-read after 30
    seconds); `invalidateGraphRegistry(dataset?)` drops it. When the registry cannot be read, the
    names are sent unexpanded.
  - The generic plane answers `/call/@_linked/server/graphQuery`: the body is checked with core's
    `parseGraphQuery`, the `graph` rule of the store its record class routes to decides
    (`withAccess({graph})`; no rule refuses with 403), and `LinkedStorage.graphQuery` runs it. A
    store's refusal answers with a status and its code: `{error, code}` (409 `graph-exists`, 409
    `graph-not-registered`, 400 `graph-name-read-only`, 501 `unsupported-query-kind`). Any
    `ServerCallError` carrying a string `code` now sends it in the error body.
  - Control channel: `POST /admin/graph-registry-changed {dataset}` (with `CN_APP_ADMIN_SECRET`)
    drops the process's cached graph registry, so the next expanding read re-reads it.
  - The ontology phase (boot and `POST /admin/sync-shapes`) reports and logs the graphs the sync
    wrote and dropped (`ontologies.graphs`, `ontologies.droppedGraphs`), and says when a store
    without graph queries got the default-graph sync.

  Breaking changes:

  - Requires the `@_linked/core` with graph queries (`IDataset.graphQuery`, `NamedGraph`, the graph
    registry cache), which in turn requires `ghcr.io/linked-fw/fuseki:6.2.0-2` or a store that
    builds its hierarchy from the registry; and the `@_linked/server-utils` whose `QueryAccess` has
    the `graph` operation (with an older one every graph query is refused). Both ranges are raised
    at release.
  - Graph queries on the generic plane are refused unless the store declares a `graph` rule with
    `withAccess`.
  - `.from(graphs.allOntologies)` and `.from(graphs.allShapes)` reads through a url-form
    `RemoteDataset` now also select the `OntologyGraph` and `ShapesGraph` records on the data
    server; its read rule decides whether they are answered (when refused, the names go
    unexpanded).
  - A `ServerCallError` that carries a string `code` now sends it in the error body
    (`{error, code}`).

## 3.7.0

### Minor Changes

- [#202](https://github.com/linked-fw/server/pull/202) [`9e9cf47`](https://github.com/linked-fw/server/commit/9e9cf479c42c82a287a640c6f02c300186653176) Thanks [@flyon](https://github.com/flyon)! - Ontology data: labels, descriptions and types for every term.

  - `src/data/server.ttl` gains the ontology node (`dcterms:title`, `dcterms:description`,
    `owl:versionInfo`) and the seven terms it lacked (`LincdWebApp`, `LincdAPI`, `hasAPI`,
    `N3FileStore`, `BackendAPIStore`, `ownPackage`, `maintainsPackage`), and is written in the
    deterministic Turtle form. All 11 terms are typed (`owl:Class`, was `rdfs:Class`, or
    `owl:ObjectProperty`) with an English label and comment; the labels say "Linked", not "LINCD".
  - Two axioms: `server:BackendFileStore` and `server:BackendAPIStore` are `rdfs:subClassOf`
    `server:BackendStore`. No shape targets these classes.

- [#202](https://github.com/linked-fw/server/pull/202) [`4e992f4`](https://github.com/linked-fw/server/commit/4e992f458ab3366bbd673a74d12105217c289190) Thanks [@flyon](https://github.com/flyon)! - The server syncs the class hierarchy of every registered ontology into its app data and runs core's shape check before its shape sync, at boot and on `POST /admin/sync-shapes`, whose answer gains `ontologies: {written, skipped}` and `shapeCheck: {errors, warnings}`. The boot's ontology sync follows the shape sync's switches; `LINKED_SYNC_ONTOLOGIES_ON_BOOT=false` turns off only it. The server's own ontology data is Turtle (`data/server.ttl`), and the server no longer calls `autoLoadOntologyData`.

- [#202](https://github.com/linked-fw/server/pull/202) [`4fcafde`](https://github.com/linked-fw/server/commit/4fcafde29dca73f34d45ce5054f24dba79f0d89b) Thanks [@flyon](https://github.com/flyon)! - At boot and on `POST /admin/sync-shapes`, every linked package the server discovered in the app's
  dependency tree registers its ontologies (core `registerInstalledOntologies`) before the ontology
  sync and the shape check, so a package the app only deep-imports shape files from
  (`@_linked/schema/shapes/Person`) is synced and checked too.

- [#202](https://github.com/linked-fw/server/pull/202) [`49a02be`](https://github.com/linked-fw/server/commit/49a02bea25b9526bf732a01db20cd1a33b9560e0) Thanks [@flyon](https://github.com/flyon)! - The ontology registration before the sync and the shape check also covers the app's own workspace
  packages (`linkedPackage: true` under its `workspaces`), which the dependency walk misses when no
  package imports them (a host app clone's `packages/<slug>-ont`). In dev, a package without a
  built `lib/` registers from `src/ontologies/*.register.ts` through Vite's `ssrLoadModule` (core
  `registerInstalledOntologies`' `importModule`); a built app skips it.

## 3.6.1

### Patch Changes

- [#200](https://github.com/linked-fw/server/pull/200) [`935d0ca`](https://github.com/linked-fw/server/commit/935d0caf014cae8c71ae3b40963305ac8d43792c) Thanks [@flyon](https://github.com/flyon)! - `POST /admin/sync-shapes` now answers which packages it reloaded (`reloaded`) and the node shapes registered afterwards (`shapes`), refuses (400) package names that are not valid npm names, `@_linked/*` packages, or neither the app nor one of its direct dependencies, and times out a hung sync (`LINKED_SHAPE_SYNC_TIMEOUT_MS`, default 120 s) or source reload (`LINKED_SOURCE_RELOAD_TIMEOUT_MS`, default 60 s) so the queue is released. The README documents the control channel and the side effects of a reload and a restart.

## 3.6.0

### Minor Changes

- [#198](https://github.com/linked-fw/server/pull/198) [`8ff798a`](https://github.com/linked-fw/server/commit/8ff798a59104a1283c5a5ec9312a29e56f103c03) Thanks [@flyon](https://github.com/flyon)! - Add `POST /admin/sync-shapes` to the host control channel (`CN_APP_ADMIN_SECRET`). It re-syncs the app's registered shapes into its app data exactly as the boot does (core `syncShapes`, writing only shapes whose stored hash differs) and answers `{written, orphanScope}`; a failed sync answers 500 `{error}`. The optional body `{packages: [...]}` names packages whose source changed on disk: in dev their modules are invalidated in Vite and their backends reloaded first, so a shape file the host has just written is registered before the sync. Source reloads (`onSourceChange`) now run one at a time, and `LinkedServer.resyncShapes()` is available to code in the process.

## 3.5.0

### Minor Changes

- [#193](https://github.com/linked-fw/server/pull/193) [`e4f2510`](https://github.com/linked-fw/server/commit/e4f251007b3f8f28ada5ed2d83daef4cda8ec15c) Thanks [@flyon](https://github.com/flyon)! - The server enforces and reports the `'signed-in'` callable level from `@_linked/server-utils` 1.14: a `'signed-in'` method answers 401 without a session. A method declared with the deprecated alias `'user'` is treated exactly the same, and `resolveCallable` reports it as `'signed-in'`. Requires `@_linked/server-utils` ^1.14.0.

## 3.4.1

### Patch Changes

- [#192](https://github.com/linked-fw/server/pull/192) [`9109073`](https://github.com/linked-fw/server/commit/9109073db79ed4b8fe90cdf89cda61f45905a7e2) Thanks [@flyon](https://github.com/flyon)! - `RemoteDataset` no longer imports `@_linked/server-utils/utils/CallContext` (which imports `node:async_hooks`): it reads the call context from the store that module shares on `globalThis`, so the store loads in the browser again.

## 3.4.0

### Minor Changes

- [#190](https://github.com/linked-fw/server/pull/190) [`1059665`](https://github.com/linked-fw/server/commit/10596652c4f481c96c50cb711ba63df0051e4e1e) Thanks [@flyon](https://github.com/flyon)! - `RemoteDataset`'s url form sends the signed-in user's WebID of the current call as `x-linked-end-user` (exported as `END_USER_HEADER`). A system context, an anonymous request and code outside any call send none; `forwardEndUser: false` turns it off.

## 3.3.0

### Minor Changes

- [#187](https://github.com/linked-fw/server/pull/187) [`33a34ea`](https://github.com/linked-fw/server/commit/33a34eaf62deb591140542d8d324ae3ea0eb74a4) Thanks [@flyon](https://github.com/flyon)! - A second copy of this package in one process no longer falls back to defaults: `server.rawQueries`, `server.rpcExposure` and the host's query catalog resolver live on `globalThis` (core's `sharedState`), and the process setup (cookie-jar `fetch`, `process` error listeners) runs once per process. `RemoteDatasetError`, its two subclasses and `FatalStartupError` are branded, so `isLinkedError(err, RemoteDatasetUnreachableError)` from `@_linked/core` matches one thrown by another copy. Requires `@_linked/core` 2.36.0.

## 3.2.0

### Minor Changes

- [#185](https://github.com/linked-fw/server/pull/185) [`0525786`](https://github.com/linked-fw/server/commit/05257867d02ad8057a8691f61e94f1bbb937c56d) Thanks [@flyon](https://github.com/flyon)! - `RemoteDataset.init()` now resolves the data server's `ping` body, and the store keeps it as the readonly `info` (type `RemoteDatasetPingInfo`). A gateway that names the dataset it serves (for example `{ok, projectId, branchName, dataset, forked}`) lets an app log at startup which dataset its data goes to. The no-url form resolves `undefined`, as before.

## 3.1.0

### Minor Changes

- [#181](https://github.com/linked-fw/server/pull/181) [`059dd58`](https://github.com/linked-fw/server/commit/059dd584bc95efac30ba5e9831b69a9931236690) Thanks [@flyon](https://github.com/flyon)! - Query-plane shape catalog hook: `setQueryCatalogResolver(resolver)` in `@_linked/server/utils/queryPlane` lets the host supply the `ShapeCatalog` each generic query request (`/call/@_linked/server/*Query`, `/api/*`) is decoded in. The access check and the store lower the query in that catalog. A resolver that throws a `ServerCallError` answers with its status; any other throw answers 500 `Shape catalog unavailable`. Without a resolver, behaviour is unchanged. Requires `@_linked/core` 2.35.0.

## 3.0.0

### Major Changes

- [#179](https://github.com/linked-fw/server/pull/179) [`0a032fb`](https://github.com/linked-fw/server/commit/0a032fbc830fd001ccb27330072090019259c206) Thanks [@flyon](https://github.com/flyon)! - `BackendAPIStore` is renamed `RemoteDataset` and gains a `url`/`token` form for a remote data server; `GatewayStore` is removed; new public `ping` method.

  Migration:

  - **`BackendAPIStore` users:** replace the import path `@_linked/server/shapes/quadstores/BackendAPIStore` with `@_linked/server/shapes/quadstores/RemoteDataset` and the class name `BackendAPIStore` with `RemoteDataset` (in code and in the `store` of `linked.{frontend,backend}.datasets.json`). Without `url` the behaviour is unchanged; there is no alias.
  - **`GatewayStore` users:** point `RemoteDataset` at the server's `/call` base instead: config `{ "url": "<base>", "token": "<bearer token>" }` (was `{ endpoint, credential }`). It posts `{"args": [query.toJSON()]}` to `{url}/call/@_linked/server/<method>` with `Authorization: Bearer <token>`; the `{v, op, query}` envelope, `/query` and `/health` routes and the `fetch` config override are gone.
  - **Config:** `RemoteDatasetConfig` is `{ url?, token?, name?, id? }`. A `url` that is present but empty never falls back to the no-url form.
  - **`init()`:** with `url`, it posts to `{url}/call/@_linked/server/ping` (memoized on success) and throws a typed error. Await it before registering the store.
  - **Errors:** `GatewayStoreError` / `GatewayUnreachableError` are replaced by `RemoteDatasetError` (`url`, `status`, optional `code`) and its subclasses `RemoteDatasetUnreachableError` (no answer, empty url, or nothing at the url speaks the wire) and `RemoteDatasetUnauthorizedError` (401 or 403).
  - **`ping`:** `POST /call/@_linked/server/ping` is a new `public` method that answers `{ "ok": true }`.

## 2.25.0

### Minor Changes

- [#177](https://github.com/linked-fw/server/pull/177) [`781e5d0`](https://github.com/linked-fw/server/commit/781e5d0f41a8fa7a2e0984f9740003968511c759) Thanks [@flyon](https://github.com/flyon)! - GatewayStore: an IDataset that forwards Linked Queries to a gateway. Exported at `@_linked/server/shapes/quadstores/GatewayStore` so an app can select it from `linked.backend.datasets.json`; it posts each query as DSL-JSON with a bearer credential and throws `GatewayUnreachableError` from `init()` when the gateway does not answer.

## 2.24.11

### Patch Changes

- [#175](https://github.com/linked-fw/server/pull/175) [`37318c4`](https://github.com/linked-fw/server/commit/37318c468ea9d18a33aa44dd441899e8fb0fbf8b) Thanks [@flyon](https://github.com/flyon)! - In dev, a source workspace's backend is found from `src/` (`src/backend.tsx`, `src/backend.ts`, or its `exports` target mapped from `lib/esm` back to `src`), the way linked's Vite resolver loads it. An unbuilt workspace, whose `exports` name only `lib/esm`, no longer has its `src/backend.ts` silently skipped. Published packages and production are unchanged.

## 2.24.10

### Patch Changes

- [#173](https://github.com/linked-fw/server/pull/173) [`3181adf`](https://github.com/linked-fw/server/commit/3181adfdd7609f32c6866e3733580b8059c2ce9e) Thanks [@flyon](https://github.com/flyon)! - At boot the server no longer tries to import a workspace linked package that has no JavaScript entry (no `main`, `module` or root `exports`), such as the pure-CSS `@_linked/css`. Before, a pure-CSS package checked out as a workspace member logged `Error loading '…': Failed to resolve entry for package` on every start. The new `hasModuleEntry(packageJson)` in `utils/linkedDependencies` makes that decision.

## 2.24.9

### Patch Changes

- [#171](https://github.com/linked-fw/server/pull/171) [`b0cd324`](https://github.com/linked-fw/server/commit/b0cd324137f83fa3b499c5765d7dd5ddbf7fa84f) Thanks [@flyon](https://github.com/flyon)! - Only construct the provider classes a package's backend entry exports. Every export used to be
  passed to `new`, so a non-class export — `@_linked/auth`'s `SESSION_COOKIE_NAME` string — logged
  `[linked] @_linked/auth SESSION_COOKIE_NAME constructor failed: providerClass is not a constructor`
  at every boot. Constants, plain functions and arrow functions are now skipped silently; classes
  extending `BackendProvider`, and any other `class`, are constructed as before.

## 2.24.8

### Patch Changes

- [#165](https://github.com/linked-fw/server/pull/165) [`ec659e5`](https://github.com/linked-fw/server/commit/ec659e5f01c3f893a0b7cf9472d9d39eb774acf9) Thanks [@flyon](https://github.com/flyon)! - The `build` script is now `linked build`, the same build CI and the release workflow already run, so a local build produces the published `lib/` (compiled output, copied `src` assets and rewritten ESM import specifiers). The `build-esm` and `copy-to-lib` scripts and the `copyfiles` dev dependency are removed, and the `@_linked/cli` dependency floor is raised to `^1.45.5`.

## 2.24.7

### Patch Changes

- [#96](https://github.com/linked-fw/server/pull/96) [`e226be6`](https://github.com/linked-fw/server/commit/e226be6625f8814cc39074a8e35a1702537c117e) Thanks [@abdipramana](https://github.com/abdipramana)! - Honor `SaveFileOptions.preservePath` in `LocalFileStore` so locally published release artifacts retain their exact manifest object keys, including case, `@`, and repeated dashes. Unsafe absolute, Windows-style, empty-segment, and traversal paths are rejected, while ordinary uploads keep their existing filename sanitisation behavior.

## 2.24.6

### Patch Changes

- [#161](https://github.com/linked-fw/server/pull/161) [`e3414ac`](https://github.com/linked-fw/server/commit/e3414ac3b25f4a700f9fe4369f8b226443beab85) Thanks [@flyon](https://github.com/flyon)! - Require sharp `^0.35.5`. The previous `^0.35.4` range still admitted 0.35.4, which bundles a librsvg affected by CVE-2026-96889 (GHSA-wq5f-xc86-pv6w). 0.35.5 ships libvips 8.18.7 / librsvg 2.63.2 and is the first release outside every open sharp advisory, including the libvips one (GHSA-f88m-g3jw-g9cj) and the libheif one (GHSA-rgj7-g3m4-5g8c).

## 2.24.5

### Patch Changes

- [#159](https://github.com/linked-fw/server/pull/159) [`d04cf38`](https://github.com/linked-fw/server/commit/d04cf384c25c26bab35ea5e52f66c162ce5c9a49) Thanks [@flyon](https://github.com/flyon)! - `react` and `react-dom` are now peer dependencies (`^19.0.0`) instead of runtime dependencies. The server renders the application with the application's own React, so it must share one copy with the app; declaring them as dependencies could install a second copy alongside the app's and break server-side rendering (invalid hook calls, mismatched contexts).

  Apps must declare `react` and `react-dom` themselves — apps created from the app template already do, so no change is needed there. npm installs missing peers automatically.

## 2.24.4

### Patch Changes

- [#157](https://github.com/linked-fw/server/pull/157) [`bc45c55`](https://github.com/linked-fw/server/commit/bc45c55513730b0692365f0e53ae8554e91ac4ac) Thanks [@flyon](https://github.com/flyon)! - typescript is no longer installed into consumers by this package: it was listed as a runtime dependency, but only the build uses the compiler, so it moved to devDependencies.

## 2.24.3

### Patch Changes

- [#155](https://github.com/linked-fw/server/pull/155) [`c0fcc6f`](https://github.com/linked-fw/server/commit/c0fcc6f42c8ef611ceca5ee997d3f09b3aa890bd) Thanks [@flyon](https://github.com/flyon)! - Publish only the files consumers need; the tarball no longer includes `.changeset/`, `.gitattributes`, `.github/`, `docs/`, `jest.config.cjs`, `renovate.json` or tsconfig files.

## 2.24.2

### Patch Changes

- [#152](https://github.com/linked-fw/server/pull/152) [`43b7ec2`](https://github.com/linked-fw/server/commit/43b7ec24e2451f35a8c19d0c56b51a8161272e0b) Thanks [@flyon](https://github.com/flyon)! - Installed linked packages with a backend are now loaded once, through Node. Under an app's dev SSR runner the backend loader's `import()` was rewritten by Vite's SSR transform, so each installed package's backend was evaluated a second time and whichever copy registered last owned the shape registry — properties added to a shape by another package could go missing. The loader now uses a native `import()` the transform cannot rewrite.

## 2.24.1

### Patch Changes

- [#151](https://github.com/linked-fw/server/pull/151) [`aed311b`](https://github.com/linked-fw/server/commit/aed311b190fba284550dc9f91d32fbbb6cc2dcb8) Thanks [@flyon](https://github.com/flyon)! - Remove unused dependencies: open, react-error-boundary, webpack, webpack-dev-middleware, webpack-hot-middleware, cross-env

## 2.24.0

### Minor Changes

- [#148](https://github.com/linked-fw/server/pull/148) [`f435d22`](https://github.com/linked-fw/server/commit/f435d2242e32f3e41df82fcecb8972f092ac768f) Thanks [@flyon](https://github.com/flyon)! - Remove the in-memory shape index and the endpoints that served it.

  This release removes public API but is published as a minor version on purpose, because no linked package uses it any more. If you still do, see the migration notes below.

  Removed:

  - `indexShapesIntoMemory()` and the `@_linked/server/utils/Shapes` module. The module's re-exports of `ShapeDetails`, `PropertyDetails`, `getShapeIndex` and `getShapeFromIndex` go with it, and `@_linked/server-utils` 1.12.0 removes those too. The server no longer builds the index when it starts.
  - `LincdServerBackendProvider.getShapes()`.
  - `LincdAPI.get_all_shapes` (`GET /api/all-shapes`), `LincdAPI.get_shape_details` (`GET /api/shape-details`) and the `ShapeSummary` type.
  - The `GET /api/:method` route, which served only those two endpoints. `LincdAPI` keeps its `POST /api/...` query routes.

  **Behaviour change:** `LincdAPI` no longer answers unmatched `GET /api/*` requests. They now go to the app's own routes and, if none matches, to the SPA shell.

  Why: shape metadata is stored as SHACL, and nothing reads the in-memory index any more. The index was also lossy: it stored complex property paths (sequences, alternatives, inverses) as an empty id.

  Migration:

  - Instead of calling `GET /api/all-shapes`, `GET /api/shape-details` or `getShapes()`, read shapes from your store, or from core's registry for compiled shapes (for example `getNodeShape(id)` from `@_linked/core/utils/ShapeClass`).
  - Type shape metadata as `NodeShapeWire` / `PropertyShapeWire` from `@_linked/core/shapes/nodeShapeWire`.

  Requires `@_linked/server-utils` ^1.12.0.

## 2.23.1

### Patch Changes

- [#146](https://github.com/linked-fw/server/pull/146) [`93c8692`](https://github.com/linked-fw/server/commit/93c8692b9fb5eb89e222680dda8f78d7a850f1ee) Thanks [@flyon](https://github.com/flyon)! - Remove unused dependency n3

## 2.23.0

### Minor Changes

- [#138](https://github.com/linked-fw/server/pull/138) [`e1cc552`](https://github.com/linked-fw/server/commit/e1cc5523c5147830c7b363a72b7d225396418835) Thanks [@flyon](https://github.com/flyon)! - The generic query endpoints (`/call/@_linked/server/*Query` and `LincdAPI` `/api/*`) now apply the per-store access rules of `@_linked/server-utils` 1.11 (`withAccess`), declared on the stores in the app's `linked.backend.storage.js`. A store without a rule requires a session.

  **This access model is interim. It needs to be revised and rethought from the ground up.**

  - Removed from `utils/queryPlane`: `setProtectedNodeProbe`, `askProtectedNodes` and `protectedNodeAsk`. The server no longer runs an `ASK` against the store before a mutation.
  - Kept: `@ctx` references are refused (400), the query that was checked is the builder the store runs, an operation must match its query's kind, a mutation may not choose the ids of new nodes, and `server.rawQueries` decides raw SPARQL.
  - Queries providers run themselves are not checked.
  - Requires `@_linked/server-utils` ^1.11.0.

## 2.22.0

### Minor Changes

- [#136](https://github.com/linked-fw/server/pull/136) [`0944148`](https://github.com/linked-fw/server/commit/09441482df4c56093a45364b1c899b5f5968c09f) Thanks [@flyon](https://github.com/flyon)! - New server option `server.rawQueries: 'off' | 'session'` (or the `LINKED_RAW_QUERIES` environment variable; the config wins) decides who may run raw SPARQL through `/api/select-raw`. `'session'`, the default, runs it for any signed-in session; `'off'` refuses it. An invalid value turns raw queries off, with a warning. The JSON body parser no longer keeps the unparsed body on `request.rawBody`. Requires `@_linked/server-utils` ^1.10.0.

  ### Behaviour changes
  - `/api/select-raw` now needs a signed-in session (401 without one, in every `rpcExposure` mode), or is refused (403) when `rawQueries` is `'off'`. Before, it was refused unless the app registered a raw query authorizer (`registerRawQueryAuthorizer`, now removed from server-utils), which could also admit a caller without a session. Apps that do not want raw SPARQL reachable should set `rawQueries: 'off'`.

## 2.21.0

### Minor Changes

- [#134](https://github.com/linked-fw/server/pull/134) [`6944752`](https://github.com/linked-fw/server/commit/6944752608eafa3ee1112da42ecafb6281684912) Thanks [@flyon](https://github.com/flyon)! - `LocalFileStore` path containment resolves symlinks: the base folder and the target (or its nearest existing ancestor, following a dangling link) go through `fs.realpath` before the comparison, so a key that reaches outside the store through a symlink is refused on every method.

  `getShapes` on the default provider is not declared callable (it answers 501 in `enforce` mode); clients read the shape index through `/api/all-shapes`. `dispose` is a reserved name: the server calls it when it reloads providers, and no RPC reaches it in either `rpcExposure` mode.

- [#134](https://github.com/linked-fw/server/pull/134) [`6944752`](https://github.com/linked-fw/server/commit/6944752608eafa3ee1112da42ecafb6281684912) Thanks [@flyon](https://github.com/flyon)! - RPC exposure rules, per-call request context and generic query plane authorization. Requires `@_linked/server-utils` `^1.9.0`.

  - `/call/...` dispatches provider methods by declaration. Reserved names always answer 501, also for backend-to-backend calls: `Object.prototype` members, every `BackendProvider`/`ShapeProvider` method (including subclass overrides of lifecycle hooks such as `initRequest`), `dispose`, `constructor`, `__proto__`, accessors and fields.
  - Methods declared with `@callable('public' | 'user')` (from `@_linked/server-utils/utils/callable`) are dispatched; `'user'` answers 401 without a session. An override that does not redeclare a method keeps the strictest level declared for it up the class chain. Methods no class declares run and are logged once per method in `warn` mode, and answer 501 in `enforce` mode. Set the mode with the `server.rpcExposure` option or `LINKED_RPC_EXPOSURE`; the default is `warn`.
  - Methods declared with `@internal()` or `declareInternal(cls, methods)` by the provider's class or a super class answer 501 over HTTP in both modes, even when also declared callable. Backend-to-backend calls still reach them.
  - A provider class with its own `static rpc = false` is not reachable over the generic `/call/<pkg>/<method>` route.
  - Every request runs in one http call context from the first middleware on (routers, provider middleware and error handlers included); backend-to-backend calls outside a request run as system, and lazy provider loading always does. A `{__sc}` Shape-class argument is logged in `warn` and refused (400) in `enforce`.
  - The query endpoints (`selectQuery`/`askQuery`/`createQuery`/`updateQuery`/`deleteQuery` and `/api/select|create|update|delete|select-raw`) apply the `QueryAccess` rules and hand the store the query builder they checked. Before a mutation, one SPARQL `ASK` on the dataset it routes to looks up whether it would write or delete a node typed with a protected class; `setProtectedNodeProbe(fn)` (`utils/queryPlane`) replaces that lookup.
  - `/uploads` and resized images are served with `X-Content-Type-Options: nosniff` and `Content-Security-Policy: sandbox`.
  - `LocalFileStore` refuses keys that resolve outside its base folder.
  - `registerCallRoutes(app, linkedServer)` registers the `/call` and `/api` routes; `mountUploads(app, folder)` and `enterRequestContext` are exported for the same purpose.
  - Client-supplied names in log lines are escaped.

  Behaviour changes:

  - Generic-plane mutations require a signed-in user in every mode (401), and a create may not choose the ids of its new nodes (403).
  - With protected shapes registered, a mutation on a dataset that cannot run SPARQL (`rawQuery`) is refused (403), unless the app sets its own probe.
  - `/api/select-raw` is refused (403) in every mode unless the app registers `registerRawQueryAuthorizer`. Its JSON body is also kept as received on `request.rawBody`, which the raw authorizers get as `rawBody` to verify a signature over the exact bytes; with every raw authorizer accepting, the query runs without a session.
  - A query body that is not a query answers 400, as does an operation that does not match the query kind (a delete sent to `selectQuery`).
  - A query that contains a query-context reference (`{"@ctx": name}`, e.g. built with `.for(getQueryContext('user'))`) answers 400 on the query endpoints. A server-side context map is process-wide and does not identify the caller; send the node id instead.
  - `/uploads` files are sandboxed: an HTML file opened from there runs without scripts.

## 2.20.0

### Minor Changes

- [#132](https://github.com/linked-fw/server/pull/132) [`6db7feb`](https://github.com/linked-fw/server/commit/6db7feb0d3520f2e91732b094bc8d004056a78a9) Thanks [@flyon](https://github.com/flyon)! - The server ontology's prefix label is now `server`, matching its namespace slug (`https://linked.cm/ont/server/`), so compaction emits `server:LincdAPI` where it used to emit `lincd-server:LincdAPI`. The ontology moves to `ontologies/server` (export `server`) and `ontologies/server.register`, and its data file to `data/server.json`, whose `@context` key and prefixed names now use `server:`. The IRIs themselves are unchanged.

  Deprecated, still working: the `lincd-server` prefix stays registered as an alias, so `lincd-server:X` names still expand to the same IRIs; `ontologies/lincd-server` re-exports `ontologies/server`, `ontologies/lincd-server.register` registers the ontology, and `lincdServer` is the same object as `server`. Only the published `data/lincd-server.json` path is gone, renamed to `data/server.json`.

  No IRI changes, so stored data is unaffected; any data written under the older `http://lincd.org/ont/lincd-server/` IRIs is still not migrated (clear dev datasets).

## 2.19.0

### Minor Changes

- [#130](https://github.com/linked-fw/server/pull/130) [`e554786`](https://github.com/linked-fw/server/commit/e554786ed4b43738d820290c8ece89d0788c8fd8) Thanks [@flyon](https://github.com/flyon)! - A provider can refuse to let the server start. An error with an own `fatal: true` property thrown at boot — from a provider constructor, a backend module's top level, or a boot hook — is no longer isolated: it is logged as `[linked] <pkg> <hook>: fatal error, refusing to start: …`, `start()` / `initOnly()` reject with it, and the process exits with code 1. After boot (per-request hooks, lazy loads, HMR) it is logged as fatal and contained. Non-fatal errors are isolated as before. Adds `FatalStartupError` and `isFatalError` (`@_linked/server/utils/fatalError`, also exported from the package root).

## 2.18.0

### Minor Changes

- [#128](https://github.com/linked-fw/server/pull/128) [`2b8e8ac`](https://github.com/linked-fw/server/commit/2b8e8acde912d91d8b706f09ca0a6e2663155c0c) Thanks [@flyon](https://github.com/flyon)! - The server ontology moves from `http://lincd.org/ont/lincd-server/` to `https://linked.cm/ont/server/`, the first-party scheme every public package uses (`https://linked.cm/ont/{publicSlug}/`, next to its shapes at `https://linked.cm/shape/server/`).

  No data migration is needed. No stored data is typed with these terms (`LincdServer`, `LincdAPI`, `LincdWebApp`, `hasAPI`, …). The only store triples that carried them are the synced shape descriptions of `LinkedServer`, `LincdAPI` and `LincdWebApp` (`sh:targetClass`, `sh:path`); boot sync deletes and recreates each registered shape's description, so they move to the new IRIs the next time the server starts. With `syncShapesOnBoot: false` they keep the old IRIs until the next sync. The prefix key (`lincd-server`) and the `ontologies/lincd-server` module are unchanged; code that hard-codes `http://lincd.org/ont/lincd-server/` must be updated.

## 2.17.0

### Minor Changes

- [#126](https://github.com/linked-fw/server/pull/126) [`93ebd50`](https://github.com/linked-fw/server/commit/93ebd5002d76ad9208cac63c09ad92e5f4f74c0a) Thanks [@flyon](https://github.com/flyon)! - Load each linked package's backend from the directory it is installed in, not by its bare name.

  The backend entry used to be loaded with `import('<pkg>/backend')`, which Node resolves from @_linked/server's own location. A linked package installed only nested inside another package's `node_modules` (npm does this when the root cannot share one version, e.g. `@_linked/owl/node_modules/@_linked/rdfs`) could therefore never be loaded: boot logged a red "Cannot find package" error for packages without a backend, and a nested package WITH a backend never had its providers constructed, its request hooks never ran, and `/call` to it answered 501.

  Now the server keeps the path discovery found for every linked package, resolves the `./backend` entry from that package's own `exports` (new `resolveBackendEntry`: exact key, `./*` patterns, `import`/`node`/`default` conditions; legacy layout without `exports`) and imports it by file URL. Whether a package has a backend is decided before anything is imported: no entry is quiet, and a backend file that fails to load is a loud error naming the package and the file, without stopping other packages. The error-text matching that used to tell the two apart is gone.

  When a linked package is installed more than once, only the copy the app itself resolves is loaded, and the server warns once with every copy's version and path and a hint to run `npm dedupe`.

## 2.16.2

### Patch Changes

- [#120](https://github.com/linked-fw/server/pull/120) [`e86d163`](https://github.com/linked-fw/server/commit/e86d163f10a4860b74deb1691024d49b8139dd43) Thanks [@renovate](https://github.com/apps/renovate)! - Drop the `chalk` dependency. Log colouring now uses Node's built-in `util.styleText`, which honours TTY detection, `NO_COLOR` and `FORCE_COLOR` the same way. This avoids chalk 5+, which is ESM-only.

## 2.16.1

### Patch Changes

- [#119](https://github.com/linked-fw/server/pull/119) [`04d3708`](https://github.com/linked-fw/server/commit/04d3708c41a2b15a032b1b2cfa0bf9687a2d26bf) Thanks [@renovate](https://github.com/apps/renovate)! - Drop the unused direct `body-parser` dependency. The server has always parsed request bodies with Express 4's built-in `express.json({ limit: '50mb' })` (body-parser 1.x bundled inside Express), so nothing changes at runtime. The parser now lives in `createJsonBodyParser()` and its behaviour — `/call` arguments, the 50mb limit, 413/400 errors, multipart and urlencoded bodies left unparsed — is covered by tests.

## 2.16.0

### Minor Changes

- [#122](https://github.com/linked-fw/server/pull/122) [`b6c2c9a`](https://github.com/linked-fw/server/commit/b6c2c9ac689c614966f97f39cf18c0bab7683e16) Thanks [@flyon](https://github.com/flyon)! - Load the backend providers of installed linked packages at boot, not only those of local workspace packages.

  Every package in the app's dependency tree whose package.json declares `"linkedPackage": true` — registry install, localized checkout or workspace member — now has its `/backend` providers indexed at startup, each after the linked packages it depends on. Before, a registry-installed package's provider was indexed only on the first `/call/<pkg>/...`, so its `initRequest` / `supplyDataForRequest` hooks were silent until then and its `setupBeforeControllers` / `setupAfterControllers` never ran at all. With `@_linked/auth` installed from the registry, that meant a signed-in SSR page after a restart shipped an empty request-json and failed to hydrate.

  The `"linkedPackage": true` flag is the only test, whatever the package's scope: an `@_linked/*` package without it (such as the `@_linked/localize` CLI tool) is not loaded, and a package in any other scope with it is. Legacy `"lincd": true` packages are still not loaded at boot.

  Lazy indexing on `/call` stays as a fallback and shares one in-flight indexing per package with boot, so a provider is never constructed twice.

  A provider whose hook throws no longer takes the server down with it. Boot lifecycle hooks (`setupBeforeControllers`, `setupBeforeCatchAllControllers`, `setupAfterControllers`) and per-request hooks (`initRequest`, `supplyDataForRequest`) now run per provider: an error is logged as `[linked] <package> <hook> failed: …` and the remaining providers still run. Before, a throwing boot hook aborted startup, and a synchronous throw in `supplyDataForRequest` failed every page request without naming the provider. This applies to local workspace providers as well as installed ones.

  In dev, a package's backend is now loaded by the loader that owns the package: `vite.ssrLoadModule` for what the SSR runner bundles (`ssr.noExternal` — workspaces and `SSR_ENTRY_PACKAGES`), Node's `import()` for what it leaves external. Loading an external package's `/backend` through `ssrLoadModule` evaluated that package a second time, apart from the copy the app's own imports use.

  Apps should be on `@_linked/sentry` 1.1.3 or later: before that, its `setupBeforeControllers` called `require` in ESM and threw `ReferenceError: require is not defined` whenever `SENTRY_DSN` and `SITE_ROOT` are set outside development. Now that that hook runs at boot, an older version logs the error instead of aborting startup, but Sentry stays inactive.

## 2.15.0

### Minor Changes

- [#117](https://github.com/linked-fw/server/pull/117) [`05d29f1`](https://github.com/linked-fw/server/commit/05d29f11fa634436de4c5c8f9940790a90e3a222) Thanks [@flyon](https://github.com/flyon)! - Boot-time shape sync no longer deletes store shapes the app did not register.

  `LinkedServer` materializes the app's registered shapes into its app-data on every boot. It called
  core `syncShapes(appData)` with no options, so on the cores where `orphanScope` defaults to `'all'`
  it also deleted every NodeShape in the dataset that the process had not registered. An app whose
  backend imports no shapes — a host app's app template — therefore deleted every NodeShape in its
  app-data on boot, including shapes the host app put there with `bindShape` / `enableCapability`; one
  that deep-imported a single shape file deleted the rest of that package.

  Boot sync now passes `{orphanScope: 'none'}` explicitly, so it is additive whatever core version the
  app resolves. An operator who wants the old pruning can set `LINKED_SYNC_SHAPES_PRUNE_ORPHANS=true`
  (that exact value; anything else leaves pruning off). Each boot logs one line naming the mode that
  ran. The helpers are exported from `@_linked/server/utils/syncShapes`.

## 2.14.3

### Patch Changes

- [#113](https://github.com/linked-fw/server/pull/113) [`add9285`](https://github.com/linked-fw/server/commit/add928543ce3b0d68319384490b46527b8878e14) Thanks [@flyon](https://github.com/flyon)! - Add `shapes/index`, a side-effect-only module that registers every shape this package defines, and have the package entry import it instead of listing shapes one by one. Hosts and consumers can now load `@_linked/server/shapes/index` to get the package's full shape set registered without pulling in anything else, and a shape added later is picked up by the entry automatically.

## 2.14.2

### Patch Changes

- [#104](https://github.com/linked-fw/server/pull/104) [`cf1b14d`](https://github.com/linked-fw/server/commit/cf1b14dfa9c834c2503f7ad4689e66e5f5f24a58) Thanks [@flyon](https://github.com/flyon)! - Dev SSR inlines only the CSS the rendered page needs. The dev server preloads every page into
  Vite's module graph, so `<style id="ssr-css">` carried every page's stylesheets on every page
  (2.3 MB in the host app). It now holds what the app module and the matched routes' pages import
  statically — what a production build puts in the entry CSS plus the route's CSS (0.78–1.1 MB in
  the host app, most of it Tailwind's output). Falls back to the whole graph when the page cannot be
  determined, such as a route rendered through a `render` function.

## 2.14.1

### Patch Changes

- [#103](https://github.com/linked-fw/server/pull/103) [`96504ef`](https://github.com/linked-fw/server/commit/96504ef9485b1a193c757fdbcc5a923c1a799fb9) Thanks [@flyon](https://github.com/flyon)! - Dev SSR styling fixes. A development server no longer reads a build manifest left on disk by an
  earlier `vite build`, so it stops linking that stale built CSS next to Vite's live styles. The SSR
  CSS collector skips `?direct` ids and files under Vite's `publicDir` (which failed with "Parse
  failure" when loaded as a module) and loads each stylesheet once. The collected CSS is no longer
  serialised into `assetManifest` as well as the inline `<style>`; that copy was about half of a dev page.

- [#103](https://github.com/linked-fw/server/pull/103) [`277e01a`](https://github.com/linked-fw/server/commit/277e01a979d14535e8edcdfc0a84d3ce50c72c82) Thanks [@flyon](https://github.com/flyon)! - Name the `LincdAPI`, `LinkedServer` and `LincdWebApp` shapes explicitly. Their IRIs were derived
  from the class name, which an esbuild pass over the compiled JS (Vite's dev-SSR `define` step)
  renames to `LincdAPI2` / `LinkedServer2`, so dev and production minted different IRIs.

- [#103](https://github.com/linked-fw/server/pull/103) [`1332aae`](https://github.com/linked-fw/server/commit/1332aaec4eba795bd0d132252ca4f156d6517bd2) Thanks [@flyon](https://github.com/flyon)! - Embed the TypeScript sources in the published sourcemaps (`inlineSources`). The maps pointed at
  `src/*.ts`, which the tarball does not contain, so Vite dev warned that each sourcemap "points to
  missing source files".

- [#103](https://github.com/linked-fw/server/pull/103) [`ecb97e6`](https://github.com/linked-fw/server/commit/ecb97e6aba759e6ee39841069fe2d272ba293257) Thanks [@flyon](https://github.com/flyon)! - The render path now reuses the dev/build decision `start()` makes instead of re-deriving it from a
  manifest field that was never set. A server started outside development with a Vite build on disk
  now boots the built entry and preloads route chunks, instead of emitting the Vite dev preamble
  next to the built CSS.

## 2.14.0

### Minor Changes

- [#100](https://github.com/linked-fw/server/pull/100) [`91e60bd`](https://github.com/linked-fw/server/commit/91e60bde196aaa849661650a937fc89ef47c728b) Thanks [@flyon](https://github.com/flyon)! - Require `@_linked/core@^2.22.8` (was `^2.20.0`), and pin it in the lockfile.

  The declared range was wide enough that the resolved core depended on whatever the
  consumer — or this repo's own CI, via `package-lock.json` — happened to install. Core
  decides how a shape's IRI is minted, so a stale core made this package emit legacy
  `data.lincd.org` IRIs instead of the `linked.cm` naming scheme. Which IRIs a published
  package produces should not be a function of the installer's dependency tree.

  Minor rather than patch: this raises the minimum core a consumer must resolve, so it
  changes what gets installed rather than only what this package does internally.

## 2.13.7

### Patch Changes

- [#98](https://github.com/linked-fw/server/pull/98) [`fe41a81`](https://github.com/linked-fw/server/commit/fe41a81cb84252890258566fcd668e8ef7e534b1) Thanks [@flyon](https://github.com/flyon)! - The ontology no longer registers by importing itself.

  It carried `import * as _this from './<prefix>.js'` and passed that namespace to
  `linkedOntology()`. Under `tsc` the self-reference survives; under a bundler it does
  not — Rollup treats it as a circular import and elides it, so the binding is
  `undefined` and a consuming app dies at boot with `_this is not defined`.

  Registration now lives in a `<prefix>.register.ts` sibling, imported from the package
  entry. Nothing changes for consumers: importing this package still registers the
  ontology.

## 2.13.6

### Patch Changes

- [#83](https://github.com/linked-fw/server/pull/83) [`5b58619`](https://github.com/linked-fw/server/commit/5b586190b45d52ac8ab70f90e414a7d52fc4d3a9) Thanks [@flyon](https://github.com/flyon)! - Document this package's server-only surface — see
  `docs/architecture/01-server-only-surface.md`.

## 2.13.5

### Patch Changes

- [#92](https://github.com/linked-fw/server/pull/92) [`c17a450`](https://github.com/linked-fw/server/commit/c17a4501f55b824ad3f22ab24fc989f8145f11e7) Thanks [@flyon](https://github.com/flyon)! - Cover `GET /resized/*` with an SVG source.

  The route had no test at all. These assert on the BYTES and the KEY rather than
  the status code, because the half that matters is silent: writing PNG bytes under
  a `.svg` key still returns 200, and only misbehaves on the next request, when the
  cache-hit path types the response `image/svg+xml` from that extension.

  Both branches are covered — the `src`-parameter branch and the uploads branch —
  because the bug was in both, for two different reasons. A third case pins a JPEG
  source as staying a JPEG, so the rasterization cannot quietly become
  unconditional.

  Verified against the reverted fix: both SVG cases fail, the JPEG case passes.

## 2.13.4

### Patch Changes

- [#93](https://github.com/linked-fw/server/pull/93) [`df86a49`](https://github.com/linked-fw/server/commit/df86a490d3335ab3d36645a8c6ae8f3f713d71c2) Thanks [@flyon](https://github.com/flyon)! - `linked.serverOnly` now names what is actually server-only.

  It declared wildcards:

  ```jsonc
  "serverOnly": [".", "./shapes/*", "./server/*", "./utils/*"]
  ```

  Of the thirteen modules under `shapes/` and `utils/`, **two** reach a node
  builtin. The rest are client-safe and were being reported as server-only to
  every consumer — including `BackendAPIStore`, the client-side store that is
  meant to be imported by a frontend. `./server/*` matched nothing at all.

  Consumers that enforce a client/server boundary from these declarations were
  therefore flagging correct code, and the usual repair — an allowlist entry, or
  relocating the module — made things worse rather than better.

  The declaration now lists the six subpaths that genuinely are server-only. No
  code moved and no module changed.

## 2.13.3

### Patch Changes

- [#85](https://github.com/linked-fw/server/pull/85) [`f4c3429`](https://github.com/linked-fw/server/commit/f4c34292997f5fb1de68972cac126e5189585f16) Thanks [@flyon](https://github.com/flyon)! - `/resized/*` now serves SVG sources as PNG instead of failing.

  Sharp can **read** SVG but has no SVG encoder, so every resize of an SVG threw:
  the store-backed branch called `.toFormat('svg', …)`, and the uploads branch called
  `.toBuffer()` with no explicit format, which defaults to the input's. Both now
  rasterize to PNG.

  The cache key follows the output rather than the source, in both branches. Writing
  PNG bytes under a `.svg` key would also have served them as `image/svg+xml`, since
  the cache-hit path types the response from that extension.

  Also treats a zero-length buffer as a missing image rather than handing an empty
  buffer to sharp.

  Found by @abdipramana in #32, against an earlier version of this route. That PR
  also carried an `askQuery` change which has since landed on main by another route,
  and a fetch-based image read that no longer exists — the route now reads bytes
  straight from the store. Only the SVG behaviour still applied, and it is
  reimplemented here against the current structure rather than merged.

## 2.13.2

### Patch Changes

- [#89](https://github.com/linked-fw/server/pull/89) [`1f53442`](https://github.com/linked-fw/server/commit/1f53442e67cfb0abb263b0c430406b3846dc1bbc) Thanks [@flyon](https://github.com/flyon)! - `RouteConfig` compiles under React 19.

  React 19 removed the global `JSX` namespace, so `RouteConfig`'s `component` and
  `render` fields referenced a type that no longer exists and the package failed
  to build for any consumer on React 19. They now use `React.JSX.Element`, which
  is the same type under its current name.

## 2.13.1

### Patch Changes

- [#87](https://github.com/linked-fw/server/pull/87) [`063464c`](https://github.com/linked-fw/server/commit/063464ccfe9df2ae3498479483b33f12e926c91f) Thanks [@flyon](https://github.com/flyon)! - Ontology terms are no longer individual module exports.

  `lincd-server.ts` exported all 11 of its terms as module-scope bindings, and
  several of those names are also shape class names in this package —
  `LincdWebApp`, `LincdAPI`, `BackendAPIStore` and others. Two bindings of the
  same name in one bundle scope make the bundler rename one of them:

  ```js
  Ju = ns("BackendAPIStore"); // the term keeps the binding
  n(nt, "BackendAPIStore2"); // the class is renamed
  ```

  When the loser is a shape class, `constructor.name` is its IRI and the name
  `Server.call` routes on, so a production client asks the backend for a shape it
  has never heard of and the call answers 501.

  Terms are now reached only through the `lincdServer` namespace object:

  ```ts
  import { lincdServer } from "@_linked/server/ontologies/lincd-server";
  lincdServer.LincdWebApp; // instead of a bare `LincdWebApp` import
  ```

  Nothing imported a term individually, so no call site changes.

## 2.13.0

### Minor Changes

- [#84](https://github.com/linked-fw/server/pull/84) [`7c743e3`](https://github.com/linked-fw/server/commit/7c743e30665889b99e866cc5aff87e45c8c16b1a) Thanks [@flyon](https://github.com/flyon)! - `BackendAPIStore` is no longer a Shape; it addresses the backend by package name.

  It used to call `Server.call(this, …)`, whose transport derives the target from
  `shape instanceof Shape && shape.id` (which instance) and `shapeClass.shape.id` (which class).
  That was the only reason this class was a Shape — and the reason the server had to rebuild it
  with `new (providerShapeClass)({id})` on every request, instantiating a Shape purely to discard
  it.

  None of that carried meaning. The provider took the store as its first argument and never read
  it, and query routing is decided by the QUERY's shape via `LinkedStorage`, not by the store. So
  the instance identity was pure addressing.

  It now uses `Server.call`'s existing package-name overload, which sends `{args}` to
  `/call/<packageName>/<method>` with no shape fields, and is answered by this package's generic
  backend provider without any shape resolution. The five query methods moved from
  `BackendAPIStoreProvider` onto `LincdServerBackendProvider`, losing the unused first argument;
  `BackendAPIStoreProvider` is removed.

  **Breaking** for anyone importing `BackendAPIStoreProvider`, or relying on `BackendAPIStore`
  being a Shape (`instanceof Shape`, `.shape`, `targetClass`). The constructor signature is
  unchanged and `IDataset` is implemented in full, so ordinary use through
  `linked.{frontend,backend}.datasets.json` is unaffected.

  This removes the last of the four classes blocking core's deferred Shape-instantiation guard.

## 2.12.4

### Patch Changes

- [#81](https://github.com/linked-fw/server/pull/81) [`ff6d03a`](https://github.com/linked-fw/server/commit/ff6d03ae1fb0a1e74447f1802dd273cf7b229630) Thanks [@flyon](https://github.com/flyon)! - Declare this package's server-only surface.

  ```jsonc
  "linked": { "serverOnly": [".", "./shapes/*", "./server/*", "./utils/*"] }
  ```

  A consuming application's client/server boundary check can now derive that this
  package must not appear in a frontend bundle, instead of hardcoding its name.
  That matters because this package is meant to be replaceable — a check that
  knows it by name only holds for one arrangement of the framework, and a
  replacement would inherit none of the protection.

  Purely declarative: no code, no exports and no resolution behaviour changes.

## 2.12.3

### Patch Changes

- [#77](https://github.com/linked-fw/server/pull/77) [`9901606`](https://github.com/linked-fw/server/commit/990160657aebedc2a4be31357310acdccc9ba7e1) Thanks [@flyon](https://github.com/flyon)! - Document the two fixes that let a Vite-built release be served — see
  `docs/reports/001-vite-release-serving.md`.

## 2.12.2

### Patch Changes

- [#78](https://github.com/linked-fw/server/pull/78) [`1d8e5ac`](https://github.com/linked-fw/server/commit/1d8e5ac2623810a2b4e81c8e355a0b712e9976f3) Thanks [@flyon](https://github.com/flyon)! - Load the application's own backend in the compiled runtime.

  `indexBackendProviders` imports `<app>/backend` by package name. A
  self-reference resolves only from inside the package that declares it, and this
  code runs from `node_modules/@_linked/server` — so Node reported
  `Cannot find package '<app>'` and **every one of the application's Providers
  silently failed to register**, leaving each `Server.call` on one of its shapes
  to 501.

  Development was unaffected: the Vite branch already special-cased the app's own
  backend. The compiled runtime now does the same, resolving `lib/backend.js` by
  path and falling back to `src/backend.ts`.

## 2.12.1

### Patch Changes

- [#75](https://github.com/linked-fw/server/pull/75) [`b285519`](https://github.com/linked-fw/server/commit/b285519430e2e7d1e0daef655c91066af6bd72fd) Thanks [@flyon](https://github.com/flyon)! - Compile the whole `src` folder, and let a bare import resolve under Node10.

  The build only emitted what an entry transitively reached, so any module
  nothing imported was never built — and never type-checked, so it rotted
  quietly. `include` now covers `src/**/*` with tests excluded explicitly.

  `typesVersions` maps every specifier through `lib/esm/*`, so a `types` value
  that already carried that prefix had it applied twice and no consumer on
  classic Node10 resolution could `import` the package by its bare name.

## 2.12.0

### Minor Changes

- [#73](https://github.com/linked-fw/server/pull/73) [`48fb780`](https://github.com/linked-fw/server/commit/48fb78023400bf54b63532639a4c4bf2c3fd5e44) Thanks [@flyon](https://github.com/flyon)! - `/resized/*` reads its source through the file store instead of fetching it, and the route is documented.

  Once `src` had to name an image the store already holds, fetching its public URL
  was a round-trip to ask a web server for a file this process can open — over the
  loopback interface, for a `LocalFileStore`. The bytes now come from
  `LinkedFileStorage.getFile`.

  **The route makes no outbound HTTP request at all.** That retires the machinery
  that existed to make one safe: `fetchStoredImage`, the 10s timeout, the 25MB
  streaming cap and `redirect: 'error'` are all gone. The origin and existence
  checks stay, because they decide _which_ stored file a caller may address.

  `?src=<full URL>` still works exactly as before — the URL is resolved to a key
  and read from the store — so this is a minor, not the major the backlog item
  assumed it would need.

  Also: `resizedImagesPurpose` is registered at the point of use rather than as an
  import side effect, so clearing the registry mid-process (as
  `LinkedFileStorage.resetForTests()` does) can no longer leave `getStore`
  throwing inside a request handler.

  The readme gains a **Resizing images** section: both request forms, what is
  refused and why, and how to point the derivative cache at a different store —
  with the trade-off spelled out, since a local disk cache is per-instance and
  dies with the container while an object-store cache is shared and survives
  deploys.

## 2.11.0

### Minor Changes

- [#71](https://github.com/linked-fw/server/pull/71) [`4d3eb38`](https://github.com/linked-fw/server/commit/4d3eb3832247fc66c6f60cfea35a715e7b7dab2a) Thanks [@flyon](https://github.com/flyon)! - `/resized/*` reads and writes through `LinkedFileStorage` on both branches, and the derivative cache has its own purpose.

  The local branch hardcoded `<cwd>/data/uploads` for both the original and the
  cached derivative. That only ever worked for a `LocalFileStore`: an app with its
  uploads in S3 had nothing on local disk, so **every request to this branch
  404'd**. It now reads the original from the `uploads` purpose and writes the
  derivative through the store, so it works wherever the app keeps its files.

  Three bugs go with it:

  - The cache directory was never created. The `mkdirSync` that should have done
    it was commented out, and the `toFile` failure was swallowed with a
    `console.warn`, so on a deployment where `data/uploads/resized` did not exist
    every resize silently failed to cache and then 404'd with nothing to say why.
    No hand-rolled directory creation is needed now — `LocalFileStore.saveFile`
    makes its own parents.
  - On a resize error the handler sent a 500 and then fell through to
    `res.sendFile`, a second send on the same response.
  - A cache write failure is now logged rather than fatal: the resize succeeded,
    so the caller still gets its image and only the caching is lost.

  **New purpose: `resizedImagesPurpose`.** A resize cache is not the same thing as
  user uploads — uploads are originals and must be kept, derivatives are
  reproducible and can be dropped or served from somewhere cheaper. Naming it
  separately lets an app decide:

  ```ts
  import { resizedImagesPurpose } from "@_linked/server/utils/resizedImagesPurpose";

  // originals in S3, derivatives cached on the local disk
  LinkedFileStorage.setStore(resizedImagesPurpose, new LocalFileStore("cache"));
  ```

  Left alone it falls back to the default store, which is what the route did
  before, so no app has to care unless it wants to.

  The response contract is unchanged: this branch still answers `200` with the
  image bytes rather than redirecting.

## 2.10.1

### Patch Changes

- [#69](https://github.com/linked-fw/server/pull/69) [`8b37a9a`](https://github.com/linked-fw/server/commit/8b37a9a9691f67e4131a16d45c3a104d0b09b389) Thanks [@flyon](https://github.com/flyon)! - Fix `/resized/*` for `LocalFileStore`: resolve the source URL back to the right key, and write the resized file beside it.

  The source guard added in the previous release derived one storage key from the
  source URL. That is correct for `S3FileStore`, which serves a key directly under
  its `accessURL` — but `LocalFileStore` serves `accessURL + '/uploads/' + key`,
  so a file stored as `photo.jpg` is served at `/uploads/photo.jpg` and the
  derivation produced `uploads/photo.jpg`. `fileExists` then returned false and
  **every remote-branch resize 404'd on a LocalFileStore deployment**. The tests
  covered only a store shaped like S3, which is why this shipped.

  `IFileStore` has no URL-to-key inverse, so `resolveResizeSource` now returns both
  candidate shapes and the route takes the first the store actually holds. It stays
  fail-closed: a path matching neither is still refused without any request, and it
  costs one extra `fileExists` in the local case.

  The same mismatch was on the write side, and predates the guard: the destination
  key was derived from the URL path, so a `LocalFileStore` wrote resized files to
  `data/uploads/uploads/resized/` — a nested duplicate of the uploads folder. It is
  now derived from the matched key, giving `resized/photo_w60.jpg` locally and the
  unchanged `uploads/resized/photo_w60.jpg` for S3.

  Covered by tests against a real `LocalFileStore` rather than an in-memory stand-in,
  which is the gap that let the first version through.

## 2.10.0

### Minor Changes

- [#67](https://github.com/linked-fw/server/pull/67) [`d541028`](https://github.com/linked-fw/server/commit/d541028464414e37b364501ea90b6f04e7f39c96) Thanks [@flyon](https://github.com/flyon)! - `/resized/*` only resizes images the app already stores, and both branches agree on the cache key.

  **The SSRF.** `?src=` was handed straight to `fetch`, with the check that should
  have guarded it sitting commented out above a `TODO`. Any unauthenticated caller
  could aim the server at cloud metadata, `localhost`, or a private range — and
  the route is registered _before_ the `apiOnly` guard, so this was live in
  API-only deployments too. Worse than a read: the fetched bytes were written into
  the **public** file store and the caller redirected to the public URL, so a
  reachable internal resource was persisted, not merely leaked. Differing status
  codes (404 connection failed, 400 connected-but-not-an-image) made it a usable
  port scanner even when nothing decoded.

  `src` must now resolve to a key inside the configured store. `resolveResizeSource`
  compares **parsed origins** — a `startsWith` check is defeated by
  `https://cdn.example.com.evil.com` — rejects embedded credentials and scheme
  downgrades, derives the key, and the route confirms `fileExists` before anything
  is requested. The URL that is finally fetched is **rebuilt from the validated
  key**, never the caller's string, so encoding and fragment tricks cannot
  reintroduce what the check removed.

  Three limits come with it, because an allowed source should still not be able to
  exhaust the process: a 10s timeout, a 25MB cap enforced while streaming rather
  than after buffering, and `redirect: 'error'`. The redirect rule is not
  optional — `fetch` follows redirects by default, so a 302 would undo the origin
  check one hop later.

  Refused sources return 400 `Unsupported image source`; a well-formed store URL
  for a file that is not there returns 404, as before.

  **The cache key.** The underscore in a resized name was emitted by the _width_
  segment, so a height-only request produced `logo_h30.png` on the local branch
  but `logoh30.png` on the remote one — two halves of one route disagreeing on the
  key for the same request. The separator is now emitted once, before either
  dimension, so both read `logo_h30.png`. Height-only entries cached under the old
  name are orphaned: they still resolve if a URL was handed out, but the next
  request generates the new key. Width-only and width+height keys are unchanged,
  which is the overwhelming majority.

  Tests 126 → 137.

## 2.9.0

### Minor Changes

- [#65](https://github.com/linked-fw/server/pull/65) [`85d61d1`](https://github.com/linked-fw/server/commit/85d61d107af292d2b6e02d73bb41251248239d2c) Thanks [@flyon](https://github.com/flyon)! - Upgrade `sharp` to ^0.35.4 and drop the unused `adm-zip` dependency.

  `sharp` was pinned to `^0.34.4`, which resolves to a build carrying the libvips
  advisories CVE-2026-33327, -33328, -35590 and -35591. This is not a
  tooling-only exposure: `LinkedServer` imports `sharp` at module top level and
  registers `GET /resized/*` **before** the `apiOnly` guard, so the handler is
  live in an API-only deployment too. It fetches a URL and pipes the bytes
  straight into `sharp()`, which makes those the only advisories in this package
  reachable from a request.

  `^0.35.4` is a semver-major for sharp, but the surface used here —
  `sharp(buffer|path)`, `.metadata()`, `.resize(w, h)`, `.toFormat(fmt, opts)`,
  `.toBuffer()` and `.toFile()` — is unchanged between the two. Verified by
  exercising exactly those calls against jpeg, png and webp, through both the
  buffer branch and the `toFile` branch. sharp 0.35 requires Node >= 20.9.

  Flagged `minor` rather than `patch` because sharp 0.35 drops some older
  platform prebuilds; consumers on an unusual target should check that a binary
  exists for theirs.

  Five declared dependencies are removed, each referenced nowhere in the package:
  `adm-zip`, `archiver`, `zip-a-folder`, `node-hook` and `is-object`. Only
  `adm-zip` carried advisories -- three of them, so that is three fewer for every
  consumer. The other four are weight rather than risk: 38 fewer packages in a
  consumer's tree.

  Note for whoever picks it up next: `resizeImage` still fetches an arbitrary
  `req.query.src` server-side. The `// TODO: restrict resizing to images that are
stored by LinkedFileStorage` above it is an unfixed SSRF and is arguably a
  bigger problem than the libvips CVEs this change closes. Deliberately left
  alone here rather than mixed into a dependency bump.

## 2.8.0

### Minor Changes

- [#63](https://github.com/linked-fw/server/pull/63) [`10a61bb`](https://github.com/linked-fw/server/commit/10a61bb7bcd2d85c24abc108ce86ac7bdfa51472) Thanks [@flyon](https://github.com/flyon)! - `LocalFileStore` suffixes only on a real collision, and `listFiles` returns keys you can use.

  **`preventDuplicates` now means what its name says.** The random `_ab12cd` suffix
  was applied to _every_ save, without ever checking whether the name was taken —
  so a caller never got back the key it asked for. A content-hashed bundle handed
  over as `main-hwqwrAvA.css` landed as `main-hwqwrAvA_x9k2ml.css`, and the name
  baked into the HTML no longer resolved. `@_linked/cli` publishes app assets with
  a bare two-argument `saveFile`, so it hit exactly this.

  The store now checks first and suffixes only when the name is occupied,
  re-checking the suffixed name in turn. **The never-clobber guarantee is
  unchanged** — a taken name still gets a fresh key, and an explicit
  `preventDuplicates: false` still overwrites in place. What changes is that a free
  name is left alone, which is what `S3FileStore` has always done: the two
  implementations of `IFileStore` now read the flag the same way.

  Minor rather than patch because stored keys change shape: a first save that used
  to produce `report_312acb.pdf` now produces `report.pdf`. Anything that recorded
  a returned `storedPath` keeps working; anything that _assumed_ every key carries
  a suffix should re-read `storedPath`, which has always been the supported way to
  learn the key.

  **`listFiles` is usable for the first time.** It returned keys joined onto
  `basePath` (`data/uploads/x.txt`) while every other method on the store resolves
  its argument _against_ `basePath` — so feeding a result straight back into
  `getFile` looked for `data/uploads/data/uploads/x.txt` and found nothing. Keys
  are now relative to the base folder, matching `S3FileStore`, which strips its
  bucket prefix before returning.

  Two more bugs went with it: the recursive branch called `listFiles(prefix)`,
  which re-read `basePath` and found the same directory again — unbounded
  recursion as soon as the store held a single folder — and the `prefix` argument
  was accepted and then ignored entirely. Subdirectories are now walked properly
  and `prefix` filters the returned keys.

## 2.7.5

### Patch Changes

- [#61](https://github.com/linked-fw/server/pull/61) [`fd8a5ec`](https://github.com/linked-fw/server/commit/fd8a5ec14f14a91e03ced486582a3ffd698e0967) Thanks [@flyon](https://github.com/flyon)! - `LocalFileStore` no longer extends `Shape`.

  It used nothing from `Shape`: no `this.id`, no `this.uri`, no `nodeShape`, no
  Shape statics, no property decorators, and no caller anywhere treats it as a
  Shape. The only inherited behaviour was `super({id})` writing an id nothing read.

  Stores and datasets stopped being Shapes deliberately in core `0e8c86e`
  ("datasets are not shapes"), and `Shape`'s instantiation guard is currently
  deferred naming this class as the reason it had to be. This removes one of the
  last obstacles to re-enabling that guard.

  No API change: the constructor still accepts both the `string` and `{id}` forms,
  and the class still implements `IFileStore` in full.

## 2.7.4

### Patch Changes

- [#59](https://github.com/linked-fw/server/pull/59) [`9ca2bee`](https://github.com/linked-fw/server/commit/9ca2bee974af59bb46318b236aa3e410772406f0) Thanks [@flyon](https://github.com/flyon)! - Use one Vite-dev test for the entry bootstrap and the route assets. A production Vite build served from a config that still carries `server.vite` was given the dev preamble (importing `/@vite/client`, absent in production) instead of the entry script, while the route preloads correctly took the production path — so the page never hydrated. `isViteDevServer` in `utils/bootstrapEntry` is now the single decision, used by the bootstrap, the route preloads and the `__viteDev` asset marker.

## 2.7.3

### Patch Changes

- [#57](https://github.com/linked-fw/server/pull/57) [`b47d50e`](https://github.com/linked-fw/server/commit/b47d50e818db8d0b7cbfba582213ea8cf2296a30) Thanks [@flyon](https://github.com/flyon)! - Match route `preloadChunks` against the Vite manifest case-insensitively, and warn when one resolves to nothing.

  Apps carrying webpack-era lowercase chunk names (`['home', 'signin']`) matched nothing in a Vite manifest keyed by source path (`src/pages/Home.tsx`), so no preload tags were emitted at all — silently. Exact matching by source path and by path tail still wins; the case-insensitive basename match is only a fallback, anchored on the path separator so `home` cannot be answered by `MyHome.tsx`. An unresolved chunk name is now logged once per name, not once per request.

## 2.7.2

### Patch Changes

- [#52](https://github.com/linked-fw/server/pull/52) [`e535296`](https://github.com/linked-fw/server/commit/e535296f8bef4fdceef1c04918469d1dd317088d) Thanks [@flyon](https://github.com/flyon)! - `LocalFileStore` keeps dashes in a key instead of collapsing runs of them.

  The sanitiser's preserved character class left `-` out, so a run of dashes
  became one. Rollup's default base64 hash alphabet includes `-`, so an entry
  whose hash starts with one meets the separator as `--`:
  `shapeCodeGenerator--2JmNvrO.js` was stored as `shapeCodeGenerator-2JmNvrO.js`.
  That is a different key from the one baked into the bundle, so the asset 404s —
  and `publish-app`, which requires a release store to keep keys verbatim,
  rejected the whole release.

## 2.7.1

### Patch Changes

- [#51](https://github.com/linked-fw/server/pull/51) [`c33a0d8`](https://github.com/linked-fw/server/commit/c33a0d81fccee6ff0ae354400c318443377b0673) Thanks [@flyon](https://github.com/flyon)! - Bootstrap a Vite-built entry as an ES module.

  React renders `bootstrapScripts` as a plain `<script src async>`. Vite always
  emits the client entry as an ES module, so every production build died on the
  first line with "Cannot use import statement outside a module" and the app
  never hydrated. When the entry was resolved from a Vite manifest it is now
  passed as `bootstrapModules` instead. A legacy webpack bundle is still a
  classic script and keeps `bootstrapScripts`.

## 2.7.0

### Minor Changes

- [#53](https://github.com/linked-fw/server/pull/53) [`4c91f60`](https://github.com/linked-fw/server/commit/4c91f606cde322c470c7205ce6e9845e449af45a) Thanks [@flyon](https://github.com/flyon)! - Serve a route's preloaded chunks from the release base, not from the app's own
  origin. `preloadScripts` and `preloadStyles` are now composed the way the
  `main.js`/`main.css` entry tags already are — `<base>/public/bundles/<file>`,
  with the base resolved once at boot from `STATIC_ACCESS_URL`, the release
  manifest, or the file store. A release published to a CDN no longer renders a
  page that asks that CDN for its entry bundle and this server for its route
  chunks.

  Same-origin deployments are unaffected: with no `STATIC_ACCESS_URL` and no
  release manifest the base is empty and the URLs stay origin-relative, under the
  `/public` mount the server already serves the bundle directory from. Cross-origin
  route assets need `crossorigin` on their links, which
  `@_linked/server-utils` 1.3.0 adds — hence the bumped range.

## 2.6.0

### Minor Changes

- [#49](https://github.com/linked-fw/server/pull/49) [`8c07382`](https://github.com/linked-fw/server/commit/8c07382a16148df778a2a1abb0d50ddd52f0f816) Thanks [@flyon](https://github.com/flyon)! - Derive the asset base URL from the release manifest.

  `linked build-app` (`@_linked/cli` 1.19+) publishes a release under
  `releases/<version>-<revision>/` and records where it was built for in
  `public/bundles/linked-release.json`. The server now reads that manifest at boot
  and renders its HTML entry tags against `destination.baseURL` — the very value
  the bundle was built with as Vite's `base` — instead of requiring
  `STATIC_ACCESS_URL` to be set to `<accessURL>/<releasePrefix>` by hand on every
  release.

  Precedence: development still uses a relative base; an explicit
  `STATIC_ACCESS_URL` still wins over everything; the release manifest comes next;
  and `LinkedFileStorage.accessURL`, then an empty base, remain the fallback.

  Released as a minor rather than a patch because behaviour does change for one
  group: an app that has a release manifest on disk and does **not** set
  `STATIC_ACCESS_URL` used to serve its entry tags from the upload store's
  `accessURL` and now serves them from the published release. That is the fix, but
  it is a visible change in the rendered HTML. Every app without a manifest — and
  every app that sets `STATIC_ACCESS_URL` — is byte-for-byte unchanged. A manifest
  that is missing, unparsable, of an unknown `schemaVersion`, or without a
  published destination (a Capacitor build writes an empty one) is ignored with a
  warning and never blocks boot.

## 2.5.1

### Patch Changes

- [#39](https://github.com/linked-fw/server/pull/39) [`dfdc27b`](https://github.com/linked-fw/server/commit/dfdc27b8a09f127d553c08a0e86ec67da784183c) Thanks [@flyon](https://github.com/flyon)! - Declare npm as the package manager for this repo and mark `package-lock.json` as a generated file.

## 2.5.0

### Minor Changes

- [#44](https://github.com/linked-fw/server/pull/44) [`616f019`](https://github.com/linked-fw/server/commit/616f0195e0c263ccb6240d65c9c94435319649a0) Thanks [@flyon](https://github.com/flyon)! - Fix `LocalFileStore.saveFile`: preserve the key, honour `basePath`, and report where the file landed.

  `saveFile` went through `getUploadTarget`, which lowercases the name and always resolves against the server's upload
  folder. Two consequences: a key whose case matters (a Vite content hash such as `main-hwqwrAvA.css`) was corrupted, and
  a store built with a custom `basePath` wrote to the upload folder while `getFile`, `fileExists`, `deleteFile` and
  `statFile` all read from `basePath` — so it could never read back what it wrote.

  `saveFile` now resolves the target against the store's own `basePath`, like every other method, and keeps the name's
  case. Unsafe characters are still replaced and a missing extension is still added from `mimeType`; lowercasing stays
  where it belongs, in `@_linked/server-utils`' upload handling, which already sanitises a browser-supplied filename
  before any store sees it.

  New `saveFileWithPath()` returns `{storedPath, publicURL}`, so a caller can hand `storedPath` straight to
  `statFile`/`getFile`. With `preventDuplicates: false` that path equals the path given, verbatim.

  Minor rather than patch because behaviour changes for existing callers in two ways:

  - a name containing uppercase characters is now stored with its case intact instead of lowercased. Callers that pass an
    already-lowercased name (which is what the HTTP upload path does) are unaffected.
  - a store constructed with a custom `basePath` now writes into that folder instead of `./data/uploads`.

  Unchanged: the default `basePath`, the suffixing default when `preventDuplicates` is unspecified, the returned URL, and
  the two-argument `LinkedFileStorage.saveFile(path, buffer)` path.

## 2.4.0

### Minor Changes

- [#38](https://github.com/linked-fw/server/pull/38) [`bf1e83c`](https://github.com/linked-fw/server/commit/bf1e83cdfc949baec88a645c2750479bc33f1637) Thanks [@flyon](https://github.com/flyon)! - `LocalFileStore` accepts the new `SaveFileOptions` third argument of `saveFile`
  (still accepting a positional mime-type string) and gains `statFile()`, which
  returns the size and a sha256 of a stored file, or `null` when it does not
  exist, for verify-after-upload. A local file has no headers, so `cacheControl`
  and `metadata` are accepted and ignored.

  Core reports an unspecified `preventDuplicates` as `undefined` and applies no
  default of its own, so this store keeps applying its own: a caller that says
  nothing still gets the random file-name suffix, and only an explicit
  `preventDuplicates: false` overwrites an existing name.

## 2.3.1

### Patch Changes

- [#40](https://github.com/linked-fw/server/pull/40) [`804851d`](https://github.com/linked-fw/server/commit/804851d16f005b56893c73561aaf72ad64a78434) Thanks [@flyon](https://github.com/flyon)! - Point `repository.url` at the linked-fw organisation, so npm provenance verification matches the repository that builds the package.

## 2.3.0

### Minor Changes

- [#36](https://github.com/linked-cm/server/pull/36) [`e0c0627`](https://github.com/linked-cm/server/commit/e0c06276e578396efe4be413f367b391b2132451) Thanks [@flyon](https://github.com/flyon)! - Make server call failures explicit. Update code that relied on failed calls resolving quietly.

  - **No provider now answers 501.** A `/call/...` request that no provider handles gets `501 {"error": "No provider for <pkg>/<method>"}`. Before, it got `200` with an empty body (shape methods) or `200 null` (backend methods). This covers both a missing provider and a provider without the called method.
  - **Provider errors answer 500 (since 2.2.0).** A provider method that throws answers `500 {"error": ...}` instead of `200 null`. The 2.2.0 changeset did not mention this.
  - **Backend-to-backend `Server.call` rejects.** When `Server.call` runs on the backend, where it calls `LinkedServer` directly, a provider method that throws rejects the promise (since 2.2.0). An unmatched call throws a `ServerCallError` with status 501. `@_linked/server-utils` resolves that as `undefined` unless the caller passes `rejectOnError: true`.
  - **`BackendAPIStore` rejects only on HTTP errors.** It calls with `rejectOnError: true`, so a failed query rejects with a `ServerCallError` carrying the HTTP `status` and the server's message. A successful call resolves whatever the provider returned, `undefined` included. Before, every `undefined` result was treated as a failure.
  - **Dependency.** Requires `@_linked/server-utils` ^1.2.0.

## 2.2.0

### Minor Changes

- [#34](https://github.com/linked-cm/server/pull/34) [`f7ae758`](https://github.com/linked-cm/server/commit/f7ae758ba165df8c1f4a4ca46b189f3e17cc1e51) Thanks [@flyon](https://github.com/flyon)! - Honour `server.apiOnly` (set by `linked start --api-only`): LinkedServer skips the SPA catch-all, so a backend without a web frontend serves its API routes and answers page requests with a plain 404 instead of failing to render a missing `src/App.tsx`.

  `BackendAPIStore` implements `askQuery`, required by `IDataset` since `@_linked/core` 2.18.1. It is forwarded to the backend like the other query kinds (as DSL-JSON through `Server.call`, rehydrated and answered by `BackendAPIStoreProvider` through `LinkedStorage.askQuery`), so it type-checks as an `IDataset` without a cast. `@_linked/core` is bumped to `^2.18.1`.

  Linked packages whose `exports` have no `./backend` entry no longer log a `Missing "./backend" specifier` error at boot. Real backend load errors are still reported.

  A backend or shape provider method that throws during a `/call/...` request now answers with HTTP 500 and a JSON `{error}` body (the same shape as other server errors) instead of `200 null`; direct backend-to-backend calls get a rejected promise. `BackendAPIStore` rejects when `Server.call` returns no response (a failed HTTP call), so a failed query no longer reads as an empty result.

## 2.1.7

### Patch Changes

- [#30](https://github.com/linked-cm/server/pull/30) [`87a524b`](https://github.com/linked-cm/server/commit/87a524bde754865b89db509a96445c4e7e0a8b55) Thanks [@flyon](https://github.com/flyon)! - Track the current `@_linked/core` (^2.17.0).

  The declared range was `^2.2.1` while the lockfile pinned 2.11.1, so CI built
  against a core three minor versions behind the one consumers actually run. That
  divergence is invisible locally — the monorepo resolves core to 2.17.0 — and it
  surfaced as a build failure only after a change referenced a module that exists
  in 2.17.0 but not in 2.11.1.

## 2.1.6

### Patch Changes

- [#28](https://github.com/linked-cm/server/pull/28) [`093e096`](https://github.com/linked-cm/server/commit/093e096ee1ffd70c516289b850d0f4081088df4c) Thanks [@flyon](https://github.com/flyon)! - Install the SPA catch-all after `setupAfterControllers`, and re-pin it after HMR.

  The client shell is served from a catch-all `GET *`, which is only a fallback by
  accident of registration order. Two supported paths register GET routes once it
  already exists: `setupAfterControllers` (a documented provider hook, which ran
  _after_ the catch-all was installed) and `onSourceChange`, where
  `disposeRoutes()` splices a provider's layers out and `registerRoute()` can only
  append them back. A route that ends up behind the catch-all is answered with the
  HTML shell at status 200, so it reads as an auth/config problem rather than a
  routing one.

  The catch-all now goes on last, in its own `installSpaFallback()` step after
  `setupAfterControllers`, and `onSourceChange` re-pins it once providers have
  re-registered. Ordering is asserted at registration time from the two places
  that create the situation, so nothing hooks express's dispatch path. Trailing
  error-handling middleware (arity-4) is deliberately kept behind the fallback, so
  errors thrown while rendering the shell still reach the app's error handler.

  Adds the package's first test harness (jest + ts-jest) with coverage for the
  ordering, the dispose/re-register cycle, error-handler placement, idempotency,
  and a negative control asserting the shell wins when re-pinning is skipped.

## 2.1.5

### Patch Changes

- [#26](https://github.com/linked-cm/server/pull/26) [`b3ea735`](https://github.com/linked-cm/server/commit/b3ea7357b757be0bdbd17643444dfeba1fba16da) Thanks [@flyon](https://github.com/flyon)! - Build the in-memory shape index against either core property-list shape.

  `indexShapesIntoMemory` read `localShape.properties`. Newer `@_linked/core`
  converted shape metadata to plain objects exposing `propertyShapes` and dropped
  the `NodeShape.properties` getter, so that read returned undefined and threw on
  `.map`. The throw happened while evaluating the object literal, before the
  `shapeIndex[...] = ...` assignment, on the first shape class carrying a
  `.shape` — so the loop aborted on its first iteration and the index was left
  completely empty rather than partial. Everything reading it (LincdAPI
  `get_all_shapes` / `get_shape_details`, and the shape-catalog fallback and
  shape-sync in the host app) silently saw nothing.

  Nothing surfaced because the async call was not awaited at either call site
  (`initOnly`, `start`): the failure escaped as an unhandled rejection and boot
  continued as if it had succeeded. Both call sites now await it.

  The property list is read as `.properties ?? .propertyShapes`, so the index
  builds against both the core generation this package declares (which still has
  the getter) and newer core (plain objects).

## 2.1.3

### Patch Changes

- [#20](https://github.com/linked-cm/server/pull/20) [`2bda81c`](https://github.com/linked-cm/server/commit/2bda81c6cbbbb950aa611c6366426698a5eb15b8) Thanks [@flyon](https://github.com/flyon)! - `LinkedServer.callShapeMethod` now degrades gracefully (warns and skips) when a shape URI can't be resolved to a provider, instead of throwing and turning the whole request into a 500.

## 2.1.2

### Patch Changes

- [#17](https://github.com/linked-cm/server/pull/17) [`ef9d285`](https://github.com/linked-cm/server/commit/ef9d2858fcfc766ead96c620f835dc94bf30baeb) Thanks [@flyon](https://github.com/flyon)! - Remove the `development` export condition (pointed at `src`, which isn't shipped to npm). Monorepo dev resolves workspace source via the cli Vite plugin; standalone resolves `import → lib`. No consumer-visible change.

## 2.1.1

### Patch Changes

- [#15](https://github.com/linked-cm/server/pull/15) [`e98441f`](https://github.com/linked-cm/server/commit/e98441fbef10dd3583e7fd04a3e45b5ad73e03cd) Thanks [@flyon](https://github.com/flyon)! - Replace removed `CoreMap` with native `Map` (core dropped CoreMap in `b2de3ad`). Fixes `Cannot find module @_linked/core/collections/CoreMap` from LinkedServer on a clean install.

## 2.1.0

### Minor Changes

- [#13](https://github.com/linked-cm/server/pull/13) [`8932811`](https://github.com/linked-cm/server/commit/89328117fa9500897a5a57b86e07efe5860d81cd) Thanks [@flyon](https://github.com/flyon)! - **ESM-only.** Dropped the CommonJS build; the package now ships ES modules only (`type: module`, no `require` export condition, no `lib/cjs`). All first-party consumers are ESM; CJS projects on Node 22+ can still `require()` it (sync ESM) or use dynamic `import()`. Also fixed the root `types` field (was a non-existent `./index.d.ts`).

### Patch Changes

- [#13](https://github.com/linked-cm/server/pull/13) [`daef98d`](https://github.com/linked-cm/server/commit/daef98d777144285c2f63ed43821902371df2c66) Thanks [@flyon](https://github.com/flyon)! - `BackendAPIStore` now speaks DSL-JSON over the wire, adapting to the `@_linked/core` query-contract flip (datasets receive the live/closed query, not IR).

  - The frontend store serializes each query with `query.toJSON()` before `Server.call` (the live query can't cross the wire), replacing the removed `getQueryObject()` path.
  - `BackendAPIStoreProvider` rehydrates it with `fromJSON(json)` back into a live query before routing through `LinkedStorage` — the backend store lowers it to SPARQL itself.

  No API change for callers; the round-trip is `lower(fromJSON(query.toJSON())) ≡ lower(query)`.

- [#13](https://github.com/linked-cm/server/pull/13) [`28d0f49`](https://github.com/linked-cm/server/commit/28d0f497b332a663af9d40162d017a2a35cbfb31) Thanks [@flyon](https://github.com/flyon)! - Dropped `lincd-sioc: ~1.0` from `package.json` dependencies. Audit
  confirmed no source file in `packages/server/src` imports from sioc;
  the dep was vestigial.

  No API change. Consumers that depended on `@_linked/server` transitively
  pulling sioc into their lockfile will need to add `@_linked/sioc` (the
  new name; see its own release notes) as a direct dep if they actually
  use it.

  Context: the host app's legacy-package removal.

## 2.0.3

### Patch Changes

- [#10](https://github.com/linked-cm/server/pull/10) [`5619ddf`](https://github.com/linked-cm/server/commit/5619ddf9268469eea566e110ce5c3c4fd68b407d) Thanks [@flyon](https://github.com/flyon)! - Switch to explicit per-step build pipeline (mirrors `@_linked/cli`'s and `@_linked/server-utils`'s). The previous `yarn linked build` wrapper was failing silently in CI and shipping incomplete tarballs.

## 2.0.2

### Patch Changes

- [#8](https://github.com/linked-cm/server/pull/8) [`17e6771`](https://github.com/linked-cm/server/commit/17e6771ba1c2eae2daf24b97dcb9e934827f4396) Thanks [@flyon](https://github.com/flyon)! - Rebuild against `@_linked/server-utils@1.0.5`. The lockfile previously pinned `1.0.4` whose published tarball was empty, so server's build couldn't resolve `BackendProvider`/`JSONParser`/`JSONWriter`/`RouteConfig`. Lockfile now points at `1.0.5` which ships its `lib/` correctly.

## 2.0.1

### Patch Changes

- [#6](https://github.com/linked-cm/server/pull/6) [`7eb425b`](https://github.com/linked-cm/server/commit/7eb425b26cc1e234041c6a678b184874ef2be017) Thanks [@flyon](https://github.com/flyon)! - Rebuild + republish. The 2.0.0 tarball shipped without `lib/` because the build silently failed against an empty `@_linked/server-utils@1.0.4` tarball. `@_linked/server-utils@1.0.5` now ships its `lib/` correctly, so this version compiles + packages as intended.

## 2.0.0

### Major Changes

- [#4](https://github.com/linked-cm/server/pull/4) [`d1ad65c`](https://github.com/linked-cm/server/commit/d1ad65ccda75e643a30e911f97584d3a2b6ff3e8) Thanks [@flyon](https://github.com/flyon)! - Track `@_linked/core` storage-API renames and adopt the new BackendAPIStore config-object constructor.

  **Breaking — call-site renames** (paired with the matching changes in `@_linked/core`):

  - `LinkedStorage.setDefaultStore` → `setDefaultDataset`
  - `LinkedStorage.setStoreForShapes` → `setDatasetForShapes`
  - `LinkedStorage.getDefaultStore` → `getDefaultDataset`
  - `LinkedStorage.getStores` → `getDatasets`
  - `SparqlStore` → `SparqlDataset`

  **Breaking — `BackendAPIStore` constructor takes a config object:**

  ```ts
  // before
  new BackendAPIStore("appData");

  // after
  new BackendAPIStore({ name: "appData" });
  ```

  The config field is `name` (renamed from `alias` in the intermediate iteration).

  **Fix — scoped-package `/call` routes.** Backend now correctly routes `/call/@scope/pkg/method` requests, not just `/call/pkg/method`.

  **Fix — relative bundle URLs in dev.** Drops the baked-in `:4000` origin so bundle URLs work whatever `PORT` the dev server binds to.

  **Docs.** Constructor doc-comments refreshed from the older `lincd` naming to `linked`.

### Minor Changes

- [#4](https://github.com/linked-cm/server/pull/4) [`2ae7a72`](https://github.com/linked-cm/server/commit/2ae7a72b6381e1758cded50309762bd11de57bd5) Thanks [@flyon](https://github.com/flyon)! - Update `BackendAPIStore` to implement `IDataset` (renamed from `IQuadStore` in `@_linked/core`).

  No functional change — import path and interface name updated to match the new `@_linked/core` export.

## 1.0.8

### Patch Changes

- [`bb74f32`](https://github.com/linked-cm/server/commit/bb74f320c407db168300c78c8aea005f2dff3d0e) - Initial release under the new publishing setup.
