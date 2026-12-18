// ASR sidecar 端到端自测：把一个 16k/单声道/16bit WAV 按 100ms 帧喂给 asr/worker.py，
// 记录 VAD 起止、识别文本、端到端延迟（含 IPC），验证第 3 步整条链路。
// 用法: node scripts/asr_stream_test.mjs [wav文件] [模型] [--realtime]
import { spawn } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const wavPath = process.argv[2] || path.join(ROOT, "data", "asr_fixture.wav");
const model = process.argv[3] || "base";
const realtime = process.argv.includes("--realtime");

if (!existsSync(wavPath)) {
  console.error(`缺少测试音频: ${wavPath}`);
  process.exit(2);
}

// --- 解析 WAV，取出 16bit PCM 数据 ---
const buf = readFileSync(wavPath);
let off = 12;
let fmt = null;
let dataOff = -1;
let dataLen = 0;
while (off + 8 <= buf.length) {
  const id = buf.toString("ascii", off, off + 4);
  const size = buf.readUInt32LE(off + 4);
  if (id === "fmt ") fmt = buf.subarray(off + 8, off + 8 + size);
  if (id === "data") { dataOff = off + 8; dataLen = size; }
  off += 8 + size + (size % 2);
}
if (!fmt || dataOff < 0) { console.error("WAV 结构不认识"); process.exit(2); }
const channels = fmt.readUInt16LE(2);
const sampleRate = fmt.readUInt32LE(4);
const bits = fmt.readUInt16LE(14);
if (channels !== 1 || sampleRate !== 16000 || bits !== 16) {
  console.error(`需要 16k/单声道/16bit，实际 ${sampleRate}Hz/${channels}ch/${bits}bit`);
  process.exit(2);
}
const pcm = buf.subarray(dataOff, dataOff + dataLen);
const FRAME = 3200; // 1600 samples * 2 bytes = 100ms
const totalFrames = Math.floor(pcm.length / FRAME);

const py = path.join(ROOT, ".venv", "Scripts", "python.exe");
const child = spawn(py, [path.join(ROOT, "asr", "worker.py")], {
  cwd: ROOT,
  env: {
    ...process.env,
    ASR_MODEL: model,
    HF_ENDPOINT: "https://hf-mirror.com",
    HF_HOME: process.env.HF_HOME || path.join(ROOT, "data", ".cache", "hf"),
    PYTHONIOENCODING: "utf-8",
    PYTHONUNBUFFERED: "1",
  },
  stdio: ["pipe", "pipe", "pipe"],
});

child.stderr.on("data", (d) => process.stderr.write(`[py] ${d}`));
child.stdin.on("error", (e) => { if (e.code !== "EOF" && e.code !== "EPIPE") console.error("[stdin]", e.message); });
child.stdin.on("error", () => {});

const t0 = Date.now();
const events = [];
let feedDoneAt = null;
let readyAt = null;
let results = [];
let sentFrames = 0;

let rl = "";
child.stdout.on("data", (d) => {
  rl += d.toString("utf8");
  let i;
  while ((i = rl.indexOf("\n")) >= 0) {
    const line = rl.slice(0, i).trim();
    rl = rl.slice(i + 1);
    if (!line) continue;
    let m;
    try { m = JSON.parse(line); } catch { continue; }
    const at = Date.now() - t0;
    if (m.type === "ready") readyAt = at;
    if (m.type === "vad" || m.type === "asr_final" || m.type === "asr_empty" || m.type === "error") {
      events.push({ ...m, atMs: at });
      if (m.type === "asr_final") results.push({ ...m, e2eMs: at, afterFeedMs: feedDoneAt ? at - (feedDoneAt - t0) : null });
    }
    if (m.type === "error") console.error("[worker error]", m.message);
  }
});

async function feed() {
  const gap = realtime ? 100 : 0;
  for (let f = 0; f < totalFrames; f++) {
    const slice = pcm.subarray(f * FRAME, (f + 1) * FRAME);
    child.stdin.write(JSON.stringify({ type: "audio", seq: f + 1, pcm: slice.toString("base64") }) + "\n");
    sentFrames++;
    if (gap) await new Promise((r) => setTimeout(r, gap));
  }
  // 补 1.5s 静音，逼 VAD 收尾（真实场景是用户停止说话）
  const silence = Buffer.alloc(FRAME);
  for (let f = 0; f < 15; f++) {
    child.stdin.write(JSON.stringify({ type: "audio", seq: totalFrames + f + 1, pcm: silence.toString("base64") }) + "\n");
    if (gap) await new Promise((r) => setTimeout(r, gap));
  }
  feedDoneAt = Date.now();
}

const timeout = setTimeout(() => {
  console.error("超时：worker 没有正常收尾");
  child.kill();
  process.exit(1);
}, 240000);

// 1) 等模型加载完（base 在 i7-6700HQ 上约 2s，首次下载会更久）
while (!readyAt && Date.now() - t0 < 180000) {
  await new Promise((r) => setTimeout(r, 100));
}
if (!readyAt) { console.error("worker 未就绪"); child.kill(); process.exit(1); }

// 2) 喂音频
await feed();

// 3) 等最后一条 asr_final 之后稳定 2s
let lastCount = -1;
let stable = 0;
const feedDoneAtAbs = Date.now();
while (stable < 20) {
  await new Promise((r) => setTimeout(r, 100));
  if (results.length === lastCount) stable++; else { stable = 0; lastCount = results.length; }
  if (Date.now() - feedDoneAtAbs > 90000) break;
}
clearTimeout(timeout);
child.stdin.write(JSON.stringify({ type: "shutdown" }) + "\n");
child.stdin.end();
await new Promise((r) => setTimeout(r, 300));
child.kill();

const audioSec = +(pcm.length / 32000).toFixed(2);
const report = {
  ok: results.length > 0 && results.every((r) => r.text && r.text.trim()),
  file: path.basename(wavPath),
  model,
  mode: realtime ? "realtime(100ms/帧)" : "as-fast-as-possible",
  audioSeconds: audioSec,
  framesSent: sentFrames,
  modelLoadMs: readyAt,
  utteranceCount: results.length,
  texts: results.map((r) => r.text),
  finals: results.map((r) => ({
    seq: r.seq, text: r.text, segmentText: r.segmentText,
    speechMs: r.speechMs, asrSeconds: r.asrSeconds, rtf: r.rtf,
    totalMs: r.totalMs, e2eMsAfterFeed: r.afterFeedMs,
  })),
  vadEvents: events.filter((e) => e.type === "vad").map((e) => ({ event: e.event, seq: e.seq, atMs: e.atMs })),
};
console.log(JSON.stringify(report, null, 2));
process.exit(report.ok ? 0 : 1);