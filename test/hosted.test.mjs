import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { build } from 'esbuild';

// Use SQLite to exercise the Worker's D1 queries and transactional batches in process.
const output = await build({
  entryPoints: ['worker/index.js'], bundle: true, write: false, platform: 'node', format: 'esm',
  plugins: [{
    name: 'test-assets',
    setup(build) {
      build.onResolve({ filter: /^site-assets$/ }, () => ({ path: 'assets', namespace: 'test' }));
      build.onLoad({ filter: /.*/, namespace: 'test' }, () => ({
        contents: 'export default {"/": {type:"text/html",body:"PGRpdj5TZWNyZXQgU2FudGE8L2Rpdj4="}};',
      }));
    },
  }],
});
const { default: worker } = await import(`data:text/javascript;base64,${Buffer.from(output.outputFiles[0].text).toString('base64')}`);

function database() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(new URL('../drizzle/0000_exchanges.sql', import.meta.url), 'utf8'));
  return {
    close: () => sqlite.close(),
    withSession() { return this; },
    prepare(sql) {
      const statement = sqlite.prepare(sql);
      return {
        bind(...parameters) {
          return {
            async first() { return statement.get(...parameters) ?? null; },
            async all() { return { results: statement.all(...parameters) }; },
            async run() { return { meta: { changes: statement.run(...parameters).changes } }; },
            runSync() { statement.run(...parameters); },
          };
        },
      };
    },
    async batch(statements) {
      sqlite.exec('BEGIN IMMEDIATE');
      try {
        statements.forEach((statement) => statement.runSync());
        sqlite.exec('COMMIT');
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  };
}

function client(db, cookie = '') {
  return async (path, { body, authorization } = {}) => {
    const headers = { Cookie: cookie };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (authorization) headers.Authorization = authorization;
    const request = new Request(`https://santa.example${path}`, {
      method: body === undefined ? 'GET' : 'POST', headers, body: body === undefined ? undefined : JSON.stringify(body),
    });
    const response = await worker.fetch(request, { DB: db });
    const nextCookie = response.headers.get('Set-Cookie');
    if (nextCookie) cookie = nextCookie.split(';')[0];
    return { status: response.status, data: await response.json(), cookie };
  };
}

test('hosted draw persists claims, rejects competing browsers, and restores the original draw', async () => {
  const db = database();
  try {
    const organizer = client(db);
    const created = await organizer('/api/exchanges', { body: { name: 'December crew', people: ['Aditi', 'Sam', 'Jamie'] } });
    assert.equal(created.status, 201);
    const base = `/api/exchanges/${created.data.id}`;
    const alice = client(db);
    const bob = client(db);
    const invite = await alice(base);
    await bob(base);
    const personId = invite.data.people[0].id;
    const results = await Promise.all([
      alice(`${base}/reveal`, { body: { personId } }),
      bob(`${base}/reveal`, { body: { personId } }),
    ]);
    assert.deepEqual(results.map((result) => result.status).sort(), [200, 409]);
    const winner = results.find((result) => result.status === 200);
    const reopened = await client(db, winner.cookie)(base);
    assert.deepEqual(reopened.data.draw, winner.data.draw);
    assert.notEqual(winner.data.draw.giver, winner.data.draw.recipient);
    assert.equal(reopened.data.people[0].claimed, 1);
    assert.ok(reopened.data.people.every((person) => !('recipient' in person)));
    const duplicate = await client(db, winner.cookie)(`${base}/reveal`, { body: { personId: invite.data.people[1].id } });
    assert.equal(duplicate.status, 409);
    const status = await organizer(`${base}/organizer`, { authorization: `Bearer ${created.data.organizer}` });
    assert.equal(status.status, 200);
    assert.equal(status.data.people.filter((person) => person.claimed).length, 1);
  } finally { db.close(); }
});

test('hosted claims are idempotent and a browser can claim only one name under concurrency', async () => {
  const db = database();
  try {
    const user = client(db);
    const created = await user('/api/exchanges', { body: { name: 'December crew', people: ['Aditi', 'Sam'] } });
    const base = `/api/exchanges/${created.data.id}`;
    const invite = await user(base);
    const same = await Promise.all([0, 0].map((index) => user(`${base}/reveal`, { body: { personId: invite.data.people[index].id } })));
    assert.ok(same.every((result) => result.status === 200));
    assert.deepEqual(same[0].data.draw, same[1].data.draw);

    const another = await user('/api/exchanges', { body: { name: 'Another group', people: ['Aditi', 'Sam'] } });
    const nextBase = `/api/exchanges/${another.data.id}`;
    const second = await user(nextBase);
    const different = await Promise.all(second.data.people.map((person) => user(`${nextBase}/reveal`, { body: { personId: person.id } })));
    assert.deepEqual(different.map((result) => result.status).sort(), [200, 409]);
  } finally { db.close(); }
});
