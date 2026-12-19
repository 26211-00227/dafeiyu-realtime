import assert from 'node:assert/strict';
import { chunks, spokenText } from '../web/assets/reader.js';
import { modelEndpoint } from '../web/assets/online.js';
import { webMicrophone } from '../web/assets/microphone.js';
import { articulation } from '../web/assets/articulation.js';
assert.equal(
  spokenText('2026年11月20日，07:05有25分钟，完成了70.5%'),
  '二零二六年十一月二十日,七点零五分有二十五分钟,完成了百分之七十点五',
);
assert.equal(spokenText('1001，3200，12:00'), '一千零一,三千二百,十二点');
const unit = '今天一起复习物流工程和数学。';
assert.ok(chunks(unit.repeat(10)).every((x) => x.length < 28));
assert.deepEqual(chunks('  ## ✨'), []);
assert.equal(modelEndpoint('https://example.invalid/v1').pathname, '/v1/chat/completions');
for (const url of [
  'javascript:alert(1)',
  'http://example.invalid',
  'https://abc:secret@example.invalid/api',
  'https://example.invalid/?key=test',
])
  assert.throws(() => modelEndpoint(url));
const data = new Uint8Array(1024).fill(128),
  fft = new Float32Array(512).fill(-110);
assert.equal(articulation(data, fft, 24000).opening, 0);
data.fill(147);
fft[18] = -28;
assert.ok(articulation(data, fft, 24000).rounded > 0.4);
fft[102] = -23;
assert.ok(articulation(data, fft, 24000).wide > 0.4);

// Model the lifecycle without a real microphone or any network.
let slots = [],
  now,
  starts = 0,
  heard = [],
  busy = false,
  allow = false;
globalThis.document = new EventTarget();
globalThis.window = new EventTarget();
globalThis.setTimeout = (fn) => {
  slots.push(fn);
  return slots.length;
};
globalThis.clearTimeout = (id) => {
  if (id) slots[id - 1] = null;
};
const advance = () => {
  for (const job of slots.splice(0)) job?.();
};
window.SpeechRecognition = class {
  start() {
    starts++;
    now = this;
  }
  abort() {
    this.onend();
  }
  sentence(text) {
    this.onresult({ results: [[{ transcript: text }]] });
    this.onend();
  }
};
const mic = webMicrophone({
  busy: () => busy,
  prepare: () => {},
  heard: (t) => {
    busy = true;
    heard.push(t);
  },
  show: () => {},
  hint: () => {},
  consent: () => allow,
});
mic.start(true);
assert.equal(starts, 0);
allow = true;
mic.start(true);
assert.equal(starts, 1);
now.sentence('给我比个心');
advance();
assert.equal(starts, 1);
busy = false;
advance();
assert.equal(starts, 2);
now.sentence('飞吻，然后拜拜');
busy = false;
advance();
assert.equal(starts, 3);
now.sentence('结束对话');
advance();
assert.equal(starts, 3);
assert.deepEqual(heard, ['给我比个心', '飞吻，然后拜拜']);
mic.start(true);
now.onerror({ error: 'not-allowed' });
advance();
assert.equal(mic.active(), false);
mic.start(true);
document.hidden = true;
document.dispatchEvent(new Event('visibilitychange'));
advance();
assert.equal(mic.active(), false);
console.log(
  'PASS local speech chunking, vowel shapes, URL checks and simulated continuous speech consent, pause, resume and stop',
);

// A partial recognition may cancel playback, but may never submit a partial question.
document.hidden = false;
let partial = '',
  interrupts = 0,
  turns = [],
  preparations = 0;
busy = false;
const live = webMicrophone({
  busy: () => busy,
  prepare: () => {
    busy = false;
    preparations++;
  },
  heard: (text) => {
    turns.push(text);
    busy = true;
  },
  consent: () => true,
  show: () => {},
  hint: () => {},
  allowInterruption: () => true,
  interrupt: () => {
    busy = false;
    interrupts++;
  },
  interim: (t) => {
    partial = t;
  },
});
live.start(true);
now.sentence('什么是导数');
advance();
assert.equal(live.listening(), true);
const part = (t) => now.onresult({ results: [Object.assign([{ transcript: t }], { isFinal: false })] });
part('举');
part('举个');
assert.equal(interrupts, 1);
assert.equal(partial, '举个');
assert.deepEqual(turns, ['什么是导数']);
now.sentence('举个例子');
assert.deepEqual(turns, ['什么是导数', '举个例子']);
live.resumeNow();
assert.equal(preparations, 2);
assert.equal(live.listening(), true);
live.stop();
advance();
assert.equal(live.active(), false);
console.log('PASS headset interruption, final-only submission, button interruption and stop');
