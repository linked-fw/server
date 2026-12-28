# LINCD Server

This package provides a `LincdServer` which can be used to instantiate a LINCD backend environment on node.js.

If you use `npx lincd-cli create-app [name]` it will already set everything up for you to use `LincdServer`.
To see how it's used, open `your-site/backend/server.js`.

If you require any additional features, feel free to make a request at the LINCD Discord server.
If you want to further adjust the functionality of LincdServer yourself, either extend it or clone this repo locally.

---

## Table of contents

- [Environment Variables](#environment-variables)
  - [Ontology and shape graphs](#ontology-and-shape-graphs)
  - [Where asset URLs come from](#where-asset-urls-come-from)
- [Calling methods on the backend](#calling-methods-on-the-backend)
  - [Shape providers](#shape-providers)
  - [Generic backend providers](#generic-backend-providers)
  - [Which methods a client may call (`server.rpcExposure`)](#which-methods-a-client-may-call-serverrpcexposure)
  - [Gotchas](#gotchas)
  - [Error semantics](#error-semantics)
- [Query stores](#query-stores)
  - [Without `url`](#without-url)
  - [With `url`](#with-url)
  - [`ping`](#ping)
  - [Store transactions](#store-transactions)
  - [Shape catalog per request](#shape-catalog-per-request)
- [API-only servers (`server.apiOnly`)](#api-only-servers-serverapionly)
- [Host control channel (`/admin/*`)](#host-control-channel-admin)
  - [Ontology sync and the shape check](#ontology-sync-and-the-shape-check)
  - [Shape graphs](#shape-graphs)
- [Provider lifecycle and HMR](#provider-lifecycle-and-hmr)
  - [When a provider throws, and refusing to start](#when-a-provider-throws-and-refusing-to-start)
  - [When to implement `dispose()`](#when-to-implement-dispose)
  - [Route tracking helpers](#route-tracking-helpers)
  - [Examples](#examples)
- [Shapes](#shapes)
  - [LocalFileStore](#localfilestore)
- [TODO](#todo)

---

## Environment Variables

```properties
# The port on which the server will listen
PORT=3000

# A descriptive URI for where the app's data can live
DATA_ROOT=https://app.my-site.com/data

# The site's URL - will also be used for LocalFileStore
SITE_ROOT=http://localhost:3000  # or https://app.my-site.com

# "development" or "production"
NODE_ENV=development

# Optional. Base URL the HTML entry tags (main.js / main.css) are served from.
# Usually no longer needed: see "Where asset URLs come from" below.
STATIC_ACCESS_URL=https://cdn.my-site.com/releases/1.5.0-2a77e89f

# Optional. Where the boot syncs keep the packages' ontology data and shapes:
# 'package' (the default), 'default', or the absolute IRI of one shared graph.
# See "Ontology and shape graphs" below.
LINKED_ONTOLOGY_GRAPH=package
LINKED_SHAPE_GRAPH=package
```

### Ontology and shape graphs

`LINKED_ONTOLOGY_GRAPH` and `LINKED_SHAPE_GRAPH` set core's graph targets (`ontologyGraph`,
`shapeGraph`). They are **one global setting of the process**, not a store's: no store, store
option or datasets config entry takes them.

| Value | The ontology sync writes | The shape sync writes |
|---|---|---|
| `package` (default, or unset) | one graph per package, `{package IRI}/graph/ontology` | one graph per package, `{package IRI}/graph/shapes`, and the app's graph `{DATA_ROOT}/graph/shapes` |
| `default` | the whole ontology into the default graph | every shape into the default graph |
| an absolute IRI | one shared graph at that IRI, holding every package | one shared graph at that IRI, holding every package and the app's generated shapes |

At boot, before the boot initialises the stores and before the syncs, the server checks both variables:
a value that is neither keyword nor an absolute IRI, one IRI for both, a portable graph name
(`graphs.*`), a store-native name (`urn:x-arq:…`) or a package's own graph name
(`…/pkg/{slug}/graph/ontology` or `/graph/shapes`) stops the boot with a fatal error naming the
variable. It then calls core's `setGraphTargets` once with them (an unset variable is `package`).
Every store's readers follow the same setting (`graphs.allOntologies`, `graphs.allShapes`).
`GET /admin/routes` reports the setting (`graphTargets`) and the variables as set.

**The frontend needs nothing.** A browser's `.from(graphs.allOntologies)` or
`.from(graphs.allShapes)` reaches the backend as the portable name, and the backend's store
expands it under the backend's setting.

**The syncs write into the default dataset only.** When the app's routing pins the shape shapes
(`NodeShape`, `PropertyShape`) or the ontology term shapes (the class and property shapes core,
`@_linked/rdfs` and `@_linked/owl` register: `rdfs:Class`, `owl:Class`, `rdf:Property`,
`owl:ObjectProperty`, `owl:DatatypeProperty`, `owl:AnnotationProperty`) to another dataset, the
boot logs one warning naming those shapes (and their sub-shapes) and their dataset: reads of them
there do not see what the syncs wrote.

Switching modes needs clearing first: the syncs never copy data from one mode's place to another's,
and a sync that finds another mode's data logs one warning and leaves it. The modes, the rule that a
package's Turtle is the source of its terms, and how to clear are in `@_linked/core`'s README
("Ontology and shape graphs"). An app whose host reads its package graphs must run `package` for both.


### Where asset URLs come from

The server renders its own `<script>` and `<link rel="stylesheet">` entry tags, so it has to know the base URL the
client bundle is served from. It resolves that base once at boot, in this order:

1. **Development** (`NODE_ENV=development`) — a relative path, so the tags work on whatever port the dev server bound
   to and Vite keeps serving the assets itself.
2. **`STATIC_ACCESS_URL`** — an explicit deployment decision always wins.
3. **The release manifest** — `linked build-app` (`@_linked/cli` 1.19+) publishes a release under
   `releases/<version>-<revision>/` and writes `public/bundles/linked-release.json` describing it. Its
   `destination.baseURL` is the value the bundle itself was built with as Vite's `base`, so deriving the entry tags
   from it guarantees the tags and the bundle's own chunk URLs point at the same release. **This removes the manual
   step of setting `STATIC_ACCESS_URL` to `<accessURL>/<releasePrefix>` on every release.**
4. **`LinkedFileStorage.accessURL`**, then an empty base — the historical fallback.

An app with no release manifest behaves exactly as before. A manifest that is missing, unparsable, of an unknown
`schemaVersion`, or without a published destination (a Capacitor build records an empty one) is ignored with a
warning and the server falls through to step 4 — a broken manifest never stops a server from booting.

That base covers **every** URL the build produced, not just the entry tags. A route's `preloadChunks` are resolved
per request from the bundle manifest and rendered as `<base>/public/bundles/<file>` — the same composition the entry
tags use, since Vite manifest paths are relative to the bundle directory. A page therefore never mixes a CDN-hosted
`main.js` with route chunks requested from the app server. With an empty base the URLs stay origin-relative
(`/public/bundles/…`), which is where `express.static('./public')` is mounted.

## Calling methods on the backend

When you use LincdServer, you can also implement backend methods that you can access from the frontend.

There is two ways to do this:

### Shape providers

With Shape providers you can connect shapes to a backend method.

Let's say for example you want to send an email to a specific person from the server.
You could do that from a Person shape like so:

```typescript
import { linkedShape } from '../package';
import { Shape } from '@_linked/core/lib/shapes/Shape';
import { Server } from 'lincd-server/lib/utils/Server';

@linkedShape
export class Person extends Shape {
  sendEmail(subject: string, message: string): Promise<boolean> {
    return Server.call(this, 'sendEmail', subject, message);
  }
}
```

Note that `Server.call()` first takes the instance of the shape, then the method name and than any number of arguments
to be passed on.

To implement the backend, create `src/shapes/PersonProvider.ts`:

```typescript
import Person from './Person';
import { ShapeProvider } from 'lincd-server-utils/lib/utils/ShapeProvider';

export class PersonProvider extends ShapeProvider {
  static shape = Person;

  static sendEmail(person: Person, subject: string, message: string): boolean {
    //send email to person
    //mail(person.mailbox,subject,message);
  }
}
```

Here, PersonProvider first of all registers itself as a provider of the `Person` shape with `static shape = Person`.

Then it implements the method (sendEmail()) as a a _static_ method, which receives an instance of the shape it is
connected to as its first argument.

To make sure the provider is _compiled_ but _not bundled_ you need to add it to `tsconfig`.

The recommended way to do that is with a providers index file `src/providers.ts`.
This file will re-export all providers of your package:

```typescript
//src/providers.ts
export * from './shapes/PersonProvider';
```

Finally, add `providers.ts` to your `src/tsconfig.json`:

```json5
//tsconfig.json
{
  //...
  files: ['./src/index.ts', './src/providers.ts'],
}
```

That's all that's required to connect your frontend shapes to backend code.

### Generic backend providers

Sometimes you want to exchange data with the backend without any specific shape being involved.

For such generic backend methods, you can use generic backend providers:

Add a src/backend.ts file and include it in tsconfig.json:

```json5
//tsconfig.json
{
  //...
  files: ['./src/index.ts', './src/backend.ts'],
}
```

In `backend.ts`, export a default class that implements `IBackendProvider`.
In this class you can implement methods, which you can then call from the frontend.

For example:

```typescript
//src/backend.ts
import { IBackendProvider } from 'lincd-server/lib/interfaces/IBackendProvider';

export default class MyPackageBackendProvider implements IBackendProvider {
  login(email: string, password: string) {
    //do login
    return Promise.resolve(user);
  }
}
```

With this example you could call the login method from the frontend like so:

```typescript
import { packageName } from '../package';
import { Server } from 'lincd-server/lib/utils/Server';

Server.call(packageName, 'login', email, password).then((user) => {
  //...
});
```

Note that you can have **only one** generic backend provider per package.

### Which methods a client may call (`server.rpcExposure`)

A `/call/...` request reaches only provider methods declared with `@callable('public' | 'signed-in')` (`'user'` is a deprecated alias of `'signed-in'`, treated and reported exactly like it); `@internal()` methods are never reachable over HTTP. The declarations, what each level does, and the rule for methods that act for a signed-in user are documented in one place: [server-utils: Which provider methods a client may call](https://github.com/linked-fw/server-utils#which-provider-methods-a-client-may-call).

`server.rpcExposure` sets what happens to an undeclared method: `'warn'` (the default) runs it and logs it once, `'enforce'` answers `501`. Without the config key, the `LINKED_RPC_EXPOSURE` environment variable sets it.

```typescript
new LinkedServer({
  server: {
    rpcExposure: 'enforce',
    //...
  },
});
```

### Gotchas

**The packageName you pass to Server.call() must match with the package that contains the provider.**

If you get a warning on the backend saying

```
Generic provider [providerName] of [packageName] does not have a method called [methodName]
```

then make sure that the `packageName` you pass to `Server.call(packageName)` is imported from _the same package_ as
where the provider lives. Generally, this means you call `Server.call` from a component in the same package as the
Provider (and import packageName from `src/package.ts`). If you want to call a method from another package, then import
packageName from that package, or manually type it.

### Error semantics

The `/call/...` routes answer as follows:

| Situation | Response |
| --- | --- |
| The provider method returns a value | `200` with the JSON result (`null` when the method returns nothing and has not written the response itself) |
| The provider method throws | `500 {"error": "internal server error..."}`. The stack is included in development only. |
| No provider handles the call (no provider for the package or shape, or the provider has no such method) | `501 {"error": "No provider for <pkg>/<method>"}` |

What the caller sees depends on how it calls:

- **`Server.call` from the frontend (over HTTP).** By default a non-2xx response logs a warning and resolves `undefined`. Pass `{ method, rejectOnError: true }` as the method to reject with a `ServerCallError` instead. The error carries `status` and the server's `error` message.

  ```typescript
  Server.call(this, { method: 'sendEmail', rejectOnError: true }, subject, message);
  ```

- **`Server.call` on the backend.** Here it calls the `LinkedServer` directly.
  - A provider method that throws always rejects.
  - An unmatched call resolves `undefined` by default and rejects with a 501 `ServerCallError` when `rejectOnError` is set.
- **`RemoteDataset` without `url`.** It always uses `rejectOnError`, so a failed query rejects with the status and message. A successful call resolves with whatever the provider returned, `undefined` included.

## Query stores

`RemoteDataset` is an `IDataset` whose Linked Queries are answered by a linked server instead of
by the store itself. It ships `query.toJSON()` and resolves with the plain JSON the server
returns; it offers no raw SPARQL (`rawQuery`), dataset administration or change feed.

Export path `@_linked/server/shapes/quadstores/RemoteDataset` (named export `RemoteDataset`, so
`loadStores` resolves it by the last path segment). One class, two forms:

| | no `url` | with `url` |
| --- | --- | --- |
| Answered by | this app's own backend | a remote data server, e.g. a host's gateway |
| Sends through | `Server.call`'s package form (`/call/@_linked/server/<method>`); on a backend, `Server`'s local shortcut | `globalThis.fetch` to `{url}/call/@_linked/server/<method>`, never `Server` |
| Authenticated by | the user's session | `Authorization: Bearer <token>` |
| `init()` | asks the backend's `ping` for transactions only, resolves `undefined` (a failed ping leaves them off) | posts `ping`, throws a typed error when the server cannot be used |
| Typical config | `linked.frontend.datasets.json` | `linked.backend.datasets.json` |

```typescript
export interface RemoteDatasetConfig {
  url?: string;   // data server base, e.g. http://localhost:4040/gateway; routes are appended
  token?: string; // sent as Authorization: Bearer <token> when set and url is set
  name?: string;  // id = ${DATA_ROOT}/backend-api-store/<name>; does not affect routing
  id?: string;
  forwardUserToken?: boolean | string; // url form: send the signed-in user's access token (default true)
}
```

`new RemoteDataset('main')` is the `name` form.

### Without `url`

Every query is `Server.call(packageName, { method, rejectOnError: true }, query.toJSON())`, and
this package's generic provider answers it from the backend's `LinkedStorage`. Its error
semantics are under [Error semantics](#error-semantics). `token` is ignored.

### With `url`

```json
{
  "datasets": {
    "appData": {
      "store": "@_linked/server/shapes/quadstores/RemoteDataset",
      "config": { "url": "${DATA_SERVER_URL:-}", "token": "${DATA_SERVER_TOKEN:-}" }
    }
  }
}
```

- Each method posts `{"args": [<query.toJSON()>]}` to `{url}/call/@_linked/server/<method>`
  (`readQuery` for every read: a select, a count or an ask, told apart by the DSL-JSON `op`;
  `updateQuery`, `createQuery`, `deleteQuery`; `graphQuery` for a graph query) with
  `Content-Type` and `Accept` set to `application/json` and, when `token` is non-empty,
  `Authorization: Bearer <token>`. It resolves the parsed body, with a date (`{"__dt": …}` on the
  wire) as a `Date`; `null` is a valid result. Nothing is retried, so a write is never applied twice.
- The store declares `supports: ['ask', 'groupBy', 'min', 'max']`, in both forms and without a
  `ping` first (plus `'transactions'`, below). Whether the store behind the server can run a grouped
  select or a min or max, the server checks after the access rules, on the store the query routes
  to. One that does not declare the feature is not asked: the answer is 501 with the code
  `unsupported-query-feature` (exported as `UNSUPPORTED_QUERY_FEATURE`) and a message that names the
  feature. A server whose store is a `RemoteDataset` itself passes that refusal on.
- **Query contexts** (`getQueryContext('user')`) that have a value in the caller's process are filled in
  when the query runs, in both forms. The query and its `toJSON()` keep the reference. One that is `null`
  there is nobody, and the query is not sent. The name of one that was never set, or set to `undefined`, is
  sent, and the server fills it in for its caller, see
  [Who a query context is](#who-a-query-context-is). When it is nobody, here or there, a select answers
  `null`; a write, a count and an ask reject with core's `UnresolvedContextError` (a count or ask *of*
  that node resolves `0` or `false`). A path of a context (`getQueryContext('user', Person).bestFriend.name`)
  goes along as a path of that node: the server reads it in the query itself, from the store the query
  routes to, under the rules of every shape on the path. The node has to be an instance of the stated
  shape in that store, else it has no value.
- A backend that queries a data server (`url`) sends such a name only with the user's token. Without one
  the data server knows just the backend itself, and would answer with that account's data, so the
  query is an `UnresolvedContextError` and is not sent. This holds in every call the server handles and in
  `runAsSystem`; a script outside any call is its own user.
- A triples or terms read and a delete without a shape (`Shape.delete(ids)`) are refused without
  being sent: the server has no access rule for them, and answers 400.
- The server's `readQuery` checks a read under the access rule of its kind, read from the body
  before it is decoded: a select and a count under `select`, an ask under `ask`. A triples or terms
  read, a graph query and a write posted to it answer 400.
- `deleteQuery` and `/api/delete` refuse a delete with `keepIncoming: true` (400): only backend
  code, passing a live builder, may keep the links to a deleted node. So an app whose store is a
  `RemoteDataset` leaves its shape-graph writing to the host (`LINKED_GRAPH_WRITER=host`), since
  core's shape-sync cleanup sends that delete. Core's `syncShapes` (`LINKED_SHAPE_GRAPH=default`)
  sends it for every shape, so it cannot run through a `RemoteDataset`; nor can
  `LINKED_ONTOLOGY_GRAPH=default`, as the store has no `replaceDefaultGraphTerms`. The package graphs
  and a shared graph can: they go out as graph queries.
- **The user's token.** When the query is made while a signed-in user's HTTP request is being
  answered (the call context is `http`), the post asks the hook on
  `globalThis[Symbol.for('@_linked/auth:userTokenHeaders')]` (exported as
  `USER_TOKEN_HEADERS_HOOK`; `@_linked/auth`'s backend installs it) with the request and
  `{method: 'POST', url}` (the exact URL posted to). When it answers, the post also carries
  `x-linked-user-token: <the user's Solid-OIDC access token>` (exported as `USER_TOKEN_HEADER`) and
  `DPoP: <a proof for this one request>`, beside the bearer. auth answers for a session signed in
  through an issuer that gave a DPoP-bound JWT access token (webid.email does), while the token has
  more than 30 seconds left; other sessions, a system context (`runAsSystem`), an anonymous request
  and code outside any call send neither. A hook that throws or answers something else sends
  neither (one warning per process) and the query still goes. The token still decides which data
  the store reaches; the data server verifies the user's token and proof (`@_linked/auth`'s
  `verifySolidAccessToken`) and acts as that user. `forwardUserToken: false` (or the string
  `"false"`) turns it off. No other headers are sent.

  > **Warning: on by default.** Every query of a signed-in user's request sends that user's access
  > token to the data server at `url`. Each proof is for one method and URL and the server cannot
  > make new ones (the key stays with the app), but it learns who the user is. Point `url` only at
  > a server you trust with your users' identities (for a hosted app, the host's gateway). To send
  > none, set it off in the dataset's config:
  >
  > ```json
  > "config": { "url": "${DATA_SERVER_URL:-}", "token": "${DATA_SERVER_TOKEN:-}", "forwardUserToken": false }
  > ```
- A redirect is never followed (`redirect: 'manual'`): a 3xx answer is a `RemoteDatasetError`
  with its status, so the bearer and the user's token go to `url` only.
- Trailing slashes are trimmed from `url`. A `url` that is present but empty (an unset
  `${DATA_SERVER_URL:-}`) never falls back to the no-url form: `init()` and every method throw
  `RemoteDatasetUnreachableError` with `url: ''`.
- `init()` posts `{"args": []}` to `{url}/call/@_linked/server/ping`. A success is memoized; after
  a failure the next `init()` asks again. `LinkedStorage.setDefaultDataset` does not await
  `init()`, so a boot that must fail loudly awaits it itself before registering the store.
- `init()` resolves the ping body, which the store also keeps as the readonly `info`
  (`RemoteDatasetPingInfo`, frozen; `{}` when the body is not a JSON object; `undefined` before
  a successful ping and in the no-url form). The generic ping answers `{ok: true, supports}`; a
  gateway may add fields naming the dataset it serves (a host's may add `projectId`, `branchName`,
  `slot`, `dataset`, `forked`), so a boot can log where its data goes:

  ```ts
  const info = await store.init();
  console.log(`[storage] appData: RemoteDataset at ${store.url}` +
    (typeof info?.dataset === 'string' ? ` → dataset ${info.dataset}` : ''));
  ```
- Errors, each carrying `url` (the base), `status` (0 when no HTTP answer came back) and `code`
  and `detail` (the error body's `code` and `error`, when the server sent them). Messages name the
  url and the method, never the token. A write or commit whose answer did not arrive may have been
  carried out; only a read tells. `isOutcomeUnknown(err)` from `@_linked/core/utils/outcomeUnknown`
  says so for both forms, and a transaction's `state` is then `'unknown'`. When the server's own
  store gave it no clear answer, it answers 500 with the code `outcome-unknown` (exported as
  `OUTCOME_UNKNOWN`), which counts as unknown too.

  | Answer | Error |
  | --- | --- |
  | no HTTP answer, or one that breaks off before its body ends | `RemoteDatasetUnreachableError` (status 0) |
  | 401 or 403 | `RemoteDatasetUnauthorizedError` |
  | on `ping` only: 404, 501, 502, 503, 504, or a body that is not JSON | `RemoteDatasetUnreachableError` |
  | any other non-2xx, or a 200 whose body is empty or not JSON | `RemoteDatasetError` |

  `RemoteDatasetUnreachableError` and `RemoteDatasetUnauthorizedError` extend
  `RemoteDatasetError`, which extends `Error`; match them with `instanceof`.

### `ping`

`POST /call/@_linked/server/ping` (a `public` method of this package's generic provider) reads
nothing, changes nothing and answers `{ "ok": true, "supports": [] }`, or `"supports":
["transactions"]` when the server holds store transactions (below). A plain linked server has no
token concept; a host that serves the wire with tokens checks the token itself and answers 401
for a refused one.

### Store transactions

Core's store transactions (`LinkedStorage.begin()`, `LinkedStorage.transaction(fn)`) go through a
`RemoteDataset` and this server to the stores behind it:

```
POST /call/@_linked/server/beginTransaction  {"args": []}         → "<txId>"
POST /call/@_linked/server/commit            {"args": ["<txId>"]} → null
POST /call/@_linked/server/rollback          {"args": ["<txId>"]} → null
POST /call/@_linked/server/<x>Query          {"args": [<query.toJSON(), with "txId">]}
```

- **`RemoteDataset`** declares `'transactions'` in `supports` only after a `ping` that listed
  them (both forms), so a server that does not hold them is never sent a txId; until then core
  warns once per store and runs a transaction's queries directly. `beginTransaction()`,
  `commit(txId)` and `rollback(txId)` post to the methods of the same names, never sent twice
  (nor is any write, in either form).
- **The server** holds transactions only when every dataset `LinkedStorage` routes to declares
  `'transactions'` (`ping` says so). It answers a txId of its own and keeps a core `Transaction`
  for it, which opens a transaction in each store a query of it routes to (a second store gets
  its own, with core's warning). A query carrying the txId is checked against the store rules as
  if it were sent alone; a refused or failed one rolls the transaction back in every store. An
  idle transaction is rolled back after 30 seconds.
- **The caller.** A transaction needs a session (401 without one) and is bound to the session's
  user account; a backend-to-backend call with no request behind it is `system`. Anyone else's
  request with that txId is refused and leaves the transaction as it was.
- **Refusals** (`{error, code}`): 501 `transactions-unsupported`, 409 `transaction-unknown` (never
  begun, ended, failed or expired; a `rollback` of one resolves), 403 `transaction-not-yours`. A
  query with a txId sent to `/api/*`, and a graph query with one, are refused (400). Any refusal
  of a request that names the caller's own transaction (a body that does not decode included)
  rolls that transaction back. A store's own refusal is passed back as for any failed query.
- A forwarder of its own (a gateway) does the same: it lists `'transactions'` only when the store
  it forwards to does, and never runs a query that carries a txId outside its transaction.

### Who a query context is

A client can use `getQueryContext('user', Person)` without knowing who that is: the query names the context,
and the server fills it in. With `@_linked/auth` nothing has to be set up: it sets `user` (the person) and
`userAccount` for each request it knows the user of. Without it, one line in the app's `backend.ts`:

```ts
import { setQueryContext } from '@_linked/core/queries/QueryContext';
import { currentRequest } from '@_linked/server-utils/utils/CallContext';

setQueryContext('user', () => currentRequest()?.linkedAuth?.user ?? null, Person);
```

The function answers a node, its IRI, or `null` for nobody; it may be async. `linkedAuth` is what your own
middleware put on the request. It is asked once for each query that uses the name, by a client or by the
backend itself, before the access rules, which see the node.

- **Only two things answer a client:** a function set at boot, and what `setQueryContext` set during that
  request. A plain node set at boot does not: it is for queries outside requests, such as jobs. What is set
  during a request holds for that request only.
- **The frontend sets nothing.** After signing in or out it calls `setQueryContext('user', undefined)`: its
  live queries that use the name run again. Not `null`: that says the frontend knows it is nobody, and its
  queries are no longer sent.
- **It is no access rule.** A client can send another id in place of the name, and can use, and so learn,
  any node that answers. What a user may read or write belongs in the store's `withAccess` rules.
- Without a value a select answers `null`. A count, an ask and a write are refused with 409 and the code
  `query-context-unresolved` (exported as `CONTEXT_UNRESOLVED`), which `RemoteDataset` turns into core's
  `UnresolvedContextError`. It is the same answer for a name nobody has ever set. A transaction stays open.
- A function that fails is a 500. Its error is in the server's log only, as is that of a query a context was
  filled in for: the client is not told which node a name stands for, except by the data it may read.
- Call `setQueryContext` for all requests while the server boots, not in a module that a request loads first:
  there it would hold for that request only.

### Shape catalog per request

The generic query endpoints (`/call/@_linked/server/*Query` and `/api/*`) rebuild the client's
DSL-JSON with core's `fromJSON`. By default it decodes against the global shape registry. A
host that serves several shape sets at once (for example one per project branch) supplies a
`ShapeCatalog` (from `@_linked/core`) per request:

```typescript
import { setQueryCatalogResolver } from '@_linked/server/utils/queryPlane';

// query: the DSL-JSON the client sent. Read the request itself through getCallContext().
setQueryCatalogResolver(async (query) => catalogForThisRequest(query));
```

- The resolver is called once per request, before the query is decoded. `undefined` means the
  global registry. With no resolver set, behaviour is unchanged.
- The builder keeps the catalog it was decoded in, so the access check (`withAccess` rules) and
  the store lower the query against the same shapes. A shape the catalog does not hold answers
  `400 Invalid query`.
- A resolver that throws a `ServerCallError` answers with its status and message. Any other
  throw is logged and answers `500 {"error": "Shape catalog unavailable"}`.
- A live builder passed in by backend code already carries its catalog; the resolver is not
  called for it.
- `setQueryCatalogResolver(undefined)` removes the resolver. `resolveQueryCatalog(query)` and
  `toQueryBuilder(query, catalog)` are exported for hosts that serve the same wire on their own
  routes.

## API-only servers (`server.apiOnly`)

A backend that serves no frontend app (e.g. started with `linked start --api-only`) can set `apiOnly` in its server config:

```typescript
new LinkedServer({
  server: {
    apiOnly: true,
    //...
  },
});
```

With `apiOnly` the server skips page rendering. It installs no SPA catch-all, so a `GET` for a page that no route handles gets express's plain `404` instead of the app shell. The `/call/...` and `/api/...` routes and the routes that providers register work as usual.

## Host control channel (`/admin/*`)

A host that starts the app process controls it over HTTP routes on the app's own port. They exist only when the process was started with `APP_ADMIN_SECRET` in its environment; without it they answer 404. Every request carries the secret in the `x-app-admin-secret` header (401 otherwise).

| Route | Answer |
|---|---|
| `GET /admin/health` | 200 `{status: 'ok'}` once the server listens (the boot ontology sync, shape check and shape sync have finished by then) |
| `POST /admin/restart` | 202, then the process exits; the host starts it again |
| `POST /admin/graph-registry-changed` | body `{dataset}`: the host changed that dataset's named graphs; the process drops its cached graph registry and answers 200 `{invalidated: dataset}`; 400 without a dataset name |
| `GET /admin/routes` | 200 `{datasets: [{store, id?, default, routes, defaultGraphShapes}], graphTargets, graphTargetEnv, graphWriter}`: the effective graph routes, graph targets and graph writer (see below) |
| `POST /admin/graph-content` | body `{packages?, reload?}`: 200 `{graphTargets, packages: [{name, shapes?, ontology?}], appGraph?, withoutTurtle, unreadable, reloaded}`, what the syncs would write, writing nothing, after reloading the packages named in `reload` (see [Graph writer and graph content](#graph-writer-and-graph-content)); 400 `{error}` for a malformed body or a package it may not reload; 409 `{error}` when a graph target is not `package`; 500 `{error}` when it fails or times out |

`GET /admin/routes` reports the graph routes the process runs with, as core's routing holds them once the app's storage file (`linked.backend.storage`) has run. Routes are written only there (`LinkedStorage.setDatasetForShapes(dataset, shapes, {graph})`); the app never pushes them anywhere, and this route lets a host check what actually runs. One entry per dataset the router knows, the default dataset first, then in the order they were pinned:

- `store`: the store's class name (`FusekiStore`, `RemoteDataset`, …), and `id` when the store has one. The server does not see the storage config's aliases, so these and `default` tell the datasets apart.
- `default`: whether it is the default dataset (the one for every shape without a pin).
- `routes`: `{<shape IRI>: <graph IRI>}` as registered. A sub-shape without a route of its own is written to its nearest routed super-shape's graph and is not listed.
- `defaultGraphShapes`: the registered shapes that resolve to this dataset and are written to its default graph (no route of their own, no routed super-shape), sorted.

`graphWriter` is `LINKED_GRAPH_WRITER` (`app` or `host`; see [Graph writer and graph content](#graph-writer-and-graph-content)). `graphTargets` is the process's one graph-target setting, `{ontologyGraph, shapeGraph}` (`package`, `default` or a shared graph IRI each; see [Ontology and shape graphs](#ontology-and-shape-graphs)): where the boot syncs write, for every dataset. `graphTargetEnv` holds `LINKED_ONTOLOGY_GRAPH` / `LINKED_SHAPE_GRAPH` as the process has them (unset ones left out), so a host can tell where the setting came from.

```json
{"datasets": [{"store": "FusekiStore", "default": true,
  "routes": {"https://example.org/shape/Article": "https://example.org/data/graph/articles"},
  "defaultGraphShapes": ["https://example.org/shape/Person"]}],
 "graphTargets": {"ontologyGraph": "package", "shapeGraph": "package"},
 "graphTargetEnv": {}}
```

Side effects to expect:

- **A reload briefly disposes the package's providers.** Reloading a package (on HMR, or for `graph-content`'s `reload`) runs `dispose()` on its providers and constructs new ones; a request to that package's routes or methods that arrives in between can fail. Reloads run one at a time; one that takes longer than `LINKED_SOURCE_RELOAD_TIMEOUT_MS` (default 60000) rejects and releases the queue.
- **A restart drops in-flight requests.** `POST /admin/restart` exits the process 50 ms after answering.
- The channel listens on the app's public port, like every other route; only the secret protects it.

### Graph writer and graph content

`LINKED_GRAPH_WRITER` says who writes the app's shape and ontology graphs: `app` (the default) or
`host`. Any other value stops the boot, naming the variable. Under `host` (a host app that
writes them) the app writes no shape or ontology graph: the boot registers the ontologies,
loads the class hierarchy and runs the shape check but syncs nothing (it logs one line saying the
host writes the graphs). Under `app` the boot syncs them (see [Ontology sync and the shape
check](#ontology-sync-and-the-shape-check) and [Shape graphs](#shape-graphs)) unless `linked.app.json`
sets `syncShapesOnBoot: false`.

The host reads the graphs from `POST /admin/graph-content`, body `{packages?: string[], reload?:
string[]}`. `reload` names packages whose source the host changed; each must be a valid npm
package name and the app itself or one of its direct dependencies (its `linked.unpublishedPackages`
among them), never an `@_linked/*` package. In dev their modules are invalidated in Vite and their
backends reloaded first, then the ontologies are registered again and the shape check runs, so a
shape file written a moment ago is in the answer; a built app reloads nothing. `reloaded` lists the
packages actually reloaded. `packages` limits the answer; without it every registered package with
shapes or ontology data is answered. It writes nothing. Requests run one at a time, as the system;
one that takes longer than `LINKED_SHAPE_SYNC_TIMEOUT_MS` (default 120000) fails with 500 and
releases the queue. It answers:

```json
{"graphTargets": {"ontologyGraph": "package", "shapeGraph": "package"},
 "packages": [{"name": "@acme/music",
   "shapes": {"graph": "https://linked.cm/pkg/acme-music/graph/shapes", "mediaType": "text/turtle",
     "text": "@prefix …", "hash": "…", "sources": ["data/shapes.ttl"]},
   "ontology": {"graph": "https://linked.cm/pkg/acme-music/graph/ontology",
     "mediaType": "application/n-triples", "text": "<…> <…> <…> .\n", "hash": "…",
     "sources": ["data/music.ttl"]}}],
 "appGraph": {"graph": "https://acme.example/data/graph/shapes", "mediaType": "text/turtle",
   "text": "…", "hash": "…", "sources": []},
 "withoutTurtle": [], "unreadable": [], "reloaded": []}
```

Each `text` and `hash` is exactly what the `package`-mode sync writes and records as the graph's
`core:contentHash` (a shape graph: its Turtle and `shapeGraphHash`; an ontology graph: the
N-Triples of the package's data files and `ontologyGraphHash` of their raw texts, so the host must
not hash the text itself), and `sources` the record's `dcterms:source`. A package's shape Turtle
comes from where the shape sync takes it: an installed package without `shapes.ttl` has no `shapes`
here either and is listed in `withoutTurtle`. `unreadable` lists packages whose ontology data could
not be read. `appGraph` is `null` when the app has no single-owner shapes (drop the graph) and left
out without `DATA_ROOT`. The route answers 409 unless both `LINKED_ONTOLOGY_GRAPH` and
`LINKED_SHAPE_GRAPH` are `package`.

### Ontology sync and the shape check

Before its shape sync at boot, the server:

1. **Registers the installed packages' ontologies** (core `registerInstalledOntologies`): it imports `lib/esm/ontologies/index.js` of every linked package it discovered in the app's dependency tree, so a package the app only deep-imports shape files from (`@_linked/schema/shapes/Person`) is synced and checked too, and of every workspace package of the app (`linkedPackage: true` under its `workspaces`), which no package may import (e.g. a host app clone's `packages/<slug>-ont`). In dev, a package without a built `lib/` registers from `src/ontologies/index.ts` through Vite's `ssrLoadModule`; a built app skips it. An index that fails is logged and the rest go on.
2. **Syncs the ontologies** (core `syncOntologiesRouted`): every registered package's ontology data is written into each dataset the storage routing needs it in (see [Which datasets the syncs write to](#which-datasets-the-syncs-write-to)), where `LINKED_ONTOLOGY_GRAPH` says (one graph per package by default; see [Ontology and shape graphs](#ontology-and-shape-graphs)), so the store's RDFS view infers the class hierarchy. The log line names a shared graph or the default graph when the sync wrote there. A package whose stored hash matches is skipped, so an unchanged sync writes nothing. The log line names the packages written and skipped (a package whose data cannot be read is skipped with core's warning). Sync nodes of packages no longer registered are pruned only with `LINKED_SYNC_SHAPES_PRUNE_ORPHANS=true`, the shape sync's orphan policy.
3. **Checks the shapes** against that hierarchy (core `checkShapeHierarchy`, with every package's `dependencies` and `peerDependencies`). A running app is never stopped by it: each finding is logged, with a count by severity.

The ontology sync and the shape sync have one switch: both run when the app writes its own graphs (`LINKED_GRAPH_WRITER` unset or `app`; see [Graph writer and graph content](#graph-writer-and-graph-content)) and the app's `linked.app.json` does not set `syncShapesOnBoot: false`. With the sync off the boot still registers the packages' ontologies and runs the shape check, and `POST /admin/graph-content` with `reload` registers and checks again. The in-memory class hierarchy (core `loadOntologyHierarchy`) is loaded at boot either way. A failed ontology sync at boot is logged and the boot goes on.

### Shape graphs

After the ontology sync and the shape check, at boot, the server syncs the registered shapes with core's `syncShapeGraphsRouted`, into each dataset the storage routing needs them in (see [Which datasets the syncs write to](#which-datasets-the-syncs-write-to)). This section describes the default, `LINKED_SHAPE_GRAPH=package`; with a shared graph IRI every package's shapes and the app's generated ones go into that one graph (`graphs` lists it, `appGraph.graph` is it), and with `default` the shapes go into the default graph (`defaultGraph` counts the writes). See [Ontology and shape graphs](#ontology-and-shape-graphs).

- **One graph per package.** Each package's shapes go in `{package IRI}/graph/shapes`, with a `ShapesGraph` record in the graph registry (never a hierarchy source). A graph whose stored content hash matches is not written, so an unchanged sync writes nothing; a changed one is replaced whole.
- **Where the Turtle comes from.** An installed package's built `lib/esm/data/shapes.ttl`, which `linked build` writes. An installed package without that file gets no shape graph: nothing is generated for it (a package with no shapes has none). The app's own packages (the app and its workspace packages) are generated in process: in dev through Vite's `ssrLoadModule` (core's `packageShapesTurtle` on the core the source shapes registered on, the same bytes `linked build` writes); in a built app from their `lib/esm/data/shapes.ttl` when they have one.
- **The app's own shape graph.** The single-owner shapes core generates from `contains` properties go in `{DATA_ROOT}/graph/shapes`, regenerated each sync (hash-skipped like the rest). Without `DATA_ROOT` there is none.
- **Earlier syncs.** Shapes an earlier server wrote into the default graph are removed there once their package's graph holds them. A store without graph queries gets that default-graph sync instead.
- **Orphans.** With `LINKED_SYNC_SHAPES_PRUNE_ORPHANS=true` the shape graphs of packages no longer registered are dropped (never the app's own graph); core prunes only when every registered package has Turtle, so a package without `shapes.ttl` skips the pruning with a warning.

The boot logs one line, for example:

```
[LinkedServer] shape graph sync: written @acme/shop; skipped @_linked/schema; app graph written; graphs written https://linked.cm/pkg/acme-shop/graph/shapes, https://acme.example/data/graph/shapes; no shapes.ttl (no shape graph): @acme/legacy
```

The sync runs under the switch of [Ontology sync and the shape check](#ontology-sync-and-the-shape-check): the app writes its own graphs and `syncShapesOnBoot` is not `false`. Its report, `{written, skipped, pruned, graphs, appGraph: {graph, status}, withoutTurtle, cleaned, target}` (plus `defaultGraph`, the default-graph sync's writes, under `LINKED_SHAPE_GRAPH=default` or on a store without graph queries), is what the log line shows. `target` is the process's `shapeGraph` setting (see [Ontology and shape graphs](#ontology-and-shape-graphs)); with `fallback` set the store had no graph queries and the shapes went into the default graph instead. In a shared graph the rebuild covers the packages with Turtle: a package without it is left out (and logged), where the package mode keeps its old graph.

### Which datasets the syncs write to

The boot syncs follow the app's storage routing (`linked.backend.storage`), through core's
`@_linked/core/shapes/syncTargets` (its README's "Which datasets the syncs write to" has the rule):

- a package's **shape graph** goes to every dataset one of its shapes routes to, and to the
  dataset(s) the `sh:NodeShape` / `sh:PropertyShape` shapes route to;
- a package's **ontology graph** goes to every dataset one of its shapes routes to, wherever a
  shape targeting one of its classes routes, and to the dataset(s) of the ontology term shapes
  (`rdfs:Class`, `owl:Class`, `rdf:Property`, …), so the hierarchy is where the instances are;
- the app's **own shape graph** goes to every dataset a shape it constrains routes to (the shapes
  declaring `contains` properties and their sub-shapes), and those of the shape shapes.

An app without pins writes everything into its default dataset. With pins the boot logs
one line naming the datasets per graph kind, for example:

```
[LinkedServer] The boot syncs follow the routing: shape graphs → FusekiStore "app" (every package), FusekiStore "music" (@acme/music); app shape graph → FusekiStore "app"; ontology graphs → FusekiStore "app" (every package), FusekiStore "music" (@acme/music, @_linked/schema).
```

Each sync then logs one line per dataset (` in FusekiStore "music"`), and its report adds
`datasets` (each dataset's own report). When a pin moves, a package graph routing no longer sends
to the **default** dataset is dropped there (`prunedGraphs`, one log line each); one left in
another dataset stays and is reported (`leftovers`, one warning), since a store several apps share
may hold another app's copy. A dataset that cannot be read or written fails alone: the others are
synced, then the sync fails naming it (the boot logs a warning and goes on).

## Provider lifecycle and HMR

Every provider — generic (`BackendProvider`) or shape-scoped (`ShapeProvider`) — has a lifecycle the framework drives:

1. **Construction** — `LincdServer.indexPackageBackendProviders(pkg)` loads the package's `./backend` entry, finds every exported provider class, calls `new providerClass(server, lincdServer)` for each. The entry is resolved from the directory where the package is actually installed — including a copy nested in another package's `node_modules` — through its `exports` map (`./backend`, or a `./*` pattern, with the `import`/`node`/`default` conditions), and imported by file URL. A package whose exports map to no existing file has no backend and is skipped quietly; a backend file that exists but fails to load is logged as an error naming the package and the file. If a linked package is installed more than once, only the copy the app itself resolves is loaded, with a warning to run `npm dedupe`.
2. **Boot hooks** — `setupBeforeControllers()`, `setupBeforeCatchAllControllers()`, `setupAfterControllers()` run in that order during server startup.
3. **Per-request** — `initRequest(req, res)` then `supplyDataForRequest(req, res, data)` on every incoming request.
4. **Dispose** — `dispose()` runs when the provider is being torn down. In dev mode this happens on HMR (a watched source file in the same package changed) and on graceful shutdown. In production it only runs on shutdown.

The dispose step is what makes hot-reload safe. Without it, anything the constructor or boot hooks registered — Express routes, middleware, listeners, timers, global-singleton mutations — would accumulate every time the source file changed. The framework calls `dispose()` on the OLD provider before replacing it with a freshly-instantiated one.

### When a provider throws, and refusing to start

A provider that throws is isolated: a failing constructor, a backend module that throws when it loads, or a boot hook that throws or rejects is logged with the package and hook name (`[linked] <pkg> <hook> failed: …`), and the rest of the app still starts without it. Per-request hooks (`initRequest`, `supplyDataForRequest`) are isolated the same way — the request is served with the other providers' data.

Sometimes a provider must not let the app serve at all — auth with no signing secret in production, say, where serving anyway looks healthy and fails every sign-in. For that, throw an error with an **own property `fatal` set to `true`**:

```ts
// No dependency on @_linked/server needed:
throw Object.assign(new Error('JWT_SECRET is not set'), {fatal: true});

// or, with the helper:
import {FatalStartupError} from '@_linked/server/utils/fatalError';
throw new FatalStartupError('JWT_SECRET is not set');
```

Thrown while the server boots — from a provider constructor, a backend module's top level, or `setupBeforeControllers` / `setupBeforeCatchAllControllers` / `setupAfterControllers` — it is logged as `[linked] <pkg> <hook>: fatal error, refusing to start: <message>`, `start()` (and `initOnly()`) rejects with it before the server listens, and the process exits with code 1. The exit code is set immediately; because a rejected `start()` alone does not end a process that still has a Vite dev server, a store connection or a timer open, the server also calls `process.exit(1)` a second later (an embedder can override `exitAfterFatalStartupError`). `isFatalError(err)` checks the contract.

Thrown after boot — from a per-request hook, a backend loaded lazily by a later `/call`, or an HMR reload — the error is logged as fatal (`… fatal error after start, server keeps running: …`) and contained like any other: one provider does not take down a server that is already serving. A provider that must refuse should therefore decide at construction or in a boot hook.

### When to implement `dispose()`

Implement `dispose()` when your provider does any of the following at construction or boot:

- Registers Express routes (`this.server.get/post/...`) or middleware (`this.server.use(...)`).
- Holds `setInterval` / `setTimeout` handles.
- Subscribes to event listeners (LINCD events like `onAccountWillBeRemoved`, or any `EventEmitter`-style API).
- Mutates a global singleton (e.g. `LinkedStorage.setDefaultDataset(...)`, `Auth.userType = ...`).
- Opens long-lived connections (DB pools, WebSockets) that the framework can't close on its own.

If your provider only exports class definitions or implements stateless RPC methods, you don't need to override `dispose()` — the base class's no-op is correct.

### Route tracking helpers

`BackendProvider` ships two protected helpers to make route disposal one line:

```typescript
protected registerRoute(
  method: 'get' | 'post' | 'put' | 'delete' | 'patch' | 'use',
  path: string,
  handler: express.RequestHandler,
): void;

protected disposeRoutes(): void;
```

`registerRoute()` does the underlying `this.server.<method>(path, handler)` call AND pushes the entry onto `this.trackedRoutes`. `disposeRoutes()` walks `this.server._router.stack` and splices out every layer the provider registered.

For middleware (`method === 'use'`), pass `'/'` as the path to mount globally. Specific mount paths are also supported.

### Examples

**A route-registering provider:**

```typescript
export default class MyProvider extends BackendProvider {
  setupBeforeControllers() {
    this.registerRoute('get', '/api/things', async (_req, res) => {
      res.json({things: await Thing.getAll()});
    });
    this.registerRoute('post', '/api/things', async (req, res) => {
      const t = await Thing.create(req.body);
      res.json(t);
    });
  }

  async dispose() {
    this.disposeRoutes();
  }
}
```

**A stateful provider with a timer and a listener:**

```typescript
export default class CacheProvider extends BackendProvider {
  private refreshTimer?: NodeJS.Timeout;
  private invalidationListener?: (id: string) => void;
  private cache = new Map<string, any>();

  constructor(s: any, ls: any) {
    super(s, ls);
    this.refreshTimer = setInterval(() => this.refresh(), 60_000);
    this.invalidationListener = (id) => this.cache.delete(id);
    someEvents.on('thing-changed', this.invalidationListener);
  }

  async dispose() {
    if (this.refreshTimer) clearInterval(this.refreshTimer);
    if (this.invalidationListener) {
      someEvents.off('thing-changed', this.invalidationListener);
    }
    this.cache.clear();
  }

  async refresh() { /* ... */ }
}
```

**A provider that mutates a global singleton:**

Such singletons (e.g. `LinkedStorage.setDefaultDataset`) often hold live connections that survive HMR by design — recreating them every reload would tear down working DB handles. Do NOT undo the mutation in `dispose()`; document that this part of the provider only updates on full restart (the `r<enter>` shortcut in `linked start`).

> **Note on disposal time:** if your `dispose()` takes longer than ~5 seconds it will be abandoned with a warning so HMR doesn't stall the dev loop. In-flight requests held by the old provider keep running on the old code; new requests hit the new instance.

## Shapes

This section will be a brief overview of the shapes that are included in this package, along with example usage of each
shape.

### Resizing images

`GET /resized/*` serves a resized copy of an image the app stores, generating and caching it on first request. It is
registered **before** the `apiOnly` guard, so it is available on an API-only server too.

Two forms:

```
GET /resized/<key>?w=200          # a key in the uploads store
GET /resized/x?src=<url>&h=100    # a public URL of a file in the uploads store
```

`w` and `h` are both optional but at least one is needed; with neither, the request redirects to the original under
`/uploads`. Pass one to scale by that dimension, or both to fit the exact box.

**Only images the app already stores can be resized.** A `src` that does not resolve to a key in the file store is
refused with `400 Unsupported image source`, and a key the store does not hold gives `404`. The route makes no
outbound HTTP request of its own: it reads the bytes through `LinkedFileStorage`. This matters — `src` used to be
fetched as given, which made the route an open proxy into its own network, and the result was written to the public
store and handed back as a URL.

#### Where the derivatives go

Resized images are written under a `resized/` prefix beside the original, through a file store of their own:

```ts
import { LinkedFileStorage } from '@_linked/core/utils/LinkedFileStorage';
import { resizedImagesPurpose } from '@_linked/server/utils/resizedImagesPurpose';
import { LocalFileStore } from '@_linked/server/shapes/filestores/LocalFileStore';

// keep the originals wherever they are, but cache derivatives on the local disk
LinkedFileStorage.setStore(resizedImagesPurpose, new LocalFileStore('resize-cache'));
```

Configure nothing and it resolves to the default store, alongside the uploads — which is what the route did before
the purpose existed.

It is worth deciding rather than inheriting. A local disk cache is free and fast, but it is per-instance and goes
with the container: behind PM2 multicore or several replicas each instance resizes its own copies, and every deploy
starts cold. A cache in object storage is shared, survives deploys and can sit behind a CDN, at the cost of a PUT per
derivative. Either is reasonable; they suit different deployments.

The distinction is not only about where the bytes land. Uploads are originals and have to be kept; derivatives are
reproducible from them, so they can be cleared, rebuilt or expired on their own schedule without touching user data.


### LocalFileStore

An `IFileStore` that stores files in a local directory. Its usage follows the general pattern of other file stores in
LINCD:

- Define all storage locations when the server or application starts up
- Access methods of the file store through the `LinkedFileStorage` class
  - e.g. `LinkedFileStorage.saveFile("path/to/save-file.as", fileBuffer)`

It's important to note that this file store is not suitable for frontend usage - it's intended to be used in an
environment that has access to the [`fs` module](https://nodejs.org/api/fs.html).

```ts
import { LinkedFileStorage } from '@_linked/core/utils/LinkedFileStorage';
import { LocalFileStore } from '@_linked/server/shapes/filestores/LocalFileStore';
import path from 'path';

// the second argument is the base folder on disk; it defaults to the server's
// upload folder (`./data/uploads`, relative to the working directory)
const pathToStore = path.join(process.cwd(), 'my-file-store');
const store = new LocalFileStore('my-file-store', pathToStore);
LinkedFileStorage.setDefaultStore(store);
```

`accessURL` comes from `SITE_ROOT`, and every path you pass to `saveFile`, `getFile`, `fileExists`, `deleteFile` and
`statFile` is relative to that base folder. Note that the URL `saveFile` returns is only meaningful when the base folder
is the server's own upload folder — that is the only folder the server serves.

Registering stores per purpose (`LinkedFileStorage.setStore`, `getStore`, `registerPurpose`) is core's concern — see
[`@_linked/core`](https://github.com/linked-fw/core), `utils/LinkedFileStorage` and `interfaces/IFileStore`. This
package declares one purpose of its own, for the image resize cache — see [Resizing images](#resizing-images).

#### Saving files

`saveFile` takes core's `SaveFileOptions` as its third argument:

```ts
await store.saveFile('report.pdf', fileBuffer, {
  mimeType: 'application/pdf',
  preventDuplicates: true,
});
```

A local file has no headers to attach, so three of the options affect local storage:

- `mimeType` — used to add a missing file extension.
- `preventDuplicates` — see below.
- `preservePath` — stores an already-generated relative object key exactly as supplied.
- `cacheControl` and `metadata` are accepted (so the same call works against an S3-backed store) and ignored.

The old positional form still works: a plain string third argument is read as the mime type, with `preventDuplicates`
following it.

```ts
await store.saveFile('report.pdf', fileBuffer, 'application/pdf', true);
```

##### Preserve generated object keys exactly

Release manifests and generated bundles refer to exact object keys. Set `preservePath: true` when those keys must not
be sanitised, lowercased, or renamed:

```ts
await store.saveFile(
  'releases/1.2.3/public/images/logo@2x.png',
  fileBuffer,
  { preservePath: true, preventDuplicates: false }
);
```

Preserved paths must be safe relative POSIX paths. Absolute paths, Windows paths, backslashes, empty segments, `.` and
`..` segments, and paths that change under normalisation are rejected. This prevents an exact-key save from escaping
the store's configured root.

Without `preservePath`, ordinary upload behaviour remains unchanged: unsafe filename characters are replaced with a
dash and a missing extension is added from `mimeType`.

##### Ordinary keys retain safe characters and case

Characters that are unsafe in a file name are still replaced with a dash, and a missing extension is still added from
`mimeType`, but the **case of the name is preserved**. A build asset named `main-hwqwrAvA.css` is stored under exactly
that name. (Lowercasing belongs to HTTP upload handling, where a browser hands over whatever the user's filesystem had —
`getUploadTarget`/`uploadSingleFileFromFormData` in `@_linked/server-utils` still do it there, before a store is ever
called.)

##### Getting the stored key back: `saveFileWithPath`

`saveFile` returns a URL, but `statFile`, `getFile`, `fileExists` and `deleteFile` take a *key*. `saveFileWithPath`
returns both, so verify-after-upload never has to guess a name back out of a URL:

```ts
const { storedPath, publicURL } = await store.saveFileWithPath(
  'main-hwqwrAvA.css',
  fileBuffer,
  { mimeType: 'text/css', preventDuplicates: false }
);

const stat = await store.statFile(storedPath); // always resolves
```

With `preservePath: true`, `storedPath` equals the validated relative path exactly. Without it,
`preventDuplicates: false` keeps the path verbatim only when it needs no sanitising and already has an extension. With
`preventDuplicates` left unspecified the random suffix is added and `storedPath` is the only place the resulting name
is reported.

##### LocalFileStore suffixes by default

`preventDuplicates` left unspecified means `true` **here**. A second save of the same name does **not** overwrite the
first: the store appends a random suffix, so `report.pdf` becomes `report_a1b2c3.pdf`. Only an explicit `false`
overwrites.

Core supplies no default of its own — an unspecified `preventDuplicates` reaches the store as `undefined` and each store
decides. Do not assume this store's choice holds elsewhere: `S3FileStore` in `@_linked/s3` overwrites by default.

#### Reading file metadata

`statFile(filePath)` returns `{size, sha256}` for a stored file, or `null` when it does not exist (or is not a regular
file). The `sha256` is a hex digest computed from the file's bytes on demand, so a caller can verify an upload it just
made:

```ts
const stat = await store.statFile('report.pdf');
if (stat === null) throw new Error('upload went missing');
if (stat.sha256 !== expectedSha256) throw new Error('content mismatch');
```

`statFile` is optional on `IFileStore`, so a caller holding an `IFileStore` rather than a `LocalFileStore` must check
that it exists before calling it.

## TODO

- [ ] Add tests
- [ ] Refactor `NodeFileStore` to `LocalQuadStore` as to not confuse FileStores with QuadStores

## Shared state and error brands

A module of this package can be evaluated twice in one process (Vite's SSR runner and Node under
`linked start`). The settings `LinkedServer` applies from config — `server.rawQueries`,
`server.rpcExposure` — and the host's `setQueryCatalogResolver` are kept on `globalThis` with
`sharedState` from `@_linked/core`, so a second copy never falls back to its default. The process
setup (the cookie-jar `fetch`, the `process` error listeners) runs once per process. The error
classes `RemoteDatasetError`, `RemoteDatasetUnreachableError`, `RemoteDatasetUnauthorizedError` and
`FatalStartupError` are branded: match them with `isLinkedError(err, RemoteDatasetUnreachableError)`
from `@_linked/core`, not `instanceof`. See
[shared state and error brands](https://github.com/linked-fw/cli/blob/main/docs/architecture/shared-state-and-error-brands.md).
