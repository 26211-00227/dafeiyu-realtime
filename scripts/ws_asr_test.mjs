// WS 级端到端自测：模拟浏览器 → 服务端(ws) → ASR sidecar → 回到客户端
// 用法: node scripts/ws_asr_test.mjs [wav文件] [--url ws://127.0.0.1:8765/ws]
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import WebSocket from 'ws';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const args = process.argv.slice(2);
const wavPath = args.find((a) => a.endsWith('.wav')) || path.join(ROOT, 'data', 'asr_fixture.wav');
const urlArgIdx = args.indexOf('--url');
const URL = urlArgIdx >= 0 ? args[urlArgIdx + 1] : 'ws://127.0.0.1:8765/ws';
const gapMs = Number(process.env.FRAME_GAP_MS || 100);

if (!existsSync(wavPath)) { console.error(`缺少 wav: ${wavPath}`); process.exit(2); }

const buf = readFileSync(wavPath);
let off = 12, dataOff = -1, dataLen = 0, fmt = null;
while (off + 8 <= buf.length) {
  const id = buf.toString('ascii', off, off + 4);
  const size = buf.readUInt32LE(off + 4);
  if (id === 'fmt ') fmt = buf.subarray(off + 8, off + 8 + size);
  if (id === 'data') { dataOff = off + 8; dataLen = size; }
  off += 8 + size + (size % 2);
}
if (!fmt || dataOff < 0) { console.error('WAV 结构不认识'); process.exit(2); }
if (fmt.readUInt16LE(2) !== 1 || fmt.readUInt32LE(4) !== 16000 || fmt.readUInt16LE(14) !== 16) {
  console.error('需要 16k/单声道/16bit wav'); process.exit(2);
}
const pcm = buf.subarray(dataOff, dataOff + dataLen);
const FRAME = 3200;
const frames = Math.floor(pcm.length / FRAME);

const ws = new WebSocket(URL);
const t0 = Date.now();
const finals = [];
const events = [];
let readyAt = null, asrReadyAt = null, feedDoneAt = null;

ws.on('open', () => console.log(`[ws] connected ${URL}`));
ws.on('message', (raw, isBinary) => {
  if (isBinary) return;
  let m; try { m = JSON.parse(raw.toString()); } catch { return; }
  const at = Date.now() - t0;
  if (m.type === 'ready') { readyAt = at; ws.send(JSON.stringify({ type: 'asr_status' })); }
  else if (m.type === 'asr_status') {
    console.log(`[asr] ready=${m.ready} model=${m.model}${m.lastError ? ' err=' + m.lastError : ''}`);
    if (m.ready && asrReadyAt == null) asrReadyAt = at;
  }
  else if (m.type === 'asr_ready') { asrReadyAt = at; console.log(`[asr] ready model=${m.model} load=${m.loadSeconds}s`); }
  else if (m.type === 'vad') { events.push({ ...m, at }); }
  else if (m.type === 'asr_final') {
    finals.push({ ...m, at });
    console.log(`[asr] final: ${m.text}  (speech ${m.speechMs}ms, asr ${m.asrSeconds}s, RTF ${m.rtf})`);
  } else if (m.type === 'asr_empty') { events.push({ type: 'asr_empty', at }); }
  else if (m.type === 'asr_down') console.log('[asr] down');
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

ws.on('open', async () => {
  // 等 ASR 就绪
  const waitStart = Date.now();
  while (!asrReadyAt && Date.now() - waitStart < 60000) await sleep(100);
  ws.send(JSON.stringify({ type: 'asr_on' }));
  for (let f = 0; f < frames; f++) {
    ws.send(pcm.subarray(f * FRAME, (f + 1) * FRAME));
    if (gapMs) await sleep(gapMs);
  }
  const silence = Buffer.alloc(FRAME);
  for (let f = 0; f < 12; f++) { ws.send(silence); if (gapMs) await sleep(gapMs); }
  feedDoneAt = Date.now() - t0;
  ws.send(JSON.stringify({ type: 'audio_summary' }));

  const waitEnd = Date.now();
  let last = -1, stable = 0;
  while (stable < 20 && Date.now() - waitEnd < 90000) {
    await sleep(100);
    if (finals.length === last) stable++; else { stable = 0; last = finals.length; }
  }
  const audioSec = +((pcm.length / 32000).toFixed(2));
  const report = {
    ok: finals.length > 0,
    url: URL,
    file: path.basename(wavPath),
    audioSeconds: audioSec,
    framesSent: frames,
    asrReadyAtMs: asrReadyAt,
    feedDoneAtMs: feedDoneAt,
    finials: finals.map((f) => ({
      text: f.text, segmentText: f.segmentText, speechMs: f.speechMs,
      asrSeconds: f.asrSeconds, rtf: f.rtf, arrivedAtMs: f.at,
      latencyAfterFeedMs: feedDoneAt != null ? f.at - feedDoneAt : null,
    })),
    vadEvents: events.map((e) => ({ type: e.type, event: e.event, seq: e.seq, at: e.at })),
  };
  console.log(JSON.stringify(report, null, 2));
  ws.close();
  process.exit(report.ok ? 0 : 1);
});

ws.on('error', (e) => { console.error('[ws] error', e.message); process.exit(1); });