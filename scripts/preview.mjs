// Build a browser app. Private audio and model data are opt-in resources in
// ignored local files. Use --standalone to place all inference data in HTML.
import { build } from 'esbuild';
import { readFileSync, writeFileSync, existsSync, appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const dest = process.argv[2] || 'dafeiyun.html';
const standalone = process.argv.includes('--standalone'),
  light = process.argv.includes('--light');
const localPack = existsSync('web/voice/pack.js');
const split = !standalone && !light && localPack;
const publicPack = standalone && !localPack;
const { outputFiles } = await build({
  entryPoints: ['web/app.js'],
  bundle: true,
  format: 'iife',
  minify: true,
  write: false,
});
const css = readFileSync('web/style.css', 'utf8').replace(
  '/assets/sky.png',
  () => 'data:image/png;base64,' + readFileSync('web/assets/sky.png', 'base64'),
);
const bank = {};
if (publicPack) bank.lines = JSON.parse(readFileSync('docs/clips.json', 'utf8'));
for (const name of publicPack ? [] : ['baili-lines', 'reference-audio']) {
  const src = resolve('web/assets/' + name + '.js');
  if (existsSync(src)) Object.assign(bank, await import(pathToFileURL(src)));
}
const embedded = JSON.stringify(bank).replaceAll('<', '\\u003c');
const script =
  '<script>window.BUNDLED=true;window.SPLIT_VOICE=' +
  split +
  ';window.__bailiVoice=' +
  embedded +
  ';' +
  outputFiles[0].text.replaceAll('</script', '<\\/script') +
  '</script><!--\n' +
  readFileSync('studio/THIRD-PARTY.txt', 'utf8') +
  '\n-->';
const html = readFileSync('web/index.html', 'utf8').replace(
  /<link rel="stylesheet"[^>]*>/,
  () => '<style>' + css + '</style>',
);
const [top, bottom] = html.split(/<script src="\/app.js".*?<\/script>/);
if (!bottom) throw Error('Cannot find app script');
writeFileSync(dest, top);
if (standalone) {
  const data = (file) => {
    if (!/^[a-z]+(-\d+)?\.js$/.test(file)) throw Error('Unexpected voice pack path');
    const raw = readFileSync('web/voice/' + file, 'utf8')
      .replace(/^globalThis\.__bailiPart=/, '')
      .trim()
      .replace(/;$/, '');
    const value = JSON.parse(raw);
    appendFileSync(
      dest,
      '<script type="application/json" id="voice-' +
        file +
        '">' +
        raw.replaceAll('<', '\\u003c') +
        '</script>\n',
    );
    return value;
  };
  if (publicPack) {
    const manifest = JSON.parse(readFileSync('docs/voice/pack.json', 'utf8'));
    const append = (id, value) =>
      appendFileSync(
        dest,
        '<script type="application/json" id="voice-' +
          id +
          '">' +
          JSON.stringify(value).replaceAll('<', '\\u003c') +
          '</script>\n',
      );
    for (const resource of manifest) {
      resource.parts = resource.parts.map((file, i) => {
        if (!/^[a-z]+-\d+-[a-f0-9]{10}\.bin$/.test(file) || !/^[a-z]+$/.test(resource.key))
          throw Error('Invalid public voice path');
        const id = resource.key + '-' + i + '.js';
        append(id, readFileSync('docs/voice/' + file, 'base64'));
        return id;
      });
    }
    append('pack.js', manifest);
  } else {
    for (const resource of data('pack.js')) for (const file of resource.parts) data(file);
  }
}
appendFileSync(dest, script + bottom);
console.log('Created', dest, '·', Object.keys(bank.lines || {}).length, 'voiced phrases');
