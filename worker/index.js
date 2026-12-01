import assets from 'site-assets';

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const idPattern = /^[a-zA-Z0-9_-]{16}$/;
const viewerPattern = /^[a-zA-Z0-9_-]{32}$/;

function token(bytes = 24) {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(bytes))))
    .replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

function randomInt(max) {
  const limit = 0x100000000 - (0x100000000 % max);
  let value;
  do {
    value = crypto.getRandomValues(new Uint32Array(1))[0];
  } while (value >= limit);
  return value % max;
}

function clean(value) {
  return typeof value === 'string' ? value.normalize('NFC').trim().replace(/\s+/gu, ' ') : '';
}

function validate(input) {
  const name = clean(input?.name);
  const people = Array.isArray(input?.people) ? input.people.map(clean) : [];
  if (!name || name.length > 70) throw new RequestError(400, 'Enter a group name of up to 70 characters.');
  if (people.length < 2 || people.length > 50) throw new RequestError(400, 'Add between 2 and 50 people.');
  if (people.some((person) => !person || person.length > 45)) throw new RequestError(400, 'Use up to 45 characters per name.');
  if (new Set(people.map((person) => person.toLowerCase())).size !== people.length) {
    throw new RequestError(400, 'Each name must be unique. Try adding a last initial.');
  }
  return { name, people };
}

function drawRecipients(people) {
  const recipients = [...people];
  do {
    for (let index = recipients.length - 1; index > 0; index--) {
      const swap = randomInt(index + 1);
      [recipients[index], recipients[swap]] = [recipients[swap], recipients[index]];
    }
  } while (recipients.some((person, index) => person.id === people[index].id));
  return recipients;
}

async function readJson(request) {
  if (request.headers.get('Content-Type')?.split(';')[0].trim() !== 'application/json') {
    throw new RequestError(415, 'Send an application/json request.');
  }
  const reader = request.body?.getReader();
  if (!reader) throw new RequestError(400, 'This request could not be read.');
  const chunks = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 24_000) {
        await reader.cancel();
        throw new RequestError(413, 'This request is too large.');
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch (error) {
    if (error instanceof RequestError) throw error;
    throw new RequestError(400, 'This request could not be read.');
  } finally {
    reader.releaseLock();
  }
}

function getViewer(request, headers) {
  const cookie = request.headers.get('Cookie')?.split(';')
    .map((part) => part.trim()).find((part) => part.startsWith('santa_viewer='))?.slice(13);
  if (viewerPattern.test(cookie ?? '')) return cookie;
  const viewer = token();
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  headers.set('Set-Cookie', `santa_viewer=${viewer}; HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000${secure}`);
  return viewer;
}

function json(data, headers, status = 200) {
  headers.set('Content-Type', 'application/json; charset=utf-8');
  headers.set('Cache-Control', 'no-store');
  return new Response(JSON.stringify(data), { status, headers });
}

async function getPeople(db, id) {
  const { results } = await db.prepare(
    'SELECT id, name, viewer IS NOT NULL AS claimed FROM participants WHERE exchange_id = ? ORDER BY position',
  ).bind(id).all();
  return results;
}

function findDraw(db, id, viewer) {
  return db.prepare(`
    SELECT p.id, p.name AS giver, recipient.name AS recipient
    FROM participants p
    JOIN participants recipient ON recipient.exchange_id = p.exchange_id AND recipient.id = p.recipient_id
    WHERE p.exchange_id = ? AND p.viewer = ?
  `).bind(id, viewer).first();
}

async function createExchange(db, input, demo) {
  const { name, people } = validate(input);
  const id = token(12);
  const organizer = token();
  const participants = people.map((name) => ({ id: token(12), name }));
  const recipients = drawRecipients(participants);
  // D1 batches apply every statement in a single transaction.
  await db.batch([
    db.prepare('INSERT INTO exchanges (id, name, organizer, demo) VALUES (?, ?, ?, ?)').bind(id, name, organizer, Number(demo)),
    ...participants.map((person, index) => db.prepare(
      'INSERT INTO participants (exchange_id, id, name, position, recipient_id) VALUES (?, ?, ?, ?, ?)',
    ).bind(id, person.id, person.name, index, recipients[index].id)),
  ]);
  return { id, organizer, name };
}

async function reveal(db, id, personId, viewer) {
  const existing = await findDraw(db, id, viewer);
  if (existing) {
    if (existing.id !== personId) throw new RequestError(409, 'You already opened a gift draw in this browser.');
    return existing;
  }
  try {
    // A conditional write and a unique browser constraint arbitrate concurrent claims.
    const result = await db.prepare(
      'UPDATE participants SET viewer = ? WHERE exchange_id = ? AND id = ? AND viewer IS NULL',
    ).bind(viewer, id, personId).run();
    if (!result.meta.changes) {
      const retried = await findDraw(db, id, viewer);
      if (retried?.id === personId) return retried;
      throw new RequestError(409, 'That name has already been picked. Choose your own name to continue.');
    }
  } catch (error) {
    if (String(error.message).includes('UNIQUE constraint failed')) {
      throw new RequestError(409, 'You already opened a gift draw in this browser.');
    }
    throw error;
  }
  return findDraw(db, id, viewer);
}

export default {
  async fetch(request, env) {
    const headers = new Headers({
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self'; frame-ancestors 'self' https://chatgpt.com; base-uri 'none'; form-action 'self'",
    });
    try {
      const url = new URL(request.url);
      const path = url.pathname;
      if (path.startsWith('/api/')) {
        if (request.method === 'POST') {
          const origin = request.headers.get('Origin');
          if (origin && origin !== url.origin) throw new RequestError(403, 'Open this exchange on its own website.');
        }
        // Read-after-write guarantees are needed when claims arrive together.
        const db = env.DB.withSession('first-primary');
        if (path === '/api/exchanges' && request.method === 'POST') {
          return json(await createExchange(db, await readJson(request), false), headers, 201);
        }
        if (path === '/api/demo' && request.method === 'POST') {
          await readJson(request);
          return json(await createExchange(db, {
            name: 'The Mistletoe Club', people: ['Alex', 'Jamie', 'Morgan', 'Riley', 'Sam', 'Taylor'],
          }, true), headers, 201);
        }
        const route = path.match(/^\/api\/exchanges\/([a-zA-Z0-9_-]{16})(?:\/(organizer|reveal))?$/);
        if (!route) throw new RequestError(404, 'Exchange not found.');
        const [, id, action] = route;
        const exchange = await db.prepare('SELECT name, organizer, demo FROM exchanges WHERE id = ?').bind(id).first();
        if (!exchange) throw new RequestError(404, 'We couldn’t find this exchange. Check your invite link.');
        if (!action && request.method === 'GET') {
          const viewer = getViewer(request, headers);
          return json({
            name: exchange.name, demo: Boolean(exchange.demo), people: await getPeople(db, id),
            draw: await findDraw(db, id, viewer),
          }, headers);
        }
        if (action === 'organizer' && request.method === 'GET') {
          if (request.headers.get('Authorization') !== `Bearer ${exchange.organizer}`) {
            throw new RequestError(403, 'This organizer link is missing its access key.');
          }
          return json({ name: exchange.name, people: await getPeople(db, id) }, headers);
        }
        if (action === 'reveal' && request.method === 'POST') {
          const { personId } = (await readJson(request)) ?? {};
          if (!idPattern.test(personId ?? '')) throw new RequestError(400, 'Choose your name first.');
          return json({ draw: await reveal(db, id, personId, getViewer(request, headers)) }, headers);
        }
        throw new RequestError(405, 'This request is not supported.');
      }
      if (request.method !== 'GET' && request.method !== 'HEAD') throw new RequestError(405, 'This request is not supported.');
      const asset = assets[path] ?? (!path.startsWith('/assets/') ? assets['/'] : null);
      if (!asset) throw new RequestError(404, 'Page not found.');
      headers.set('Content-Type', asset.type);
      headers.set('Cache-Control', 'no-cache');
      const bytes = Uint8Array.from(atob(asset.body), (letter) => letter.charCodeAt(0));
      return new Response(request.method === 'HEAD' ? null : bytes, { headers });
    } catch (error) {
      if (!(error instanceof RequestError)) console.error(error.message);
      return json({ error: error.status ? error.message : 'Something went wrong. Please try again.' }, headers, error.status ?? 500);
    }
  },
};
