import { cp, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, context } from 'esbuild';

const root = dirname(fileURLToPath(import.meta.url));
const watch = process.argv.includes('--watch');
const serve = watch || process.argv.includes('--serve');

await mkdir(resolve(root, 'dist'), { recursive: true });
await Promise.all([
  cp(resolve(root, 'index.html'), resolve(root, 'dist/index.html')),
  cp(resolve(root, 'public/assets'), resolve(root, 'dist/assets'), { recursive: true }),
]);

const config = {
  absWorkingDir: root,
  entryPoints: { app: 'src/main.jsx' },
  outdir: 'dist/assets',
  bundle: true,
  external: ['/assets/*'],
  format: 'esm',
  jsx: 'automatic',
  minify: !watch,
  sourcemap: watch,
  target: ['chrome105', 'safari16', 'firefox102'],
  define: { 'process.env.NODE_ENV': JSON.stringify(watch ? 'development' : 'production') },
  logLevel: 'info',
};

let watcher;
if (watch) {
  watcher = await context(config);
  await watcher.rebuild();
  await watcher.watch();
} else {
  await build(config);
}

if (serve) {
  const { listenLocally } = await import('./server.mjs');
  const server = listenLocally();
  server.on('error', async (error) => {
    console.error(`Could not start Secret Santa: ${error.code ?? error.message}`);
    await watcher?.dispose();
    process.exitCode = 1;
  });
  if (watcher) server.once('close', () => watcher.dispose());
}
