import { readFile, readdir, mkdir, cp } from 'node:fs/promises';
import { build } from 'esbuild';
import './build.mjs';

const types = {
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  woff2: 'font/woff2',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  mp3: 'audio/mpeg',
};
const assets = { '/': { type: 'text/html; charset=utf-8', body: (await readFile('dist/index.html')).toString('base64') } };
for (const filename of await readdir('dist/assets')) {
  const extension = filename.split('.').pop();
  if (types[extension]) {
    assets[`/assets/${filename}`] = { type: types[extension], body: (await readFile(`dist/assets/${filename}`)).toString('base64') };
  }
}
await build({
  entryPoints: ['worker/index.js'],
  outfile: 'dist/server/index.js',
  bundle: true,
  minify: true,
  platform: 'browser',
  format: 'esm',
  target: 'es2022',
  plugins: [{
    name: 'embedded-assets',
    setup(build) {
      build.onResolve({ filter: /^site-assets$/ }, () => ({ path: 'site-assets', namespace: 'embedded' }));
      build.onLoad({ filter: /.*/, namespace: 'embedded' }, () => ({
        contents: `export default ${JSON.stringify(assets)};`,
        loader: 'js',
      }));
    },
  }],
});
await mkdir('dist/.openai', { recursive: true });
await cp('.openai/hosting.json', 'dist/.openai/hosting.json');
console.log('Hosted Worker built with embedded React app and persistent DB binding.');
