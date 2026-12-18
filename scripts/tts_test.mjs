// 第 5 步自测：发一个问题，收流式回答 + 分段 TTS 音频，测量"首字/首声"延迟并校验音频格式
import WebSocket from 'ws';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const question = process.argv[2] || '用两句话介绍一下你自己';
const URL = process.env.WS_URL || 'ws://127.0.0.1:8765/ws';
const mode = process.argv[3] === 'system' ? 'system' : 'server';

const ws = new WebSocket(URL);
const t0 = Date.now();
let firstDelta = null;
let firstAudio = null;
const segments = [];
let answer = '';

ws.on('open', () => console.log(`[ws] ${URL} connected (tts=${mode})`));
ws.on('message', (raw, isBinary) => {
  if (isBinary) return;
  let m; try { m = JSON.parse(raw.toString()); } catch { return; }
  const at = Date.now() - t0;
  if (m.type === 'ready') {
    console.log(`[ask] ${question}`);
    ws.send(JSON.stringify({ type: 'ask', text: question, tts: mode }));
  } else if (m.type === 'llm_start') {
    process.stdout.write('[llm] ');
  } else if (m.type === 'llm_delta') {
    if (firstDelta == null) firstDelta = at;
    answer += m.text;
    process.stdout.write(m.text);
  } else if (m.type === 'llm_done') {
    console.log(`\n[llm] done first=${m.firstTokenMs}ms total=${m.totalMs}ms`);
  } else if (m.type === 'tts_audio') {
    if (firstAudio == null) { firstAudio = at; console.log(`\n[tts] 首段音频 @${at}ms (服务端 firstAudioMs=${m.firstAudioMs})`); }
    const buf = Buffer.from(m.b64, 'base64');
    const isWav = buf.subarray(0, 4).toString('ascii') === 'RIFF';
    const isMp3 = (buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) || (buf[0] === 0xFF && (buf[1] & 0xE0) === 0xE0);
    const format = isWav ? 'wav' : isMp3 ? 'mp3' : 'unknown';
    const seconds = isWav ? +(((buf.length - 44) / 44100).toFixed(2)) : +(buf.length / 16000).toFixed(2);
    segments.push({ seq: m.seq, text: m.text, chars: m.chars, synthMs: m.ms, bytes: buf.length, format, estSeconds: seconds, atMs: at });
    writeFileSync(path.join(ROOT, 'data', `tts_seg_${m.seq}.${format}`), buf);
    console.log(`[tts] #${m.seq} 「${m.text}」 合成${m.ms}ms / ≈${seconds}s 音频 / ${(buf.length / 1024).toFixed(0)}KB / ${format}`);
  } else if (m.type === 'tts_error') {
    console.error(`[tts] error ${m.message}`);
  }
});

const done = setTimeout(() => finish(), 60000);
function finish() {
  clearTimeout(done);
  const totalAudio = segments.reduce((a, s) => a + s.estSeconds, 0);
  console.log('\n' + JSON.stringify({
    ok: mode === 'system' ? true : segments.length > 0 && segments.every((s) => s.format !== 'unknown'),
    mode,
    question,
    answer,
    firstTokenMs: firstDelta,
    firstAudioMs: firstAudio,
    segments: segments.length,
    totalAudioSeconds: +totalAudio.toFixed(2),
    avgSynthMs: Math.round(segments.reduce((a, s) => a + s.synthMs, 0) / (segments.length || 1)),
    segmentsDetail: segments,
  }, null, 2));
  ws.close();
  process.exit(0);
}