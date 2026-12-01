import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { createSantaServer } from './server.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 4173);
let vite;
let stopping = false;
const server = createSantaServer({ frontend: (...args) => vite.middlewares(...args) });

async function stop() {
  if (stopping) return;
  stopping = true;
  const closed = new Promise((resolve) => server.close(resolve));
  await vite?.close();
  await closed;
}

try {
  vite = await createServer({
    root,
    configFile: resolve(root, 'vite.config.js'),
    server: { middlewareMode: true, hmr: { server } },
  });
  server.on('error', async (error) => {
    console.error(`Could not start Secret Santa on http://${host}:${port} (${error.code ?? error.message}).`);
    await stop();
    process.exitCode = 1;
  });
  server.listen(port, host, () => {
    console.log(`Secret Santa is running at http://${host}:${port}`);
    console.log('React Fast Refresh and the local exchange API are ready.');
  });
} catch (error) {
  console.error(error.message);
  await stop();
  process.exitCode = 1;
}

process.once('SIGINT', stop);
process.once('SIGTERM', stop);
