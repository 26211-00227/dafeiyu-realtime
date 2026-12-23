// Publish only the compiled app and the approved synthesized voice assets.
// A normal build reuses docs/ and never scans the private audio directory.
import { build } from 'esbuild';
import { mkdirSync, readFileSync, copyFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { createHash } from 'node:crypto';

const out = process.argv[2] || 'dist';
const repack = process.argv.includes('--from-local-voice');
const read = (path) => readFileSync(path, 'utf8');
const write = (path, data) => writeFileSync(join(out, path), data);
const copy = (from, to) => copyFileSync(from, join(out, to));
if (existsSync(join(out, 'reference-audio.js'))) throw Error('Use an empty public output folder');
mkdirSync(join(out, 'assets'), { recursive: true });
mkdirSync(join(out, 'voice'), { recursive: true });

function localPart(file) {
  if (!/^[a-z]+(-\d+)?\.js$/.test(file)) throw Error('Invalid part');
  return JSON.parse(
    read('web/voice/' + file)
      .replace(/^globalThis\.__bailiPart=/, '')
      .trim()
      .replace(/;$/, ''),
  );
}
const lines = repack
  ? (await import('../web/assets/baili-lines.js')).lines
  : JSON.parse(read('docs/clips.json'));
const manifest = repack ? localPart('pack.js') : JSON.parse(read('docs/voice/pack.json'));
const keys = ['runtime', 'wasm', 'encoder', 'decoder', 'synth', 'reference', 'vocabulary'];
if (manifest.map((f) => f.key).join() !== keys.join()) throw Error('Unexpected voice resources');
for (const f of manifest) {
  const pieces = f.parts.map((name, i) => {
    if (repack) return Buffer.from(localPart(name), 'base64');
    if (name !== f.key + '-' + i + '-' + f.sha.slice(0, 10) + '.bin')
      throw Error('Unexpected voice filename');
    return readFileSync(join('docs', 'voice', name));
  });
  const raw = inflateSync(Buffer.concat(pieces));
  if (f.size !== raw.length || f.sha !== createHash('sha256').update(raw).digest('hex')) throw Error(f.key);
  f.parts = pieces.map((bytes, i) => {
    const path = f.key + '-' + i + '-' + f.sha.slice(0, 10) + '.bin';
    write('voice/' + path, bytes);
    return path;
  });
}
write('voice/pack.json', JSON.stringify(manifest));
write('clips.json', JSON.stringify(lines));
write('.nojekyll', '');
copy('web/assets/sky.png', 'assets/sky.png');
if (existsSync('web/assets/whale_maid_rigged.glb')) {
  copy('web/assets/whale_maid_rigged.glb', 'assets/whale_maid_rigged.glb');
}
write('style.css', read('web/style.css').replace('url(/assets/sky.png)', 'url(./assets/sky.png)'));
copy('node_modules/@wllama/wllama/esm/single-thread/wllama.wasm', 'wllama.wasm');
write(
  'licenses.txt',
  read('studio/THIRD-PARTY.txt') + '\n\nwllama\n' + read('node_modules/@wllama/wllama/LICENCE'),
);
await build({
  entryPoints: ['web/app.js'],
  outfile: join(out, 'app.js'),
  bundle: true,
  format: 'iife',
  minify: true,
  banner: {
    js: 'window.BUNDLED=true;window.SPLIT_VOICE=true;window.BAILI_SITE=' + JSON.stringify(manifest) + ';',
  },
});
const html = read('web/index.html')
  .replace('href="/style.css"', 'href="./style.css"')
  .replace(/<script src="\/app.js"[^>]*>/, '<script defer src="./app.js">');
if (!html.includes('defer src="./app.js"')) throw Error('Missing browser entry');
write('index.html', html);
console.log(
  '3D site •',
  Object.keys(lines).length,
  'synthesized clips •',
  manifest.length,
  'verified voice components',
);
