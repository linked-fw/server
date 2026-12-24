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
import { InMemoryDataset } from '@_linked/core/memory/InMemoryDataset';
import { SparqlDataset } from '@_linked/core/sparql/SparqlDataset';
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
}
const P = Person as any;

/** SparqlDataset on a store in memory; counts what reaches it. */
class OxigraphDataset extends SparqlDataset {
  readonly store = new oxigraph.Store();
  ran = 0;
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
    expect(remote.supports).toEqual(['ask', 'groupBy', 'min', 'max']);
    expect(new RemoteDataset().supports).toEqual(['ask', 'groupBy', 'min', 'max']);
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
