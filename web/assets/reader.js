import { createVoice } from './local-speech.js';

const digits = '零一二三四五六七八九';
function integer(s) {
  const str = String(s);
  if (str.length > 4 || str.startsWith('0')) return [...str].map((c) => digits[+c]).join('');
  let out = '',
    zero = false;
  for (const [i, ch] of [...str].entries()) {
    const n = +ch,
      place = str.length - i - 1;
    if (!n) {
      zero = true;
      continue;
    }
    if (zero && out) out += '零';
    zero = false;
    if (!(n === 1 && place === 1 && !out)) out += digits[n];
    out += ' 十百千'[place].trim();
  }
  return out || '零';
}
export function spokenText(input) {
  return String(input)
    .normalize('NFKC')
    .replace(/(\d{1,2}):(\d{2})(?::(\d{2}))?/g, (_, hours, minutes, seconds) => {
      let text = integer(String(+hours)) + '点';
      if (+minutes) text += integer(minutes) + '分';
      if (+seconds) text += integer(seconds) + '秒';
      return text;
    })
    .replace(/(\d{4})年/g, (_, n) => [...n].map((ch) => digits[+ch]).join('') + '年')
    .replace(
      /(\d+)(?:\.(\d+))?(%?)/g,
      (_, a, b, percent) =>
        (percent ? '百分之' : '') + integer(a) + (b ? '点' + [...b].map((c) => digits[+c]).join('') : ''),
    );
}

// A sentence is short enough to bound both the generated frame count and
// CPU time. Clips matched before splitting keep natural pauses and prosody.
export function chunks(raw) {
  const source = spokenText(raw)
    .replace(/[【】<>_*#`~]/g, ' ')
    .trim();
  const out = [];
  for (let phrase of source.split(/(?<=[。！？!?；;\n])/u)) {
    let chunk = '',
      weight = 0;
    function flush() {
      const text = chunk.trim();
      if (/[\p{Script=Han}\dA-Za-z]/u.test(text)) out.push(/[。？！.!?,，]$/.test(text) ? text : text + '。');
      chunk = '';
      weight = 0;
    }
    for (const c of phrase) {
      const w = /[A-Za-z]/.test(c) ? 3 : 1;
      if (weight + w > 26) flush();
      chunk += c;
      weight += w;
      if (weight > 10 && /[，、,：:]/.test(c)) flush();
    }
    flush();
  }
  return out;
}
export function reader({ status, prepare, play, finish }) {
  let epoch = 0,
    serial = Promise.resolve(),
    pending = 0;
  const cache = new Map();
  const synthesizer = createVoice((note) => {
    if (pending) status(note);
  });
  let bank = window.__bailiVoice || {};
  delete window.__bailiVoice;
  const library = window.BAILI_SITE
    ? fetch('./clips.json')
        .then((res) => res.json())
        .then((lines) => {
          bank.lines = lines;
        })
        .catch(() => {})
    : window.BUNDLED
      ? Promise.resolve()
      : Promise.all(
          ['baili-lines', 'reference-audio'].map((file) => {
            const path = './assets/' + file + '.js';
            return import(path)
              .then((data) => {
                Object.assign(bank, data);
              })
              .catch(() => {});
          }),
        );
  function stop() {
    epoch++;
    serial = Promise.resolve();
    pending = 0;
    synthesizer.cancel();
  }
  function speak(input, { original = false, useClips = true } = {}) {
    const n = epoch;
    pending++;
    prepare();
    const render = async () => {
      if (n !== epoch) return;
      await library;
      if (n !== epoch) return;
      if (original && !bank.reference) throw Error('没有找到本地人声片段。');
      const audio = original ? bank.reference : useClips && bank.lines?.[input];
      if (typeof audio === 'string') {
        status(original ? '原录音 · 日语片段' : '白璃 · 中文配音');
        await play({ text: input, b64: audio, local: true, original });
        return;
      }
      const units = chunks(input);
      if (!units.length) throw Error('请输入一段中文再试。');
      for (const [i, text] of units.entries()) {
        if (n !== epoch) return;
        let pcm = cache.get(text);
        if (!pcm) {
          status(
            units.length > 1 ? '正在准备第 ' + (i + 1) + ' / ' + units.length + ' 句' : '正在准备本地音色…',
          );
          pcm = await synthesizer.generate(text);
          if (n !== epoch) return;
          if (cache.size >= 18) cache.delete(cache.keys().next().value);
          cache.set(text, pcm);
        }
        status('白璃 · 本地合成' + (units.length > 1 ? ' ' + (i + 1) + ' / ' + units.length : ''));
        await play({ pcm, text, local: true });
      }
    };
    serial = serial
      .then(render)
      .catch((err) => {
        if (n !== epoch || err.name === 'AbortError') return;
        status(
          err.message?.includes('voice') || /中文|录音/.test(err.message)
            ? err.message
            : '朗读没有完成，请检查浏览器版本和音色包。',
          true,
        );
        console.warn('本地朗读', err.message);
      })
      .finally(() => {
        if (n === epoch && --pending === 0) finish();
      });
    return serial;
  }
  return {
    speak,
    stop,
    warmup: synthesizer.warmup,
    busy: () => pending > 0,
    ready: () => library.then(() => !!bank.lines),
    forget: () => cache.clear(),
  };
}
