import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import express from 'express';
import http from 'node:http';
import type { AddressInfo } from 'net';
import oxigraph from 'oxigraph';
import { Expr } from '@_linked/core';
import { Shape } from '@_linked/core/shapes/Shape';
import { literalProperty, objectProperty } from '@_linked/core/shapes/SHACL';
import { xsd } from '@_linked/core/ontologies/xsd';
import { linkedPackage } from '@_linked/core/utils/Package';
import { LinkedStorage } from '@_linked/core/utils/LinkedStorage';
import { TypedLiteral } from '@_linked/core/extensions/TypedLiteral';
import { registerQueryExtension } from '@_linked/core/extensions/queryExtensions';
import { ExpressionNode } from '@_linked/core/expressions/ExpressionNode';
import { fromJSON } from '@_linked/core/queries/fromJSON';
import { ALL_QUERY_FEATURES } from '@_linked/core/queries/queryFeatures';
import { isOutcomeUnknown } from '@_linked/core/utils/outcomeUnknown';
import { InMemoryDataset } from '@_linked/core/memory/InMemoryDataset';
import { SparqlDataset } from '@_linked/core/sparql/SparqlDataset';
import { getQueryContext, setQueryContext, UnresolvedContextError } from '@_linked/core/queries/QueryContext';
import { fillQueryContexts } from '@_linked/core/queries/ContextRef';
import { inTransaction } from '@_linked/core/queries/transactionQuery';
import { Server } from '@_linked/server-utils/utils/Server';
import { withAccess } from '@_linked/server-utils/utils/QueryAccess';
import { LinkedServer, registerCallRoutes } from '../shapes/LinkedServer.js';
import LincdServerBackendProvider from '../backend.js';
import { LincdAPI } from '../shapes/LincdAPI.js';
import { createJsonBodyParser } from '../utils/jsonBodyParser.js';
import {
  RemoteDataset,
  RemoteDatasetError,
  RemoteDatasetUnauthorizedError,
  RemoteDatasetUnreachableError,
} from '../shapes/quadstores/RemoteDataset.js';

// The whole way: a query built here, sent by a RemoteDataset over a real local HTTP server, checked
// and run by the generic provider on a store that answers SPARQL (core's SparqlDataset on Oxigraph,
// in process), and the rows back.

const { linkedShape } = linkedPackage('remote-end-to-end-test');
const NS = 'http://example.org/remote-end-to-end/';

@linkedShape({ name: 'E2ESecret' })
class Secret extends Shape {
  static targetClass = { id: NS + 'Secret' };
  @literalProperty({ path: { id: NS + 'token' }, maxCount: 1 })
  get token(): string {
    return '';
  }
}

// `name` is declared here, so it does not say whether an open or a protected node is read
@linkedShape({ name: 'E2ENamed' })
class Named extends Shape {
  static targetClass = { id: NS + 'Named' };
  @literalProperty({ path: { id: NS + 'title' }, maxCount: 1 })
  get title(): string {
    return '';
  }
}

@linkedShape({ name: 'E2EVault' })
class Vault extends Named {
  static targetClass = { id: NS + 'Vault' };
}

@linkedShape({ name: 'E2ERoom' })
class Room extends Named {
  static targetClass = { id: NS + 'Room' };
  @literalProperty({ path: { id: NS + 'code' }, datatype: { id: NS + 'Code' }, maxCount: 1 })
  get code(): TypedLiteral {
    return null as any;
  }
  @literalProperty({ path: { id: NS + 'area' }, datatype: { id: NS + 'Area' }, maxCount: 1 })
  get area(): TypedLiteral {
    return null as any;
  }
}

/** The value of an extension's datatype. */
class Area extends TypedLiteral {}

@linkedShape({ name: 'E2EPerson' })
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
  @literalProperty({ path: { id: NS + 'birthDate' }, datatype: xsd.dateTime, maxCount: 1 })
  get birthDate(): Date {
    return null as any;
  }
  @literalProperty({ path: { id: NS + 'score' }, datatype: xsd.integer })
  get scores(): number[] {
    return null as any;
  }
  @objectProperty({ path: { id: NS + 'secret' }, shape: Secret, maxCount: 1 })
  get secret(): Secret {
    return null as any;
  }
  @objectProperty({ path: { id: NS + 'friend' }, shape: Person })
  get friends(): Person[] {
    return null as any;
  }
  // named as a place of the envelope that holds a bare IRI
  @objectProperty({ path: { id: NS + 'ids' }, shape: Person, maxCount: 1 })
  get ids(): Person {
    return null as any;
  }
}
const P = Person as any;

/** SparqlDataset on a store in memory; counts what reaches it. */
class OxigraphDataset extends SparqlDataset {
  store = new oxigraph.Store();
  ran = 0;
  /** Another store object on the same data, for a rule of its own. */
  sibling(): OxigraphDataset {
    return Object.assign(new OxigraphDataset({} as any), { store: this.store });
  }
  protected async executeSparqlSelect(sparql: string): Promise<any> {
    this.ran++;
    return JSON.parse(this.store.query(sparql, { results_format: 'json' }) as unknown as string);
  }
  protected async executeSparqlUpdate(sparql: string): Promise<void> {
    this.ran++;
    this.store.update(sparql);
  }
}

const DATA = `
  PREFIX ex: <${NS}>
  PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>
  INSERT DATA {
    ex:ann a ex:Person ; ex:name "Ann" ; ex:hobby "chess" ; ex:score 3, 9 ;
      ex:birthDate "1990-05-01T00:00:00Z"^^xsd:dateTime ; ex:secret ex:s1 .
    ex:ben a ex:Person ; ex:name "Ben" ; ex:hobby "chess" ; ex:score 5 ;
      ex:birthDate "2001-02-03T04:05:06Z"^^xsd:dateTime .
    ex:cat a ex:Person ; ex:name "Cat" ; ex:hobby "running" ; ex:score 1, 2 ;
      ex:birthDate "1980-01-01T00:00:00Z"^^xsd:dateTime .
    ex:s1 a ex:Secret ; ex:token "t1" .
  }`;

let base: string;
let server: any;
let store: OxigraphDataset;
let remote: RemoteDataset;

beforeAll(async () => {
  const linkedServer: any = Object.create(LinkedServer.prototype);
  linkedServer.genericProviders = new Map();
  linkedServer.shapeProviders = new Map();
  linkedServer.providerIndexing = new Map();
  linkedServer.initRequest = async () => {};
  linkedServer.genericProviders.set('@_linked/server', new LincdServerBackendProvider({}, linkedServer));
  linkedServer.api = new LincdAPI({ id: 'http://example.org/api' });
  const app = express();
  app.use(createJsonBodyParser());
  // stands in for the auth provider: a bearer names the user
  app.use((req: any, _res, next) => {
    const user = /^Bearer (.+)$/.exec(String(req.headers.authorization ?? ''))?.[1];
    if (user) req.linkedAuth = { userAccount: { id: `http://ex/${user}` } };
    next();
  });
  registerCallRoutes(app, linkedServer);
  server = await new Promise<any>((resolve) => {
    const srv = app.listen(0, () => resolve(srv));
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  store = new OxigraphDataset({} as any);
  store.store.update(DATA);
  LinkedStorage.setDefaultDataset(store as any);
  remote = new RemoteDataset({ url: base, token: 'alice' });
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  LinkedStorage.unsetDatasetForShape(Secret);
  jest.restoreAllMocks();
});

/** The error of the call itself: core wraps it with the query in the message. */
async function caught(promise: PromiseLike<unknown>): Promise<any> {
  const err = await Promise.resolve(promise).then(
    () => {
      throw new Error('expected a rejection');
    },
    (e) => e,
  );
  return /^Error while executing/.test(err.message) ? err.cause : err;
}

const byHobby = () => P.select((p: any) => ({ hobby: p.hobby, n: Expr.count() })).groupBy('hobby');

describe('grouping, min and max through a RemoteDataset', () => {
  it('needs no ping first', async () => {
    expect(remote.supports).toEqual(['ask', 'groupBy', 'min', 'max', 'sharedNodes']);
    expect(new RemoteDataset().supports).toEqual(['ask', 'groupBy', 'min', 'max', 'sharedNodes']);
    expect(byHobby().toJSON().requires).toEqual(['groupBy']);
    const rows = await byHobby().orderBy('hobby').exec(remote);
    expect(rows).toEqual([
      { hobby: 'chess', n: 2 },
      { hobby: 'running', n: 1 },
    ]);
  });

  it('having keeps the groups that match', async () => {
    expect(
      await byHobby()
        .having('n', (n: any) => n.gt(1))
        .exec(remote),
    ).toEqual([{ hobby: 'chess', n: 2 }]);
    const latest = P.select((p: any) => ({ hobby: p.hobby, last: p.birthDate.max(), first: p.birthDate.min() }))
      .groupBy('hobby')
      .having('last', (last: any) => last.gt(new Date('2000-01-01T00:00:00Z')));
    expect(latest.toJSON().requires).toEqual(['groupBy', 'min', 'max']);
    expect(await latest.exec(remote)).toEqual([
      { hobby: 'chess', last: new Date('2001-02-03T04:05:06Z'), first: new Date('1990-05-01T00:00:00Z') },
    ]);
  });

  it('min and max of a multi-valued property, in a select and in a condition', async () => {
    const perPerson = await P.select((p: any) => ({ name: p.name, low: p.scores.min(), high: p.scores.max() }))
      .orderBy((p: any) => p.name)
      .exec(remote);
    expect(perPerson).toEqual([
      expect.objectContaining({ name: 'Ann', low: 3, high: 9 }),
      expect.objectContaining({ name: 'Ben', low: 5, high: 5 }),
      expect.objectContaining({ name: 'Cat', low: 1, high: 2 }),
    ]);
    const good = P.select((p: any) => p.name).where((p: any) => p.scores.max().gte(5));
    expect(((await good.exec(remote)) as any[]).map((r) => r.name).sort()).toEqual(['Ann', 'Ben']);
    expect(
      await P.select()
        .where((p: any) => p.scores.min().lt(0))
        .exec(remote),
    ).toEqual([]);
  });

  it('a store that does not declare the feature is not asked, and its refusal arrives with its message', async () => {
    const plain = new InMemoryDataset();
    LinkedStorage.setDefaultDataset(plain);
    const read = jest.spyOn(plain, 'readQuery');
    const grouped = await caught(byHobby().exec(remote));
    expect(grouped).toBeInstanceOf(RemoteDatasetError);
    expect(grouped).toMatchObject({ status: 501, code: 'unsupported-query-feature' });
    expect(grouped.message).toMatch(
      /This query uses 'groupBy', which the dataset it was sent to \(InMemoryDataset\) does not declare/,
    );
    const max = await caught(
      P.select()
        .where((p: any) => p.scores.max().gte(5))
        .exec(remote),
    );
    expect(max.code).toBe('unsupported-query-feature');
    const api = await fetch(`${base}/api/select`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer alice' },
      body: JSON.stringify({ query: byHobby().toJSON() }),
    });
    expect(api.status).toBe(501);
    expect((await api.json()).error).toContain("'groupBy'");
    expect(read).not.toHaveBeenCalled();
  });

  it('in a transaction the refusal rolls it back', async () => {
    LinkedStorage.setDefaultDataset(new InMemoryDataset());
    const txId = await remote.beginTransaction();
    expect((await caught(remote.readQuery(inTransaction(byHobby(), txId)))).code).toBe('unsupported-query-feature');
    await expect(remote.commit(txId)).rejects.toMatchObject({ code: 'transaction-unknown' });
  });

  it('the refusal passes through a server whose own store is a RemoteDataset, without that url', async () => {
    // the server's default store sends to a second data server, which refuses
    const second = http.createServer((_req, res) => {
      res.writeHead(501, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          error: "This query uses 'groupBy' and the store does not",
          code: 'unsupported-query-feature',
        }),
      );
    });
    await new Promise<void>((resolve) => second.listen(0, () => resolve()));
    try {
      const inner = `http://127.0.0.1:${(second.address() as AddressInfo).port}`;
      jest.spyOn(RemoteDataset.prototype, 'init').mockResolvedValue(undefined);
      LinkedStorage.setDefaultDataset(new RemoteDataset({ url: inner }) as any);
      const err = await caught(byHobby().exec(remote));
      expect(err).toMatchObject({ status: 501, code: 'unsupported-query-feature' });
      expect(err.message).toContain("This query uses 'groupBy' and the store does not");
      expect(err.message).not.toContain(inner);
    } finally {
      await new Promise<void>((resolve) => second.close(() => resolve()));
    }
  });
});

describe('the access check and grouped queries', () => {
  it('a session is required, and the feature check comes after the access check', async () => {
    LinkedStorage.setDefaultDataset(withAccess(new InMemoryDataset(), { read: 'none', write: 'none' }) as any);
    expect(await caught(byHobby().exec(remote))).toBeInstanceOf(RemoteDatasetUnauthorizedError);
    LinkedStorage.setDefaultDataset(withAccess(store, { read: 'session', write: 'none' }) as any);
    const anonymous = new RemoteDataset({ url: base });
    const err = await caught(byHobby().exec(anonymous));
    expect(err).toBeInstanceOf(RemoteDatasetUnauthorizedError);
    expect(err.status).toBe(401);
    expect(store.ran).toBe(0);
  });

  it('a protected shape is refused as a key, in an aggregate, in having, and in a condition with max', async () => {
    LinkedStorage.setDatasetForShapes(
      withAccess(new OxigraphDataset({} as any), { read: 'none', write: 'none' }) as any,
      Secret,
    );
    const select = (fields: (p: any) => object) => P.select(fields);
    const queries = [
      select((p) => ({ token: p.secret.token, n: Expr.count() })).groupBy('token'),
      select((p) => ({ secret: p.secret, n: Expr.count() })).groupBy('secret'),
      select((p) => ({ hobby: p.hobby, token: p.secret.token.max() })).groupBy('hobby'),
      select((p) => ({ hobby: p.hobby, token: p.secret.token.min() }))
        .groupBy('hobby')
        .having('token', (t: any) => t.gt('a')),
      P.select().where((p: any) => p.secret.token.max().equals('t1')),
    ];
    for (const query of queries) {
      const err = await caught(query.exec(remote));
      expect(err).toBeInstanceOf(RemoteDatasetUnauthorizedError);
      expect(err.status).toBe(403);
    }
    expect(store.ran).toBe(0);
    // the same grouping without the protected shape still runs
    expect(await byHobby().exec(remote)).toHaveLength(2);
  });
});

describe('queries the access rules do not cover', () => {
  it('a delete without a shape and a triples read are refused by the client, and by the server', async () => {
    const del = (Shape as any).delete(NS + 'ann');
    expect((await caught(del.exec(remote))).message).toContain("'shapelessDelete'");
    await expect(remote.deleteQuery(del)).rejects.toMatchObject({ status: 400 });
    await expect((remote as any).call('readQuery', { kind: 'triples', subjects: [NS + 'ann'] })).rejects.toMatchObject({
      status: 400,
    });
    expect(store.ran).toBe(0);
  });
});

describe('dates', () => {
  it('a date comes back as a Date, in rows and in the answer of a write', async () => {
    const rows = await P.select((p: any) => p.birthDate)
      .for(NS + 'ben')
      .exec(remote);
    expect(rows.birthDate).toEqual(new Date('2001-02-03T04:05:06Z'));
    expect(rows.birthDate).toBeInstanceOf(Date);
    const born = new Date('2020-02-20T20:20:20Z');
    const created = await P.create({ name: 'Dan', birthDate: born }).exec(remote);
    expect(created.birthDate).toEqual(born);
  });

  it('the form without url gives the same rows over HTTP', async () => {
    const query = P.select((p: any) => p.birthDate).for(NS + 'ben');
    const original = Server.call;
    (Server as any).call = async (_pkg: string, { method }: any, ...args: unknown[]) => {
      const { LincdServerProxy } = await import('@_linked/server-utils/utils/LincdServerProxy');
      return (LincdServerProxy.getFromURI(base) as any).call(
        '@_linked/server',
        {
          method,
          rejectOnError: true,
          headers: { Authorization: 'Bearer alice' },
        },
        ...args,
      );
    };
    try {
      expect(await query.exec(new RemoteDataset())).toEqual(await query.exec(remote));
    } finally {
      (Server as any).call = original;
    }
  });
});

describe('an answer that breaks off while its body is read', () => {
  it('is RemoteDatasetUnreachableError, sent once', async () => {
    let requests = 0;
    const broken = http.createServer((req, res) => {
      requests++;
      req.resume();
      res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': '1000' });
      res.write('[{"id":');
      setTimeout(() => res.destroy(), 20);
    });
    await new Promise<void>((resolve) => broken.listen(0, () => resolve()));
    try {
      const url = `http://127.0.0.1:${(broken.address() as AddressInfo).port}`;
      const target = new RemoteDataset({ url, token: 'secret-token' });
      for (const send of [() => target.init(), () => target.createQuery(P.create({ name: 'Eve' }))]) {
        requests = 0;
        const err = await caught(send());
        expect(err).toBeInstanceOf(RemoteDatasetUnreachableError);
        expect(err).toMatchObject({ url, status: 0 });
        expect(err.message).toContain('broke off');
        expect(err.message).not.toContain('secret-token');
        expect(requests).toBe(1);
      }
    } finally {
      await new Promise<void>((resolve) => broken.close(() => resolve()));
    }
  });
});

describe('query contexts', () => {
  const ANN = NS + 'ann';
  const BEN = NS + 'ben';
  const CAT = NS + 'cat';
  const user = () => getQueryContext('e2eUser') as any;
  const setUser = (id?: string) => setQueryContext('e2eUser', id ? { id } : undefined, Person);
  const names = (rows: any) => rows.map((r: any) => r.name).sort();

  /** What the server was sent, so a value of its own context could not have been used. */
  const sent = () => {
    const bodies: any[] = [];
    const real = globalThis.fetch;
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (input: any, init: any) => {
      bodies.push(JSON.parse(init.body).args[0]);
      // From here on the shared context holds what "the server's side" has set.
      setUser(CAT);
      return real(input, init);
    });
    return bodies;
  };

  /** The form without url, over HTTP to the same server. */
  const withoutUrl = async () => {
    const { LincdServerProxy } = await import('@_linked/server-utils/utils/LincdServerProxy');
    const proxy: any = LincdServerProxy.getFromURI(base);
    jest.spyOn(Server, 'call').mockImplementation((pkg: any, options: any, ...args: unknown[]) =>
      proxy.call(pkg, { ...options, headers: { Authorization: 'Bearer alice' } }, ...args),
    );
    return new RemoteDataset();
  };

  beforeEach(() => {
    store.store.update(`PREFIX ex: <${NS}> INSERT DATA { ex:ben ex:friend ex:ann ; ex:ids ex:ann . ex:cat ex:friend ex:ben }`);
  });
  afterEach(() => setUser());

  it("sends the caller's value at the moment of sending, in both forms", async () => {
    setUser();
    const byId = P.select((p: any) => p.name).for(user());
    const friends = P.select((p: any) => p.name).where((p: any) => p.friends.equals(user()));
    const label = P.select((p: any) => p.name).where((p: any) => p.ids.equals(user()));
    const notMe = P.select((p: any) => p.name).minus((p: any) => p.equals(user()));
    for (const target of [remote, await withoutUrl()]) {
      const bodies = sent();
      const run = (query: any) => {
        setUser(ANN);
        return query.exec(target);
      };
      expect((await run(byId)).name).toBe('Ann');
      expect(names(await run(friends))).toEqual(['Ben']);
      expect(names(await run(label))).toEqual(['Ben']);
      expect(names(await run(notMe))).toEqual(['Ben', 'Cat']);
      expect(await run(friends.toCount())).toBe(1);
      expect(bodies[0].subject).toBe(ANN);
      expect(bodies[2].where).toEqual({ ids: { '@id': ANN } });
      expect(JSON.stringify(bodies)).not.toContain('@ctx');
      jest.mocked(globalThis.fetch).mockRestore();
    }
    // the query itself keeps its reference
    expect(friends.toJSON().where).toEqual({ 'friends.some': { '': { '@ctx': 'e2eUser' } } });
  });

  it('fills in the target, a value and an added value of an update, a list of a create, and the ids of a delete', async () => {
    setUser();
    const target = P.update({ hobby: 'go' }).for(user());
    const value = P.update({ ids: user() }).for(CAT);
    const added = P.update({ friends: { add: [user()] } }).for(ANN);
    const create = P.create({ name: 'Dan', friends: [{ id: BEN }, user()] });
    const del = P.delete(user());
    const bodies = sent();
    for (const query of [target, value, added, create, del]) {
      setUser(BEN);
      await query.exec(remote);
    }
    expect(bodies[0].targetId).toBe(BEN);
    expect(bodies[1].data).toEqual({ ids: { '@id': BEN } });
    expect(bodies[2].data).toEqual({ friends: { '@add': [{ '@id': BEN }] } });
    expect(bodies[3].data.friends).toEqual({ '@list': [{ '@id': BEN }, { '@id': BEN }] });
    expect(bodies[4].ids).toEqual([BEN]);
    expect(names(await P.select((p: any) => p.name).exec(store))).toEqual(['Ann', 'Cat', 'Dan']);
  });

  it('works in a transaction, and an unset context leaves the transaction open, as in core', async () => {
    const held = new InMemoryDataset();
    LinkedStorage.setDefaultDataset(held);
    const { id } = await P.create({ name: 'Ann' }).exec(held);
    await remote.init();
    const tx = new (LinkedStorage.begin().constructor as any)({
      datasetFor: () => remote,
      readQuery: (q: any) => remote.readQuery(q),
      createQuery: (q: any) => remote.createQuery(q),
      updateQuery: (q: any) => remote.updateQuery(q),
      deleteQuery: (q: any) => remote.deleteQuery(q),
    });
    setUser();
    const rename = P.update({ name: 'Anna' }).for(user());
    await expect(rename.exec(tx)).rejects.toBeInstanceOf(UnresolvedContextError);
    expect(tx.state).toBe('open');
    setUser(id);
    await rename.exec(tx);
    expect(names(await P.select((p: any) => p.name).exec(held))).toEqual(['Ann']);
    await tx.commit();
    expect(names(await P.select((p: any) => p.name).exec(held))).toEqual(['Anna']);
  });

  it('sends the name without a value; the server does not use its own, and the answer is that of a store called directly', async () => {
    setUser();
    const where = P.select((p: any) => p.name).where((p: any) => p.friends.equals(user()));
    const reads = {
      subject: P.select((p: any) => p.name).for(user()),
      where,
      grouped: P.select((p: any) => ({ hobby: p.hobby, n: Expr.count() }))
        .where((p: any) => p.friends.equals(user()))
        .groupBy('hobby'),
      count: where.toCount(),
      ask: { exec: (target: any) => where.exists(target) },
      askOfSubject: { exec: (target: any) => P.select().for(user()).exists(target) },
      countOfSubject: P.select().for(user()).toCount(),
      write: P.update({ ids: user() }).for(CAT),
      remove: P.delete(user()),
      removeValue: P.update({ friends: { remove: [user()] } }).for(BEN),
    };
    const outcome = (query: any, target: unknown) =>
      Promise.resolve(query.exec(target)).then(
        (value: unknown) => ({ value }),
        (err: any) => ({
          error: err.name,
          context: err.contextName,
        }),
      );
    const bodies = sent();
    const unresolved = { error: 'UnresolvedContextError', context: 'e2eUser' };
    const expected: Record<string, unknown> = {
      subject: { value: null },
      where: { value: null },
      grouped: { value: null },
      count: unresolved,
      ask: unresolved,
      askOfSubject: { value: false },
      countOfSubject: { value: 0 },
      write: unresolved,
      remove: unresolved,
      removeValue: unresolved,
    };
    for (const [name, query] of Object.entries(reads)) {
      for (const target of [remote, store]) {
        setUser(); // the request before set the one of the server
        expect([name, await outcome(query, target)]).toEqual([name, expected[name]]);
      }
    }
    setUser();
    expect(await P.select((p: any) => p.name).forAll([user()]).exec(remote)).toBe(null);
    expect(bodies.length).toBeGreaterThan(8);
    for (const body of bodies) expect(JSON.stringify(body)).toContain('{"@ctx":"e2eUser"}');
  });

  it('a path of a context is read with the query, for the node it stands for when sent, in both forms', async () => {
    setUser();
    const me = getQueryContext('e2eUser', Person) as any;
    const equal = P.select((p: any) => p.name).where((p: any) => p.name.equals(me.ids.name));
    const some = P.select((p: any) => p.name).where((p: any) => me.friends.some((f: any) => f.equals(p)));
    const size = P.select((p: any) => p.name).where(() => me.friends.size().gt(1));
    const field = P.select((p: any) => ({ name: p.name, mine: me.hobby })).for(CAT);
    const update = P.update(() => ({ hobby: me.ids.hobby.ucase() })).for(CAT);
    for (const target of [remote, await withoutUrl()]) {
      const bodies = sent();
      const run = (query: any) => {
        setUser(BEN);
        return query.exec(target);
      };
      expect(names(await run(equal))).toEqual(['Ann']);
      expect(names(await run(some))).toEqual(['Ann']);
      expect(await run(size)).toEqual([]);
      expect(await run(field)).toMatchObject({ name: 'Cat', mine: 'chess' });
      await run(update);
      expect((await P.select((p: any) => p.hobby).for(CAT).exec(store)).hobby).toBe('CHESS');
      expect(bodies[0].where).toEqual({ name: { '@id': BEN, '@path': 'ids.name' } });
      expect(bodies[1].where).toEqual(['some', { '@id': BEN, '@path': 'friends' }, expect.anything()]);
      expect(JSON.stringify(bodies)).not.toContain('@ctx');
      jest.mocked(globalThis.fetch).mockRestore();
    }
    setUser();
    sent();
    expect(await equal.exec(remote)).toBe(null);
    setUser();
    await expect(update.exec(remote)).rejects.toBeInstanceOf(UnresolvedContextError);
  });

  it('the server does not answer for a name that is only set in its process', async () => {
    setUser(ANN);
    const json = P.select((p: any) => p.name).where((p: any) => p.friends.equals(user())).toJSON();
    expect(await (remote as any).call('readQuery', json)).toBe(null);
    expect(store.ran).toBe(0);
  });
});

// A caller names any node by its id, and says as which shape to read it.
describe('the access check and a path of a node by its id', () => {
  const NODE = NS + 'x1';
  const node = (shape: any) => getQueryContext('e2eNode', shape) as any;
  /** The query as it is sent, with `NODE` for the context, over /call and /api: status and body. */
  const answers = async (query: { toJSON(): any }): Promise<[number, any][]> => {
    const json = fillQueryContexts(query.toJSON(), () => NODE);
    const kind = { update: 'update', delete: 'delete' }[json.op as string] ?? 'select';
    const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer alice' };
    const post = async (path: string, body: unknown): Promise<[number, any]> => {
      const res = await fetch(base + path, { method: 'POST', headers, body: JSON.stringify(body) });
      return [res.status, await res.json()];
    };
    const called = await post(`/call/@_linked/server/${kind === 'select' ? 'read' : kind}Query`, { args: [json] });
    return kind === 'select' ? [called, await post(`/api/${kind}`, { query: json })] : [called];
  };
  const named = (f: any) => f.name.equals('Ann');
  /** Every place a value of a node `x`, or what a condition on it says, could come back from. */
  const PLACES: Record<string, (x: any) => any> = {
    'a field': (x) => P.select((p: any) => ({ name: p.name, v: x.hobby })),
    'a computed field': (x) => P.select((p: any) => ({ v: p.name.concat(x.hobby) })),
    'a fallback': (x) => P.select(() => ({ v: x.hobby.defaultTo('none') })),
    'a longer path': (x) => P.select(() => ({ v: x.ids.name })),
    'a condition': (x) => P.select((p: any) => p.name).where((p: any) => p.hobby.equals(x.hobby)),
    'a negation': (x) => P.select((p: any) => p.name).where((p: any) => p.hobby.equals(x.hobby).not()),
    'not equal': (x) => P.select((p: any) => p.name).where((p: any) => p.hobby.notEquals(x.hobby)),
    'is defined': (x) => P.select((p: any) => p.name).where(() => x.hobby.isDefined()),
    'not in a list': (x) => P.select((p: any) => p.name).where((p: any) => p.hobby.oneOf([x.hobby]).not()),
    some: (x) => P.select((p: any) => p.name).where(() => x.friends.some(named)),
    every: (x) => P.select((p: any) => p.name).where(() => x.friends.every((f: any) => f.name.equals('Ben'))),
    none: (x) => P.select((p: any) => p.name).where(() => x.friends.none(named)),
    'in a quantifier': (x) => P.select((p: any) => p.name).where((p: any) => p.friends.every((f: any) => f.hobby.equals(x.hobby).not())),
    'size()': (x) => P.select((p: any) => ({ name: p.name, v: x.friends.size() })),
    'size() in a condition': (x) => P.select((p: any) => p.name).where(() => x.friends.size().equals(0)),
    max: (x) => P.select((p: any) => ({ hobby: p.hobby, v: x.scores.max() })).groupBy('hobby'),
    having: (x) => P.select((p: any) => ({ hobby: p.hobby, n: Expr.count() })).groupBy('hobby').having('hobby', (h: any) => h.equals(x.hobby)),
    'a sort key': (x) => P.select((p: any) => p.name).orderBy((p: any) => p.name.concat(x.hobby)),
    'a match': (x) => P.select((p: any) => ({ name: p.name, v: P.match((q: any) => q.hobby.equals(x.hobby)).size() })),
    minus: (x) => P.select((p: any) => p.name).minus((p: any) => p.hobby.equals(x.hobby)),
    'a nested select': (x) => P.select((p: any) => p.friends.select((f: any) => ({ name: f.name, v: x.hobby }))),
    'a count': (x) => P.select().where((p: any) => p.hobby.equals(x.hobby)).toCount(),
    'a computed value of an update': (x) => P.update(() => ({ hobby: x.hobby.ucase() })).for(NS + 'ann'),
    'size() in the condition of an update': (x) => P.update({ name: 'hit' }).where(() => x.friends.size().equals(0)),
    'the condition of an update': (x) => P.update({ name: 'hit' }).where((p: any) => p.hobby.equals(x.hobby)),
    'a negated condition of an update': (x) => P.update({ name: 'hit' }).where((p: any) => p.hobby.equals(x.hobby).not()),
    'some in the condition of an update': (x) => P.update({ name: 'hit' }).where(() => x.friends.some(named)),
    'the condition of a delete': (x) => P.deleteWhere((p: any) => p.hobby.equals(x.hobby)),
  };
  /** The other nodes of the store, sorted. */
  const others = () =>
    (store.store.query('SELECT * { ?s ?p ?o }') as any[])
      .map((row) => ['s', 'p', 'o'].map((name) => row.get(name).value).join(' '))
      .filter((line) => !line.startsWith(NODE))
      .sort();

  it('a node that is no instance of the stated shape gives nothing, and no condition tells anything about it', async () => {
    const values = 'ex:hobby "chess" ; ex:score 7 ; ex:friend ex:ann ; ex:ids ex:ann';
    const states = {
      hit: `ex:x1 a ex:Secret ; ${values} .`,
      miss: 'ex:x1 a ex:Secret ; ex:hobby "golf" ; ex:friend ex:ben , ex:cat .',
      nothing: '',
      // the same values on an instance: shows that the query does ask for them
      instance: `ex:x1 a ex:Person ; ${values} .`,
    };
    for (const [place, build] of Object.entries(PLACES)) {
      const seen: Record<string, string> = {};
      for (const [state, data] of Object.entries(states)) {
        store = new OxigraphDataset({} as any);
        store.store.update(DATA);
        store.store.update(`PREFIX ex: <${NS}> INSERT DATA { ex:ben ex:friend ex:ann . ${data} }`);
        LinkedStorage.setDefaultDataset(store as any);
        LinkedStorage.setDatasetForShapes(withAccess(store.sibling(), { read: 'none', write: 'none' }) as any, Secret);
        const got = await answers(build(node(Person)));
        expect([place, ...got.map(([status]) => status)]).toEqual([place, ...got.map(() => 200)]);
        seen[state] = JSON.stringify([got, others()]);
      }
      expect([place, seen.hit]).toEqual([place, seen.nothing]);
      expect([place, seen.miss]).toEqual([place, seen.nothing]);
      expect([place, seen.instance]).not.toEqual([place, seen.nothing]);
    }
  });

  it('the stated shape decides, not the one that declares an inherited property', async () => {
    store.store.update(`PREFIX ex: <${NS}> INSERT DATA { ex:x1 a ex:Vault ; ex:title "Ann" }`);
    LinkedStorage.setDatasetForShapes(withAccess(store.sibling(), { read: 'none', write: 'none' }) as any, Vault);
    try {
      const places: Record<string, (x: any) => any> = {
        read: (x) => P.select(() => ({ v: x.title })),
        condition: (x) => P.select((p: any) => p.name).where((p: any) => p.name.equals(x.title)),
        negation: (x) => P.select((p: any) => p.name).where((p: any) => p.name.equals(x.title).not()),
        sort: (x) => P.select((p: any) => p.name).orderBy((p: any) => p.name.concat(x.title)),
        update: (x) => P.update(() => ({ hobby: x.title.ucase() })).for(NS + 'ann'),
        updateWhere: (x) => P.update({ hobby: 'hit' }).where((p: any) => p.name.equals(x.title)),
        deleteWhere: (x) => P.deleteWhere((p: any) => p.name.equals(x.title).not()),
      };
      const before = others();
      for (const [place, build] of Object.entries(places)) {
        for (const [status] of await answers(build(node(Vault)))) expect([place, status]).toEqual([place, 403]);
      }
      expect(store.ran).toBe(0);
      expect(others()).toEqual(before);
      // read as a node of an open shape that has the property too: allowed, and without a value
      const [[status, rows]] = await answers(places.condition(node(Room)));
      expect([status, rows]).toEqual([200, []]);
    } finally {
      LinkedStorage.unsetDatasetForShape(Vault);
    }
  });

  it('a node in another store than that of the query has no value, and both stores have to allow the query', async () => {
    const rooms = new OxigraphDataset({} as any);
    rooms.store.update(`PREFIX ex: <${NS}> INSERT DATA { ex:x1 a ex:Room ; ex:title "Ann" }`);
    const byTitle = P.select((p: any) => p.name).where((p: any) => p.name.equals(node(Room).title));
    try {
      LinkedStorage.setDatasetForShapes(rooms as any, Room);
      expect(await answers(byTitle)).toEqual([[200, []], [200, []]]);
      expect(rooms.ran).toBe(0);
      withAccess(rooms, { read: 'none' });
      expect((await answers(byTitle)).map(([status]) => status)).toEqual([403, 403]);
    } finally {
      LinkedStorage.unsetDatasetForShape(Room);
    }
  });
});

describe('an empty body', () => {
  it('is an error where an answer is due, not "no match" or "committed"; null is an answer', async () => {
    const empty = http.createServer((req, res) => {
      req.resume();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end();
    });
    await new Promise<void>((resolve) => empty.listen(0, () => resolve()));
    try {
      const target = new RemoteDataset({ url: `http://127.0.0.1:${(empty.address() as AddressInfo).port}` });
      for (const [method, send] of [
        ['readQuery', () => target.readQuery(P.select((p: any) => p.name))],
        ['deleteQuery', () => target.deleteQuery(P.delete(NS + 'ann'))],
        ['commit', () => target.commit('t1')],
        ['rollback', () => target.rollback('t1')],
      ] as const) {
        const err = await caught(send());
        expect(err).toBeInstanceOf(RemoteDatasetError);
        expect(err).not.toBeInstanceOf(RemoteDatasetUnreachableError);
        expect(err.status).toBe(200);
        expect(err.message).toContain(`answered ${method} with an empty body`);
      }
      await expect(target.init()).rejects.toBeInstanceOf(RemoteDatasetUnreachableError);
    } finally {
      await new Promise<void>((resolve) => empty.close(() => resolve()));
    }
  });

  it('the server answers commit and rollback with null', async () => {
    LinkedStorage.setDefaultDataset(new InMemoryDataset());
    for (const method of ['commit', 'rollback'] as const) {
      const txId = await remote.beginTransaction();
      const res = await fetch(`${base}/call/@_linked/server/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer alice' },
        body: JSON.stringify({ args: [txId] }),
      });
      expect([res.status, await res.text()]).toEqual([200, 'null']);
    }
  });
});

describe('what core 5 adds', () => {
  const R = Room as any;
  const V = Vault as any;
  const code = (text: string) => new TypedLiteral(text, NS + 'Code');
  const extension = {
    name: 'e2earea',
    functions: { of: { iri: 'http://www.w3.org/2001/XMLSchema#integer' } },
    datatypes: [{ datatype: NS + 'Area', parse: (text: string, type: string) => new Area(text, type), expression: ExpressionNode as any }],
  };

  beforeEach(() => {
    store.store.update(`PREFIX ex: <${NS}> INSERT DATA {
      ex:r1 a ex:Room ; ex:title "Hall" ; ex:code "A-1"^^ex:Code ; ex:area "12"^^ex:Area .
      ex:v1 a ex:Vault ; ex:title "Gold" .
      ex:ann ex:friend ex:ben, ex:cat ; ex:ids ex:ben }`);
  });

  /** Both forms, over HTTP. */
  const targets = async () => {
    const { LincdServerProxy } = await import('@_linked/server-utils/utils/LincdServerProxy');
    const proxy: any = LincdServerProxy.getFromURI(base);
    jest.spyOn(Server, 'call').mockImplementation((pkg: any, options: any, ...args: unknown[]) =>
      proxy.call(pkg, { ...options, headers: { Authorization: 'Bearer alice' } }, ...args),
    );
    return [remote, new RemoteDataset()];
  };

  it('paths that share a node', async () => {
    const query = P.select((p: any) => [p.friends.as('x'), p.ids.as('x')]);
    const direct = await query.exec(store);
    expect(direct).toHaveLength(1);
    for (const target of await targets()) expect(await query.exec(target)).toEqual(direct);
  });

  it('a query extension: listed once it is registered, and refused by a store without it', async () => {
    expect(remote.supports).not.toContain('e2earea');
    registerQueryExtension(extension as any);
    expect(remote.supports).toContain('e2earea');
    const json = { ...P.select((p: any) => p.name).toJSON(), where: ['>', ['e2earea.of', '5'], 2] };
    const query: any = fromJSON(json as any);
    const refused = await caught(query.exec(remote));
    expect(refused).toMatchObject({ status: 501, code: 'unsupported-query-feature' });
    Object.defineProperty(store, 'supports', { value: [...ALL_QUERY_FEATURES, 'e2earea'], configurable: true });
    expect(await query.exec(remote)).toHaveLength(3);
  });

  it('a literal of another datatype, read, compared and written', async () => {
    registerQueryExtension(extension as any);
    for (const target of await targets()) {
      const row = await R.select((r: any) => [r.code, r.area]).for(NS + 'r1').exec(target);
      expect(row.code).toBeInstanceOf(TypedLiteral);
      expect(row.code.sameTerm(code('A-1'))).toBe(true);
      expect(row.area).toBeInstanceOf(Area);
      expect(await R.select().where((r: any) => r.code.equals(code('A-1'))).exec(target)).toHaveLength(1);
      expect(await R.select().where((r: any) => r.code.equals(code('A-2'))).exec(target)).toHaveLength(0);
      const made = await R.create({ title: 'New', code: code('B-1') }).exec(target);
      expect(made.code).toBeInstanceOf(TypedLiteral);
      const held = await R.select((r: any) => r.code).for(made.id).exec(store);
      expect(held.code.sameTerm(code('B-1'))).toBe(true);
    }
  });
});

describe('a write or commit without a clear answer', () => {
  const transaction = (target: RemoteDataset) =>
    new (LinkedStorage.begin().constructor as any)({
      datasetFor: () => target,
      readQuery: (q: any) => target.readQuery(q),
      createQuery: (q: any) => target.createQuery(q),
      updateQuery: (q: any) => target.updateQuery(q),
      deleteQuery: (q: any) => target.deleteQuery(q),
    });
  const names = async (held: InMemoryDataset) => (await P.select((p: any) => p.name).exec(held)).map((r: any) => r.name);

  /** Without `url`, over HTTP to the same server. */
  const withoutUrl = async () => {
    const { LincdServerProxy } = await import('@_linked/server-utils/utils/LincdServerProxy');
    const proxy: any = LincdServerProxy.getFromURI(base);
    jest.spyOn(Server, 'call').mockImplementation((pkg: any, options: any, ...args: unknown[]) =>
      proxy.call(pkg, { ...options, headers: { Authorization: 'Bearer alice' } }, ...args),
    );
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    return new RemoteDataset();
  };

  it.each([
    ['502', () => new Response('Bad Gateway', { status: 502 })],
    ['an empty 200', () => new Response('', { status: 200 })],
    ['no answer', () => { throw new TypeError('fetch failed'); }],
  ])('%s to a commit that was carried out: the state is unknown, and it is sent once', async (_name, answer) => {
    for (const make of [async () => remote, withoutUrl]) {
      const held = new InMemoryDataset();
      LinkedStorage.setDefaultDataset(held);
      const target = await make();
      await target.init();
      const tx = transaction(target);
      await P.create({ name: 'Zoe' }).exec(tx);
      let commits = 0;
      const real = globalThis.fetch;
      const spy = jest.spyOn(globalThis, 'fetch').mockImplementation(async (input: any, init: any) => {
        const res = await real(input, init);
        if (!String(input).endsWith('/commit')) return res;
        commits++;
        return answer();
      });
      const err = await caught(tx.commit());
      spy.mockRestore();
      expect(isOutcomeUnknown(err)).toBe(true);
      expect(tx.state).toBe('unknown');
      expect(commits).toBe(1);
      expect(await names(held)).toEqual(['Zoe']);
    }
  });

  it('a commit the server refuses is rolled back', async () => {
    LinkedStorage.setDefaultDataset(new InMemoryDataset());
    for (const make of [async () => remote, withoutUrl]) {
      const target = await make();
      await target.init();
      const tx = transaction(target);
      await P.create({ name: 'Zoe' }).exec(tx);
      const real = target.commit.bind(target);
      target.commit = () => real('gone');
      const err = await caught(tx.commit());
      delete (target as any).commit;
      expect(isOutcomeUnknown(err)).toBe(false);
      expect(tx.state).toBe('rolledBack');
    }
  });

  it("the server says so when its own store gave no clear answer, and not when that store refused", async () => {
    const lost = Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' });
    for (const make of [async () => remote, withoutUrl]) {
      const held = new InMemoryDataset();
      LinkedStorage.setDefaultDataset(held);
      const target = await make();
      await target.init();
      // a write
      jest.spyOn(held, 'createQuery').mockRejectedValueOnce(lost);
      const write = await caught(P.create({ name: 'Zoe' }).exec(target));
      expect(write).toMatchObject({ status: 500, code: 'outcome-unknown' });
      expect(isOutcomeUnknown(write)).toBe(true);
      expect(write.message).not.toContain('socket');
      jest.spyOn(held, 'createQuery').mockRejectedValueOnce(new Error('refused'));
      expect(isOutcomeUnknown(await caught(P.create({ name: 'Zoe' }).exec(target)))).toBe(false);
      // a commit
      const tx = transaction(target);
      await P.create({ name: 'Zoe' }).exec(tx);
      jest.spyOn(held, 'commit').mockRejectedValueOnce(lost);
      expect(await caught(tx.commit())).toMatchObject({ code: 'outcome-unknown' });
      expect(tx.state).toBe('unknown');
    }
  });
});
