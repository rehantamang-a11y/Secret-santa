import { createServer } from 'node:http';
import { randomBytes, randomInt } from 'node:crypto';
import { createReadStream, mkdirSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const root = dirname(fileURLToPath(import.meta.url));
const buildDir = resolve(root, 'dist');
const cookieName = 'santa_viewer';
const limits = { group: 70, name: 45, participants: 50 };
const idPattern = /^[a-zA-Z0-9_-]{16}$/;
const tokenPattern = /^[a-zA-Z0-9_-]{32}$/;
const token = (bytes = 24) => randomBytes(bytes).toString('base64url');

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function clean(value) {
  return typeof value === 'string' ? value.normalize('NFC').trim().replace(/\s+/gu, ' ') : '';
}

function validateExchange(input) {
  const name = clean(input?.name);
  const people = Array.isArray(input?.people) ? input.people.map(clean) : [];
  if (!name || name.length > limits.group) throw new RequestError(400, 'Enter a group name of up to 70 characters.');
  if (people.length < 2 || people.length > limits.participants) {
    throw new RequestError(400, 'Add between 2 and 50 people.');
  }
  if (people.some((person) => !person || person.length > limits.name)) {
    throw new RequestError(400, 'Use a name of up to 45 characters for each person.');
  }
  if (new Set(people.map((person) => person.toLowerCase())).size !== people.length) {
    throw new RequestError(400, 'Each name must be unique. Try adding a last initial.');
  }
  return { name, people };
}

// Reject permutations with a self-match. Every remaining permutation is equally likely.
function drawRecipients(people) {
  const recipients = [...people];
  do {
    for (let index = recipients.length - 1; index > 0; index--) {
      const other = randomInt(index + 1);
      [recipients[index], recipients[other]] = [recipients[other], recipients[index]];
    }
  } while (recipients.some((recipient, index) => recipient.id === people[index].id));
  return recipients;
}

async function readJson(request) {
  if (request.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
    throw new RequestError(415, 'Send an application/json request.');
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size <= 24_000) chunks.push(chunk);
  }
  if (size > 24_000) throw new RequestError(413, 'This request is too large.');
  try {
    return JSON.parse(Buffer.concat(chunks).toString());
  } catch {
    throw new RequestError(400, 'This request could not be read.');
  }
}

function viewerToken(request, response) {
  const value = request.headers.cookie?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1);
  if (tokenPattern.test(value ?? '')) return value;
  const viewer = token();
  response.setHeader('Set-Cookie', `${cookieName}=${viewer}; HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000`);
  return viewer;
}

function sendJson(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(body));
}

const assetTypes = {
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  map: 'application/json; charset=utf-8',
  mp3: 'audio/mpeg',
  svg: 'image/svg+xml',
  webp: 'image/webp',
  woff2: 'font/woff2',
};

function sendFile(response, request, filename, contentType) {
  const path = resolve(buildDir, filename);
  const stats = statSync(path, { throwIfNoEntry: false });
  if (!stats?.isFile()) throw new RequestError(404, 'Page not found.');
  response.writeHead(200, { 'Content-Type': contentType, 'Content-Length': stats.size, 'Cache-Control': 'no-cache' });
  if (request.method === 'HEAD') return response.end();
  createReadStream(path).on('error', () => response.destroy()).pipe(response);
}

export function createSantaServer({ databasePath = resolve(root, 'data', 'exchanges.sqlite'), frontend } = {}) {
  if (databasePath !== ':memory:') mkdirSync(dirname(databasePath), { recursive: true });
  const database = new DatabaseSync(databasePath);
  database.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 3000;
    CREATE TABLE IF NOT EXISTS exchanges (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      organizer TEXT NOT NULL,
      demo INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS participants (
      exchange_id TEXT NOT NULL REFERENCES exchanges(id),
      id TEXT NOT NULL,
      name TEXT NOT NULL,
      position INTEGER NOT NULL,
      recipient_id TEXT NOT NULL,
      viewer TEXT,
      PRIMARY KEY (exchange_id, id),
      UNIQUE (exchange_id, recipient_id),
      UNIQUE (exchange_id, viewer),
      CHECK (id != recipient_id)
    );
  `);

  const insertExchange = database.prepare('INSERT INTO exchanges VALUES (?, ?, ?, ?)');
  const insertPerson = database.prepare('INSERT INTO participants VALUES (?, ?, ?, ?, ?, NULL)');
  const getExchange = database.prepare('SELECT * FROM exchanges WHERE id = ?');
  const getPeople = database.prepare('SELECT id, name, viewer IS NOT NULL AS claimed FROM participants WHERE exchange_id = ? ORDER BY position');
  const takeName = database.prepare('UPDATE participants SET viewer = ? WHERE exchange_id = ? AND id = ? AND viewer IS NULL');
  const findDraw = database.prepare(`
    SELECT p.id, p.name AS giver, recipient.name AS recipient
    FROM participants p JOIN participants recipient ON recipient.exchange_id = p.exchange_id AND recipient.id = p.recipient_id
    WHERE p.exchange_id = ? AND p.viewer = ?
  `);

  function createExchange(input, demo) {
    const { name, people } = validateExchange(input);
    const id = token(12);
    const organizer = token();
    const participants = people.map((person, position) => ({ id: token(12), name: person, position }));
    const recipients = drawRecipients(participants);
    database.exec('BEGIN IMMEDIATE');
    try {
      insertExchange.run(id, name, organizer, Number(demo));
      participants.forEach((person, index) => {
        insertPerson.run(id, person.id, person.name, person.position, recipients[index].id);
      });
      database.exec('COMMIT');
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
    return { id, organizer, name };
  }

  function revealDraw(exchangeId, personId, viewer) {
    // Lock the database before checking an existing claim and reserving the name.
    database.exec('BEGIN IMMEDIATE');
    try {
      let draw = findDraw.get(exchangeId, viewer);
      if (draw && draw.id !== personId) throw new RequestError(409, 'You already opened a gift draw in this browser.');
      if (!draw) {
        if (!takeName.run(viewer, exchangeId, personId).changes) {
          throw new RequestError(409, 'That name has already been picked. Choose your own name to continue.');
        }
        draw = findDraw.get(exchangeId, viewer);
      }
      database.exec('COMMIT');
      return draw;
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  }

  const server = createServer(async (request, response) => {
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    const scripts = frontend ? "script-src 'self' 'unsafe-inline'; connect-src 'self' ws:; " : '';
    response.setHeader('Content-Security-Policy', `default-src 'self'; ${scripts}style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`);
    const { method } = request;

    try {
      const url = new URL(request.url, 'http://localhost');
      const path = url.pathname;
      const [, api, section, id, action] = path.split('/');

      if (path === '/api/exchanges' && method === 'POST') {
        return sendJson(response, 201, createExchange(await readJson(request), false));
      }
      if (path === '/api/demo' && method === 'POST') {
        await readJson(request);
        return sendJson(response, 201, createExchange({
          name: 'The Mistletoe Club',
          people: ['Alex', 'Jamie', 'Morgan', 'Riley', 'Sam', 'Taylor'],
        }, true));
      }
      if (api === 'api' && section === 'exchanges' && idPattern.test(id ?? '')) {
        const exchange = getExchange.get(id);
        if (!exchange) throw new RequestError(404, 'We couldn’t find this exchange. Check your invite link.');
        const { name, demo } = exchange;
        if (!action && method === 'GET') {
          const viewer = viewerToken(request, response);
          return sendJson(response, 200, {
            name, demo: Boolean(demo), people: getPeople.all(id), draw: findDraw.get(id, viewer) ?? null,
          });
        }
        if (action === 'organizer' && method === 'GET') {
          if (request.headers.authorization !== `Bearer ${exchange.organizer}`) {
            throw new RequestError(403, 'This organizer link is missing its access key.');
          }
          return sendJson(response, 200, { name, people: getPeople.all(id) });
        }
        if (action === 'reveal' && method === 'POST') {
          const { personId } = (await readJson(request)) ?? {};
          if (typeof personId !== 'string' || !idPattern.test(personId)) throw new RequestError(400, 'Choose your name first.');
          return sendJson(response, 200, { draw: revealDraw(id, personId, viewerToken(request, response)) });
        }
      }

      if (api === 'api') throw new RequestError(404, 'Page not found.');
      if (frontend) {
        return frontend(request, response, (error) => sendJson(response, error ? 500 : 404, {
          error: error ? 'The development page could not load. Check the terminal.' : 'Page not found.',
        }));
      }
      if (method !== 'GET' && method !== 'HEAD') throw new RequestError(404, 'Page not found.');
      if (path.startsWith('/assets/')) {
        const asset = path.match(/^\/assets\/[a-zA-Z0-9_.-]+\.([a-z0-9]+)$/);
        if (!asset || !Object.hasOwn(assetTypes, asset[1])) throw new RequestError(404, 'Asset not found.');
        return sendFile(response, request, path.slice(1), assetTypes[asset[1]]);
      }
      return sendFile(response, request, 'index.html', 'text/html; charset=utf-8');
    } catch (error) {
      if (!(error instanceof RequestError)) console.error(error);
      if (!response.headersSent) {
        sendJson(response, error.status ?? 500, { error: error.status ? error.message : 'Something went wrong. Please try again.' });
      }
    }
  });

  server.on('close', () => database.close());
  return server;
}

export function listenLocally() {
  const port = Number(process.env.PORT ?? 4173);
  const host = process.env.HOST ?? '127.0.0.1';
  const server = createSantaServer();
  server.on('error', (error) => {
    console.error(`Could not start Secret Santa on http://${host}:${port} (${error.code ?? error.message}).`);
    server.close();
    process.exitCode = 1;
  });
  server.listen(port, host, () => console.log(`Secret Santa is running at http://${host}:${port}`));
  return server;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  listenLocally();
}
