import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';
import { createSantaServer } from '../server.mjs';

// Exercise the HTTP handlers in process so this suite does not need a listening port.
function request(server, url, { body, cookie, authorization } = {}) {
  const request = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
  request.url = url;
  request.method = body === undefined ? 'GET' : 'POST';
  request.headers = {
    ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    cookie,
    authorization,
  };
  return new Promise((resolve) => {
    const headers = {};
    const response = {
      setHeader(key, value) { headers[key] = value; },
      writeHead(status) { this.status = status; this.headersSent = true; },
      end(json) { resolve({ status: this.status, headers, data: JSON.parse(json) }); },
    };
    server.emit('request', request, response);
  });
}

function browserCookie(response) {
  return response.headers['Set-Cookie'].split(';')[0];
}

test('the same invite produces one private, stable recipient per person', async () => {
  const server = createSantaServer({ databasePath: ':memory:' });
  try {
    const names = ['Aditi', 'Jamie', 'Sam', 'Taylor', 'Riley'];
    const created = await request(server, '/api/exchanges', { body: { name: 'December crew', people: names } });
    assert.equal(created.status, 201);
    const base = `/api/exchanges/${created.data.id}`;
    const auth = { authorization: `Bearer ${created.data.organizer}` };
    const recipients = [];

    for (const [index, name] of names.entries()) {
      const invite = await request(server, base);
      assert.equal(invite.status, 200);
      assert.equal(invite.data.draw, null);
      assert.deepEqual(Object.keys(invite.data.people[index]), ['id', 'name', 'claimed']);
      const cookie = browserCookie(invite);
      const personId = invite.data.people[index].id;
      const opened = await request(server, `${base}/reveal`, { body: { personId }, cookie });
      assert.equal(opened.status, 200);
      assert.equal(opened.data.draw.giver, name);
      assert.notEqual(opened.data.draw.recipient, name);
      recipients.push(opened.data.draw.recipient);
      assert.deepEqual((await request(server, base, { cookie })).data.draw, opened.data.draw);
      assert.equal((await request(server, `${base}/reveal`, {
        body: { personId: invite.data.people[(index + 1) % names.length].id }, cookie,
      })).status, 409);
    }

    assert.deepEqual(new Set(recipients), new Set(names));
    assert.equal((await request(server, `${base}/organizer`)).status, 403);
    const progress = await request(server, `${base}/organizer`, auth);
    assert.equal(progress.status, 200);
    assert.ok(progress.data.people.every((person) => person.claimed));
    assert.ok(progress.data.people.every((person) => !('recipient' in person)));
  } finally {
    server.emit('close');
  }
});

test('conflicting claims have one winner and survive a restart', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'santa-test-'));
  const databasePath = join(folder, 'data.sqlite');
  let server = createSantaServer({ databasePath });
  try {
    const created = await request(server, '/api/exchanges', { body: { name: 'December crew', people: ['Aditi', 'Jamie'] } });
    const base = `/api/exchanges/${created.data.id}`;
    const first = await request(server, base);
    const second = await request(server, base);
    const cookies = [browserCookie(first), browserCookie(second)];
    const personId = first.data.people[0].id;
    const outcomes = await Promise.all(cookies.map((cookie) => request(server, `${base}/reveal`, { body: { personId }, cookie })));
    assert.deepEqual(outcomes.map((outcome) => outcome.status).sort(), [200, 409]);
    const winner = outcomes.findIndex((outcome) => outcome.status === 200);

    server.emit('close');
    server = createSantaServer({ databasePath });
    const stored = await request(server, base, { cookie: cookies[winner] });
    assert.deepEqual(stored.data.draw, outcomes[winner].data.draw);
    assert.equal((await request(server, base, { cookie: cookies[1 - winner] })).data.draw, null);
  } finally {
    server.emit('close');
    rmSync(folder, { recursive: true, force: true });
  }
});

test('duplicate names are rejected and the demo uses an independent exchange', async () => {
  const server = createSantaServer({ databasePath: ':memory:' });
  try {
    assert.equal((await request(server, '/api/exchanges', {
      body: { name: 'December crew', people: ['Sam Patel', 'sam    Patel'] },
    })).status, 400);
    const one = await request(server, '/api/demo', { body: {} });
    const two = await request(server, '/api/demo', { body: {} });
    assert.equal(one.status, 201);
    assert.notEqual(one.data.id, two.data.id);
    assert.equal((await request(server, `/api/exchanges/${one.data.id}`)).data.demo, true);
  } finally {
    server.emit('close');
  }
});

test('development pages use Vite middleware while API requests use the exchange database', async () => {
  const server = createSantaServer({
    databasePath: ':memory:',
    frontend(request, response) {
      response.writeHead(200);
      response.end(JSON.stringify({ page: request.url, dev: true }));
    },
  });
  try {
    const page = await request(server, '/join/example');
    assert.equal(page.status, 200);
    assert.equal(page.data.dev, true);
    assert.equal(page.data.page, '/join/example');
    const created = await request(server, '/api/exchanges', { body: { name: 'December crew', people: ['Aditi', 'Sam'] } });
    assert.equal(created.status, 201);
    assert.ok(created.data.id);
    const missing = await request(server, '/api/missing');
    assert.equal(missing.status, 404);
    assert.equal(missing.data.dev, undefined);
  } finally { server.emit('close'); }
});
