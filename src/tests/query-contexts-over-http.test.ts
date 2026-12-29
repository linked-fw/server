import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import express from 'express';
import type { AddressInfo } from 'net';
import oxigraph from 'oxigraph';
import { Expr } from '@_linked/core';
import { Shape } from '@_linked/core/shapes/Shape';
import { literalProperty, objectProperty } from '@_linked/core/shapes/SHACL';
import { linkedPackage } from '@_linked/core/utils/Package';
import { LinkedStorage } from '@_linked/core/utils/LinkedStorage';
import { InMemoryDataset } from '@_linked/core/memory/InMemoryDataset';
import { SparqlDataset } from '@_linked/core/sparql/SparqlDataset';
import { getQueryContext, setQueryContext, UnresolvedContextError } from '@_linked/core/queries/QueryContext';
import { inTransaction } from '@_linked/core/queries/transactionQuery';
import { currentRequest, runAsSystem, runInHttpContext } from '@_linked/server-utils/utils/CallContext';
import { withAccess } from '@_linked/server-utils/utils/QueryAccess';
import { enterRequestContext, LinkedServer, registerCallRoutes } from '../shapes/LinkedServer.js';
import LincdServerBackendProvider from '../backend.js';
import { LincdAPI } from '../shapes/LincdAPI.js';
import { createJsonBodyParser } from '../utils/jsonBodyParser.js';
import { RemoteDataset, USER_TOKEN_HEADERS_HOOK } from '../shapes/quadstores/RemoteDataset.js';

// Query contexts over a real local HTTP server. Client and server share one process here, and with it what
// is set outside a request. The function of `me` answers for the running request. A client uses `mine`,
// which only the server sets, in each request.

const { linkedShape } = linkedPackage('query-contexts-over-http-test');
const NS = 'http://example.org/query-contexts-over-http/';
const [ANN, BEN, CAT] = ['ann', 'ben', 'cat'].map((name) => NS + name);

@linkedShape({ name: 'QchSecret' })
class Secret extends Shape {
  static targetClass = { id: NS + 'Secret' };
  @literalProperty({ path: { id: NS + 'token' }, maxCount: 1 })
  get token(): string {
    return '';
  }
}

@linkedShape({ name: 'QchPerson' })
class Person extends Shape {
  static targetClass = { id: NS + 'Person' };
  @literalProperty({ path: { id: NS + 'name' }, maxCount: 1 })
  get name(): string {
    return '';
  }
  @literalProperty({ path: { id: NS + 'hobby' }, maxCount: 1 })
  get hobby(): string {
    return '';
  }
  @objectProperty({ path: { id: NS + 'friend' }, shape: Person })
  get friends(): Person[] {
    return null as any;
  }
  @objectProperty({ path: { id: NS + 'secret' }, shape: Secret, maxCount: 1 })
  get secret(): Secret {
    return null as any;
  }
}
const P = Person as any;
const me = getQueryContext('qchUser', Person) as any;
const mine = getQueryContext('qchAuth', Person) as any;

class OxigraphDataset extends SparqlDataset {
  store = new oxigraph.Store();
  ran: string[] = [];
  failure?: (sparql: string) => Error;
  protected async executeSparqlSelect(sparql: string): Promise<any> {
    this.ran.push(sparql);
    if (this.failure) throw this.failure(sparql);
    return JSON.parse(this.store.query(sparql, { results_format: 'json' }) as unknown as string);
  }
  protected async executeSparqlUpdate(sparql: string): Promise<void> {
    this.ran.push(sparql);
    if (this.failure) throw this.failure(sparql);
    this.store.update(sparql);
  }
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const account = (request: any) => request.linkedAuth?.userAccount;

let base: string;
/** Code a backend runs in a request, by the name in its path. */
const inRequest: Record<string, (query: any) => Promise<unknown>> = {};
let server: any;
let store: OxigraphDataset;
/** What the app says who the user of a request is. */
let whoIs: jest.Mock<(request: any) => any>;

beforeAll(async () => {
  // Boot connects the contexts of a request before anything else; the rest of it is not needed here.
  const stop = new Error('stop');
  const boot = (LinkedServer.prototype as any).startBoot;
  await expect(boot.call({ initPackage: () => { throw stop; } })).rejects.toBe(stop);
  const linkedServer: any = Object.create(LinkedServer.prototype);
  linkedServer.genericProviders = new Map();
  linkedServer.shapeProviders = new Map();
  linkedServer.providerIndexing = new Map();
  linkedServer.initRequest = async () => {};
  linkedServer.genericProviders.set('@_linked/server', new LincdServerBackendProvider({}, linkedServer));
  linkedServer.api = new LincdAPI({ id: 'http://example.org/api' });
  const app = express();
  app.use(createJsonBodyParser());
  app.use(enterRequestContext);
  // stands in for the auth provider: a bearer names the user
  app.use((req: any, _res, next) => {
    // or the token of the user that a backend sends along
    const user = req.headers['x-linked-user-token'] ?? /^Bearer (.+)$/.exec(String(req.headers.authorization ?? ''))?.[1];
    if (user) {
      req.linkedAuth = { userAccount: { id: NS + user } };
      // and does what `@_linked/auth` does for a request it knows the user of
      setQueryContext('qchAuth', req.linkedAuth.userAccount, Person);
    }
    next();
  });
  registerCallRoutes(app, linkedServer);
  // the app's own code in a request, with what `inRequest` holds for this path
  app.get('/own/:name', (req, res, next) => {
    runInHttpContext(req, res, async () => res.json(await inRequest[req.params.name](req.query))).catch(next);
  });
  server = await new Promise<any>((resolve) => {
    const srv = app.listen(0, () => resolve(srv));
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

beforeEach(() => {
  store = new OxigraphDataset({} as any);
  store.store.update(`PREFIX ex: <${NS}> INSERT DATA {
    ex:ann a ex:Person ; ex:name "Ann" ; ex:hobby "chess" ; ex:friend ex:ben ; ex:secret ex:s1 .
    ex:ben a ex:Person ; ex:name "Ben" ; ex:hobby "golf" ; ex:friend ex:cat .
    ex:cat a ex:Person ; ex:name "Cat" ; ex:hobby "chess" ; ex:friend ex:ann .
    ex:s1 a ex:Secret ; ex:token "t1" }`);
  LinkedStorage.setDefaultDataset(store as any);
  whoIs = jest.fn(account);
  setQueryContext('qchUser', () => { const request = currentRequest(); return request && whoIs(request); }, Person);
  for (const level of ['warn', 'error'] as const) jest.spyOn(console, level).mockImplementation(() => {});
});

afterEach(() => {
  setQueryContext('qchUser', undefined);
  LinkedStorage.unsetDatasetForShape(Secret);
  jest.restoreAllMocks();
});

const methodOf = (json: any) => ({ create: 'create', update: 'update', delete: 'delete' })[json.op as string] ?? 'read';
async function post(query: any, user?: string, route: 'call' | 'api' = 'call'): Promise<[number, any]> {
  const json = typeof query.toJSON === 'function' ? query.toJSON() : query;
  const method = methodOf(json);
  const path = route === 'call' ? `/call/@_linked/server/${method}Query` : `/api/${method === 'read' ? 'select' : method}`;
  const res = await fetch(base + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(user ? { Authorization: `Bearer ${user}` } : {}) },
    body: JSON.stringify(route === 'call' ? { args: [json] } : { query: json }),
  });
  return [res.status, await res.json()];
}
const names = (rows: any) => rows.map((row: any) => row.name).sort();
/** Whether anyone is a friend of me. */
const askForMe = () => ({ toJSON: () => ({ ...P.select().where((p: any) => p.friends.some((f: any) => f.equals(me))).toCount().toJSON(), op: 'ask' }) });
const friendsOfMe = (user = me) => P.select((p: any) => p.name).where((p: any) => user.friends.some((f: any) => f.equals(p)));

const remote = (user?: string) => new RemoteDataset({ url: base, ...(user ? { token: user } : {}) });
const failureOf = async (promise: PromiseLike<unknown>): Promise<any> => {
  const err = await Promise.resolve(promise).then(() => undefined, (e) => e);
  return /^Error while executing/.test(err?.message) ? err.cause : err;
};

describe('a query context in a query a client sends', () => {
  it('is the node of the request it came with, in every place, on both routes', async () => {
    const queries: [any, unknown][] = [
      [P.select((p: any) => p.name).for(me), expect.objectContaining({ id: ANN, name: 'Ann' })],
      [P.select((p: any) => p.name).forAll([me, { id: BEN }]), expect.arrayContaining([{ id: ANN, name: 'Ann' }, { id: BEN, name: 'Ben' }])],
      [P.select((p: any) => p.name).where((p: any) => p.friends.some((f: any) => f.equals(me))), [{ id: CAT, name: 'Cat' }]],
      [P.select((p: any) => p.name).where((p: any) => p.hobby.equals(me.hobby)).minus((p: any) => p.equals(me)), [{ id: CAT, name: 'Cat' }]],
      [friendsOfMe(), [{ id: BEN, name: 'Ben' }]],
      [friendsOfMe().toCount(), 1],
      [askForMe(), true],
      [P.select((p: any) => p.name).for(getQueryContext('qchAuth', Person)), expect.objectContaining({ id: ANN })],
    ];
    for (const route of ['call', 'api'] as const) {
      for (const [query, answer] of queries) expect(await post(query, 'ann', route)).toEqual([200, answer]);
    }
    await post(P.update({ hobby: 'go' }).for(me), 'ann');
    await post(P.update({ friends: { add: [me], remove: [{ id: CAT }] } }).for(BEN), 'ann');
    expect(names(await P.select((p: any) => p.name).where((p: any) => p.hobby.equals('go')).exec(store))).toEqual(['Ann']);
    expect(names(await P.select((p: any) => p.name).where((p: any) => p.friends.some((f: any) => f.equals({ id: ANN }))).exec(store))).toEqual(['Ben', 'Cat']);
    await post(P.update({ friends: { remove: [me] } }).for(BEN), 'ann');
    await post(P.delete(me), 'ann');
    expect(names(await P.select((p: any) => p.name).exec(store))).toEqual(['Ben', 'Cat']);
  });

  it('users and signed-out callers at the same time, with a slow function, each get their own', async () => {
    whoIs.mockImplementation(async (request) => {
      await wait(account(request)?.id === ANN ? 60 : 10);
      return account(request);
    });
    // names it four times
    const query = P.select((p: any) => ({ name: p.name, hobby: me.hobby, mine: me.name })).where((p: any) => me.friends.some((f: any) => f.equals(p)));
    const users = ['ann', undefined, 'ben', 'ann', undefined, 'cat', 'ben', undefined];
    const byAuth = P.select((p: any) => p.name).for(getQueryContext('qchAuth', Person));
    const answers = await Promise.all(users.map((user, i) => post(query, user, i % 2 ? 'api' : 'call')));
    const authAnswers = await Promise.all(users.map((user) => post(byAuth, user)));
    expect(authAnswers.map(([, row]) => row?.id ?? null)).toEqual(users.map((user) => (user ? NS + user : null)));
    const row = { ann: ['Ben', 'chess', 'Ann'], ben: ['Cat', 'golf', 'Ben'], cat: ['Ann', 'chess', 'Cat'] };
    answers.forEach(([status, rows], i) => {
      if (!users[i]) return expect([status, rows]).toEqual([200, null]);
      const [name, hobby, mine] = row[users[i] as keyof typeof row];
      expect([status, rows]).toEqual([200, [expect.objectContaining({ name, hobby, mine })]]);
    });
    // once a query, however often it names it
    expect(whoIs).toHaveBeenCalledTimes(users.length);
  });

  it('nobody signed in: a select is null, all else is refused, and nothing runs', async () => {
    const grouped = P.select((p: any) => ({ hobby: p.hobby, n: Expr.count() })).where((p: any) => p.equals(me)).groupBy('hobby');
    for (const route of ['call', 'api'] as const) {
      for (const query of [P.select((p: any) => p.name).for(me), friendsOfMe(), grouped]) {
        expect(await post(query, undefined, route)).toEqual([200, null]);
      }
      for (const query of [
        friendsOfMe().toCount(),
        P.select().for(me).toCount(),
        askForMe(),
        P.update({ hobby: 'x' }).for(me),
        P.update({ friends: { remove: [me] } }).for(BEN),
        P.update(() => ({ hobby: me.name.ucase() })).for(BEN),
        P.update({ hobby: 'x' }).where((p: any) => p.equals(me).not()),
        P.delete(me),
        P.create({ name: 'x', friends: [me] }),
      ]) {
        expect(await post(query, undefined, route)).toEqual([
          409,
          { error: 'The query context "qchUser" has no value for this request', code: 'query-context-unresolved' },
        ]);
      }
    }
    expect(store.ran).toEqual([]);
  });

  it('a name nobody knows, one only set at boot, and one without a value get one answer, signed in or not', async () => {
    setQueryContext('qchBoot', { id: CAT }, Person);
    setQueryContext('qchNothing', () => null, Person);
    setQueryContext('qchEmpty', async () => '', Person);
    try {
      const answers = new Set<string>();
      for (const name of ['nobody-knows-it', 'qchBoot', 'qchNothing', 'qchEmpty', '__proto__', 'constructor']) {
        const context = getQueryContext(name, Person);
        for (const route of ['call', 'api'] as const) {
          for (const user of ['ann', undefined]) {
            const all = [
              await post(P.select((p: any) => p.name).for(context), user, route),
              await post(P.select((p: any) => p.name).where((p: any) => p.name.equals((context as any).name)), user, route),
              await post(P.select().for(context).toCount(), user, route),
              await post(P.update({ hobby: 'x' }).for(context), user, route),
              await post(P.create({ name: 'x', friends: [context] }), user, route),
              await post(P.delete(context), user, route),
            ];
            answers.add(JSON.stringify(all).replaceAll(name, 'NAME'));
          }
        }
      }
      const refused = [409, { error: 'The query context "NAME" has no value for this request', code: 'query-context-unresolved' }];
      expect([...answers].map((all) => JSON.parse(all))).toEqual([[[200, null], [200, null], refused, refused, refused, refused]]);
      expect(store.ran).toEqual([]);
    } finally {
      for (const name of ['qchBoot', 'qchNothing', 'qchEmpty']) setQueryContext(name, undefined);
    }
  });

  it('a plain user that a job or boot has set is nobody to a request', async () => {
    setQueryContext('qchAuth', { id: CAT }, Person);
    try {
      const query = P.select((p: any) => p.name).for(getQueryContext('qchAuth', Person));
      const answers = await Promise.all([undefined, 'ann', undefined, 'ben'].map((user) => post(query, user)));
      expect(answers.map(([, row]) => row?.name ?? null)).toEqual([null, 'Ann', null, 'Ben']);
      // the server's own queries: in a request, and in a job that a request starts
      inRequest.own = async () => [await query.exec(store), await runAsSystem(() => query.exec(store))];
      const [inOne, inJob] = await (await fetch(`${base}/own/own`)).json();
      expect([inOne, inJob.name]).toEqual([null, 'Cat']);
    } finally {
      setQueryContext('qchAuth', undefined);
    }
  });

  it('malformed references are refused', async () => {
    for (const ref of [{ '@ctx': 5 }, { '@ctx': 5, '@path': 'name' }, { '@ctx': { '@ctx': 'qchUser' } }, { '@ctx': 'qchUser', also: 1 }, { '@ctx': ['qchUser'] }]) {
      const [status] = await post({ ...P.select((p: any) => p.name).toJSON(), where: { friends: ref } }, 'ann');
      expect([ref, status]).toEqual([ref, 400]);
      // beside one that is right
      const both = { and: [{ friends: { '@ctx': 'qchUser' } }, { friends: ref }] };
      const [mixed] = await post({ ...P.select((p: any) => p.name).toJSON(), where: both }, 'ann');
      expect([ref, mixed]).toEqual([ref, 400]);
    }
    const [status] = await post({ ...P.select((p: any) => p.name).toJSON(), subject: { '@ctx': 'qchUser', '@path': 'friends' } }, 'ann');
    expect(status).toBe(400);
    expect(store.ran).toEqual([]);
  });

  it('is checked as the node it is: a property the caller may not read is refused', async () => {
    LinkedStorage.setDatasetForShapes(withAccess(new InMemoryDataset(), { read: 'none', write: 'none' }) as any, Secret);
    for (const query of [
      P.select((p: any) => ({ v: me.secret.token })),
      P.select((p: any) => p.name).where((p: any) => p.name.equals(me.secret.token).not()),
      P.update(() => ({ hobby: me.secret.token.ucase() })).for(me),
    ]) {
      expect(await post(query, 'ann')).toEqual([403, { error: 'Query not permitted' }]);
    }
    expect(store.ran).toEqual([]);
    // the rule sees the query with the node in it
    const seen: any[] = [];
    LinkedStorage.setDefaultDataset(withAccess(store, { read: (ctx) => seen.push(ctx.query) > 0 }) as any);
    await post(P.select((p: any) => p.name).for(me), 'ann');
    expect(seen.map((query) => query.subject)).toEqual([ANN]);
  });

  it('no error tells the client the value', async () => {
    const failing = async (query: any) => {
      for (const route of ['call', 'api'] as const) {
        const [status, body] = await post(query, 'ann', route);
        expect(status).toBe(500);
        expect(JSON.stringify(body)).not.toMatch(/ann|chess/i);
      }
    };
    store.failure = (sparql) => new Error(`syntax error in ${sparql}`);
    await failing(friendsOfMe());
    await failing(P.update({ hobby: 'x' }).for(me));
    store.failure = undefined;
    const ran = store.ran.length;
    const functions = [
      (request: any) => Promise.reject(new Error(`no person for ${account(request).id}`)),
      (request: any) => { throw Object.assign(new Error(account(request).id), { status: 401, code: 'ann' }); },
      () => 'no iri: ann>',
      () => ({ name: 'ann' }),
      () => ({ id: 'ann' }),
    ];
    for (const fn of functions) {
      whoIs.mockImplementation(fn);
      await failing(friendsOfMe());
      await failing(P.update({ hobby: 'x' }).for(me));
    }
    expect(store.ran).toHaveLength(ran);
  });
});

describe('a transaction', () => {
  const persona: Record<string, string> = {};
  let held: InMemoryDataset;
  const call = async (method: string, args: unknown[], user: string): Promise<[number, any]> => {
    const res = await fetch(`${base}/call/@_linked/server/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${user}` },
      body: JSON.stringify({ args }),
    });
    return [res.status, await res.json()];
  };
  beforeEach(async () => {
    held = new InMemoryDataset();
    LinkedStorage.setDefaultDataset(held);
    for (const name of ['Ann', 'Ben']) persona[name] = ((await P.create({ name }).exec(held)) as any).id;
  });
  const hobbies = async () =>
    Object.fromEntries(((await P.select((p: any) => [p.name, p.hobby]).exec(held)) as any[]).map((row) => [row.name, row.hobby ?? null]));

  it('takes the value at the time of each query', async () => {
    let current = 'Ann';
    whoIs.mockImplementation(() => persona[current]);
    const [, txId] = await call('beginTransaction', [], 'ann');
    const rename = (hobby: string) => post(inTransaction(P.update({ hobby }).for(me), txId), 'ann');
    expect((await rename('one'))[0]).toBe(200);
    current = 'Ben';
    expect((await rename('two'))[0]).toBe(200);
    // for a moment nobody: refused, and the transaction stays open, as in core
    current = 'nobody';
    expect((await rename('three'))[0]).toBe(409);
    expect(await call('commit', [txId], 'ann')).toEqual([200, null]);
    expect(await hobbies()).toEqual({ Ann: 'one', Ben: 'two' });
  });

  it('is not for another login, and a function that fails rolls it back', async () => {
    whoIs.mockImplementation(() => persona.Ann);
    const [, txId] = await call('beginTransaction', [], 'ann');
    const update = inTransaction(P.update({ hobby: 'x' }).for(me), txId);
    expect((await post(update, 'ann'))[0]).toBe(200);
    expect(await post(update, 'ben')).toEqual([403, expect.objectContaining({ code: 'transaction-not-yours' })]);
    expect((await post(update, undefined))[0]).toBe(401);
    // a name nobody knows leaves it open, as in core
    expect((await post({ ...update.toJSON(), targetId: { '@ctx': 'nope' } }, 'ann'))[0]).toBe(409);
    expect((await post(update, 'ann'))[0]).toBe(200);
    whoIs.mockImplementation(() => { throw new Error('down'); });
    expect((await post(update, 'ann'))[0]).toBe(500);
    expect((await call('commit', [txId], 'ann'))[0]).toBe(409);
    expect(await hobbies()).toEqual({ Ann: null, Ben: null });
  });
});

describe('RemoteDataset and query contexts', () => {
  const sentBodies = () => {
    const spy = jest.spyOn(globalThis, 'fetch');
    return () => spy.mock.calls.map(([, init]: any) => JSON.parse(init.body).args[0]);
  };

  it('sends the name, and answers without a value as core does', async () => {
    const sent = sentBodies();
    expect(names(await friendsOfMe(mine).exec(remote('ann')))).toEqual(['Ben']);
    expect(JSON.stringify(sent()[0])).toContain('{"@ctx":"qchAuth","@path":"friends"}');
    expect(await friendsOfMe(mine).exec(remote())).toBe(null);
    expect(await P.select((p: any) => p.name).for(mine).exec(remote())).toBe(null);
    expect(await P.select().for(mine).toCount().exec(remote())).toBe(0);
    expect(await P.select().for(mine).exists(remote())).toBe(false);
    for (const query of [
      friendsOfMe(mine).toCount(),
      { exec: (target: any) => friendsOfMe(mine).exists(target) },
      P.update({ hobby: 'x' }).for(mine),
      P.create({ name: 'x', friends: [mine] }),
      P.delete(mine),
    ]) {
      const err = await failureOf((query as any).exec(remote()));
      expect(err).toBeInstanceOf(UnresolvedContextError);
      expect(err).toMatchObject({ contextName: 'qchAuth', cause: { status: 409, code: 'query-context-unresolved' } });
    }
  });

  it('names the context that has no value, beside one that has', async () => {
    const count = P.select().where((p: any) => p.equals(mine).or(p.equals(getQueryContext('qchOther', Person)))).toCount();
    expect(await failureOf(count.exec(remote('ann')))).toMatchObject({ contextName: 'qchOther' });
  });

  it('a name only the client has is filled in there, beside one that is sent', async () => {
    setQueryContext('qchFriend', { id: CAT }, Person);
    try {
      const sent = sentBodies();
      const query = P.select((p: any) => p.name).forAll([mine, { id: CAT }]).where((p: any) => p.equals(getQueryContext('qchFriend', Person)).not());
      expect(names(await query.exec(remote('ann')))).toEqual(['Ann']);
      expect(JSON.stringify(sent())).not.toContain('qchFriend');
      expect(sent()[0].subjects).toEqual([{ '@ctx': 'qchAuth' }, CAT]);
    } finally {
      setQueryContext('qchFriend', undefined);
    }
  });

  it('a data server behind a backend never answers with the account of the backend', async () => {
    // the backend signs in as Cat there; both ends are this server
    const behind = remote('cat');
    const spy = jest.spyOn(globalThis, 'fetch');
    inRequest.behind = async () => {
      const answers = [await P.select((p: any) => p.name).for(me).exec(behind), await friendsOfMe().exec(behind)];
      const count = await failureOf(friendsOfMe().toCount().exec(behind));
      return [...answers, count?.contextName ?? count];
    };
    const as = async (user?: string) => {
      const res = await fetch(`${base}/own/behind`, { headers: user ? { Authorization: `Bearer ${user}` } : {} });
      return res.json();
    };
    const posts = () => spy.mock.calls.filter(([url]: any) => String(url).endsWith('/readQuery')).map(([, init]: any) => JSON.parse(init.body).args[0]);
    const [ann, nobody, ben] = await Promise.all([as('ann'), as(), as('ben')]);
    expect([ann[0].name, names(ann[1])]).toEqual(['Ann', ['Ben']]);
    expect([ben[0].name, names(ben[1])]).toEqual(['Ben', ['Cat']]);
    expect(nobody).toEqual([null, null, 'qchUser']);
    expect(JSON.stringify(posts())).not.toContain('@ctx');

    // nor for a query a client sent: it ends at the backend
    const before = posts().length;
    LinkedStorage.setDefaultDataset(behind as any);
    expect(await post(friendsOfMe())).toEqual([200, null]);
    expect(posts().length).toBe(before + 1); // the one of the client itself
    expect(await runInHttpContext({}, {}, () => runAsSystem(() => friendsOfMe().exec(behind)))).toBe(null);
  });

  describe('a name that the backend never set', () => {
    // The data server would say Cat: that is who the backend signs in as.
    const behind = () => remote('cat');
    const queries = () => [
      P.select((p: any) => p.name).for(mine),
      friendsOfMe(mine),
      P.select().where((p: any) => p.equals(mine)).toCount(),
      P.update({ hobby: 'x' }).for(mine),
      P.create({ name: 'x', friends: [mine] }),
      P.delete(mine),
    ];
    const NOBODY = [null, null, 'qchAuth', 'qchAuth', 'qchAuth', 'qchAuth'];
    const answers = async (target: RemoteDataset) => {
      const out: unknown[] = [];
      for (const query of queries()) {
        out.push(await Promise.resolve(query.exec(target)).catch(async (e: any) => (e.cause ?? e).contextName ?? e.contextName ?? e));
      }
      return out;
    };
    const inCall = <T>(user: string | undefined, fn: () => Promise<T>) =>
      runInHttpContext(user ? { linkedAuth: { userAccount: { id: NS + user } } } : {}, {}, fn);
    const withUserToken = async <T>(fn: () => Promise<T>): Promise<T> => {
      const key = USER_TOKEN_HEADERS_HOOK as any;
      (globalThis as any)[key] = async (request: any) => {
        const id = account(request)?.id;
        return id && { 'x-linked-user-token': id.slice(NS.length), DPoP: 'p' };
      };
      try {
        return await fn();
      } finally {
        delete (globalThis as any)[key];
      }
    };

    it('is not sent with the token of the backend alone, whoever is signed in', async () => {
      const sent = sentBodies();
      expect(await inCall(undefined, () => answers(behind()))).toEqual(NOBODY);
      expect(await inCall('ann', () => answers(behind()))).toEqual(NOBODY);
      expect(await inCall('ann', () => runAsSystem(() => answers(behind())))).toEqual(NOBODY);
      await withUserToken(async () => {
        expect(await inCall(undefined, () => answers(behind()))).toEqual(NOBODY);
        const without = new RemoteDataset({ url: base, token: 'cat', forwardUserToken: false });
        expect(await inCall('ann', () => answers(without))).toEqual(NOBODY);
      });
      expect(sent()).toEqual([]);
      expect(store.ran).toEqual([]);
    });

    it('is the user when their token goes along', async () => {
      await withUserToken(async () => {
        const [ann, ben] = await Promise.all(
          ['ann', 'ben'].map((user) =>
            inCall(user, async () => [
              ((await P.select((p: any) => p.name).for(mine).exec(behind())) as any).name,
              names(await friendsOfMe(mine).exec(behind())),
              await P.select().where((p: any) => p.equals(mine)).toCount().exec(behind()),
            ]),
          ),
        );
        expect([ann, ben]).toEqual([['Ann', ['Ben'], 1], ['Ben', ['Cat'], 1]]);
      });
    });

    it('is the backend itself outside any call', async () => {
      expect(await P.select((p: any) => p.name).for(mine).exec(behind())).toMatchObject({ id: CAT });
    });
  });

  it('a store that is called directly, without exec, never sends a name this process knows', async () => {
    const context = getQueryContext('qchDirect', Person);
    const direct = () => [
      remote('ann').readQuery(P.select((p: any) => p.name).for(context)),
      remote('ann').readQuery(P.select().where((p: any) => p.equals(context)).toCount()),
      remote('ann').updateQuery(P.update({ hobby: 'x' }).for(context)),
    ];
    const outcomes = () => Promise.all(direct().map((answer) => answer.then((value: any) => value?.id ?? value, (e) => e.contextName ?? e)));
    const sent = sentBodies();
    const inCall = <T>(fn: () => Promise<T>) => runInHttpContext({}, {}, fn);
    try {
      for (const nobody of [null, () => null, async () => undefined]) {
        setQueryContext('qchDirect', nobody, Person);
        expect(await outcomes()).toEqual(['qchDirect', 'qchDirect', 'qchDirect']);
        expect(await inCall(outcomes)).toEqual(['qchDirect', 'qchDirect', 'qchDirect']);
      }
      expect(sent()).toEqual([]);
      for (const cat of [{ id: CAT }, async () => CAT]) {
        setQueryContext('qchDirect', cat, Person);
        expect(await outcomes()).toEqual([CAT, 1, CAT]);
      }
      expect(JSON.stringify(sent())).not.toContain('@ctx');
    } finally {
      setQueryContext('qchDirect', undefined);
    }
  });
});

describe('contexts of a request', () => {
  it('what a request sets is its own', async () => {
    setQueryContext('qchTheme', () => ANN, Person);
    try {
      const nameOf = async () => ((await P.select((p: any) => p.name).for(getQueryContext('qchTheme')).exec(store)) as any)?.name ?? null;
      const set = (id: string | null) =>
        runInHttpContext({}, {}, async () => {
          const before = await nameOf();
          setQueryContext('qchTheme', id && { id }, Person);
          await wait(5);
          return [before, await nameOf()];
        });
      expect(await Promise.all([set(BEN), set(CAT), set(null)])).toEqual([['Ann', 'Ben'], ['Ann', 'Cat'], ['Ann', null]]);
      expect(await nameOf()).toBe('Ann');
    } finally {
      setQueryContext('qchTheme', undefined);
    }
  });

  const own = async (path: string) => (await fetch(`${base}/own/${path}`)).json();

  it('a query kept over requests is about the node of the request it runs in, sent on or not', async () => {
    const user = getQueryContext('qchKept', Person);
    // kept by the module, and once built while there was a value
    setQueryContext('qchKept', { id: CAT }, Person);
    const queries = [P.select((p: any) => p.name).for(user), P.select((p: any) => p.name).for(getQueryContext('qchKept', Person))];
    const many = P.select((p: any) => p.name).forAll([getQueryContext('qchKept', Person)]);
    const write = P.update({ hobby: 'kept', friends: { remove: [user] } }).for(user);
    setQueryContext('qchKept', null);
    const remote = new RemoteDataset({ url: base, token: 'ann' });
    inRequest.kept = async ({ id, ms }) => {
      setQueryContext('qchKept', { id }, Person);
      const answers: unknown[] = [];
      for (const target of [store, remote]) {
        for (const query of queries) {
          await wait(Number(ms));
          answers.push(((await query.exec(target)) as any).name);
        }
        answers.push(...names(await many.exec(target)));
      }
      if (id === BEN) await write.exec(remote);
      return answers;
    };
    const run = (id: string, ms: number) => own(`kept?id=${encodeURIComponent(id)}&ms=${ms}`);
    const answers = await Promise.all([run(ANN, 12), run(BEN, 3), run(ANN, 1), run(CAT, 7)]);
    expect(answers).toEqual(['Ann', 'Ben', 'Ann', 'Cat'].map((name) => Array(6).fill(name)));
    expect(names(await P.select((p: any) => p.name).where((p: any) => p.hobby.equals('kept')).exec(store))).toEqual(['Ben']);
  });

  it('a context set to another one does not change that one for the other requests', async () => {
    {
      const nameOf = async (context: string) => ((await P.select((p: any) => p.name).for(getQueryContext(context, Person)).exec(store)) as any)?.name ?? null;
      let set!: () => void;
      const isSet = new Promise<void>((resolve) => (set = resolve));
      inRequest.viewer = async () => {
        setQueryContext('qchAdmin', { id: CAT }, Person);
        setQueryContext('qchViewer', getQueryContext('qchAdmin'));
        set();
        const before = [await nameOf('qchViewer'), await nameOf('qchAdmin')];
        await wait(20);
        setQueryContext('qchViewer', { id: BEN }, Person);
        return [...before, await nameOf('qchViewer'), await nameOf('qchAdmin')];
      };
      inRequest.admin = async () => {
        setQueryContext('qchAdmin', { id: ANN }, Person);
        await isSet;
        const query = P.select((p: any) => p.name).where((p: any) => p.equals(getQueryContext('qchAdmin')));
        const sent = query.toJSON().where;
        await wait(40);
        return [await nameOf('qchAdmin'), await nameOf('qchViewer'), names(await query.exec(store)), sent];
      };
      const [viewer, admin] = await Promise.all([own('viewer'), own('admin')]);
      expect(viewer).toEqual(['Cat', 'Cat', 'Ben', 'Cat']);
      expect(admin).toEqual(['Ann', null, ['Ann'], { '': { '@ctx': 'qchAdmin' } }]);
    }
  });
});
