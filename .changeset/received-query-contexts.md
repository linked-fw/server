---
'@_linked/server': minor
---

A client can use a query context that only the server knows, such as who is signed in: `getQueryContext('user', Person)` (needs `@_linked/core` `^5.6.0`). The query names it, and the server fills it in on `/call` and `/api/*`, before the access rules are checked. `@_linked/auth` sets `user` and `userAccount` for each request already; without it, one line in `backend.ts`:

```ts
setQueryContext('user', () => currentRequest()?.linkedAuth?.user ?? null, Person);
```

- Only a function set at boot answers a client, or what was set during that request. A plain node set at boot does not.
- Without a value a select answers `null`; a count, an ask and a write are refused with 409 `query-context-unresolved` (`CONTEXT_UNRESOLVED`). This was a 400 for every query context.
- `RemoteDataset` sends the names of contexts that its process never set, or set to `undefined`. It did not send such a query, and still does not for one that is `null`: nobody. A frontend that sets nothing calls `setQueryContext('user', undefined)` after signing in or out, so that its live queries run again. A backend with a `url` sends them only with the user's token: without it the data server would answer for the backend's own account.
- **Changed:** `setQueryContext` during a request holds for that request only, and a request does not see a plain node that was set outside it. Both were shared by all requests. Give a value that all requests use as a function.
- `/api/*` sends the `code` of a refusal beside its `error`.
