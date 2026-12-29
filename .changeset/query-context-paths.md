---
'@_linked/server': minor
---

`RemoteDataset` sends paths of a query context, of any length, with `@_linked/core` 5.5 (`^5.5.0`):

```ts
const user = getQueryContext('user', Person);
Person.select((p) => p.name).where((p) => p.hobby.equals(user.bestFriend.hobby));
```

Such a query was refused before it was sent. Now the caller's node is filled in and the server reads the path in the query itself, under the access rules of every shape on it. The node has to be an instance of the stated shape in the store the query goes to, else it has no value.
