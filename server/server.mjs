// 最小 WebSocket 骨架：健康检查 + WS 回声 + 本地 ASR sidecar（faster-whisper）
// 跑：node server/server.mjs   （默认 http://127.0.0.1:8765）
import {handleTool, visionInfo} from './tools.mjs';
import './env.mjs';                 // 先加载 .env，后面的模块才能读到 key
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { WebSocketServer } from 'ws';
import { fileURLToPath } from 'node:url';
import { streamChat, llmInfo } from './llm.mjs';
import { tts, ttsInfo } from './tts.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT || 8765);
const CLIENT_IDLE_MS = Number(process.env.CLIENT_IDLE_MS || 300000); // 5 分钟空闲才断，避开"24秒自动断开"的坑
// ── 运行计数（给 /health 和稳定性测试看）──
const counters = { asrRestarts: 0, llmErrors: 0, ttsErrors: 0, turns: 0 };

const ASR_ENABLED = process.env.ASR_ENABLED !== '0';
const ASR_MODEL = process.env.ASR_MODEL || 'base';
const PYTHON = process.env.PYTHON_BIN || path.join(ROOT, '.venv', 'Scripts', 'python.exe');

// ── 边说边合成：LLM 吐字 → 按标点切句 → TTS → 推给前端 ──────
const HARD_PUNCT = /[。！？!?；;\n]/;
const SOFT_PUNCT = /[，,、：:]/;

function bumpSpeaker(ws, t0) {
  ws.speaker = {
    gen: ((ws.speaker?.gen) || 0) + 1,
    buf: '',
    ttsSeq: 0,
    t0,
    firstAudioMs: null,
  };
  return ws.speaker;
}

async function speakToClient(ws, text, tag = 'llm') {
  const piece = String(text || '').trim();
  if (!piece || !ws.speaker) return;
  const speaker = ws.speaker;
  const t0 = ws.speaker.t0;
  try {
    const r = await tts.speak(piece);
    if (!r || ws.readyState !== 1) return;
    if (ws.speaker !== speaker || speaker.cancelled) return;              // 期间被打断，丢掉这段音频
    const seq = ++ws.speaker.ttsSeq;
    if (ws.speaker.firstAudioMs == null) {
      ws.speaker.firstAudioMs = Date.now() - t0;
      console.log(`[tts] 首段音频就绪 ${ws.speaker.firstAudioMs}ms(${r.ms}ms 合成)`);
    }
    ws.send(JSON.stringify({
      type: 'tts_audio',
      seq,
      tag,
      text: piece,
      b64: r.wav.toString('base64'),
      bytes: r.wav.length,
      ms: r.ms,
      chars: r.chars,
      marks: r.marks || [],
      firstAudioMs: ws.speaker.firstAudioMs,
    }));
  } catch (e) {
    if(ws.speaker!==speaker || speaker.cancelled)return;
    counters.ttsErrors += 1;
    console.error('[tts] speak error:', e.message);
    if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'tts_error', message: e.message }));
  }
}

/** 从流式文本里切出可以马上念的片段 */
function drainReady(ws, isFinal = false) {
  if (!ws.speaker) return;
  let buf = ws.speaker.buf;
  for (;;) {
    const hardIdx = buf.search(HARD_PUNCT);
    if (hardIdx >= 0) {
      const piece = buf.slice(0, hardIdx + 1);
      buf = buf.slice(hardIdx + 1);
      ws.speaker.buf = buf;
      speakToClient(ws, piece, 'llm');
      continue;
    }
    // 没有句末标点：太长就先在逗号处切，保证尽早出声
    if (buf.length >= 22) {
      const softIdx = buf.search(SOFT_PUNCT);
      if (softIdx >= 0) {
        const piece = buf.slice(0, softIdx + 1);
        buf = buf.slice(softIdx + 1);
        ws.speaker.buf = buf;
        speakToClient(ws, piece, 'llm');
        continue;
      }
    }
    break;
  }
  if (isFinal) {
    const rest = ws.speaker.buf.trim();
    ws.speaker.buf = '';
    if (rest) speakToClient(ws, rest, 'llm');
  }
}
const asr = {
  proc: null,
  ready: false,
  model: ASR_MODEL,
  rl: '',
  restartDelay: 1000,
  lastError: null,
};

function broadcast(obj) {
  const line = JSON.stringify(obj);
  for (const ws of wss.clients) {
    if(['vad','asr_final','asr_empty'].includes(obj.type)&&!ws.asrOn)continue;
    if (ws.readyState === 1) ws.send(line);
  }
}

function startAsr() {
  if (!ASR_ENABLED) { console.log('[asr] 已禁用（ASR_ENABLED=0）'); return; }
  if (asr.proc) return;
  console.log(`[asr] 启动 worker: ${ASR_MODEL}`);
  const proc = spawn(PYTHON, [path.join(ROOT, 'asr', 'worker.py')], {
    cwd: ROOT,
    env: {
      ...process.env,
      ASR_MODEL,
      PYTHONIOENCODING: 'utf-8',
      PYTHONUNBUFFERED: '1',
      HF_ENDPOINT: process.env.HF_ENDPOINT || 'https://hf-mirror.com',
      HF_HOME: process.env.HF_HOME || path.join(ROOT, 'data', '.cache', 'hf'),
    },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  asr.proc = proc;
  proc.on('error',err=>{asr.lastError=err.message;asr.proc=null;asr.ready=false;});
  asr.ready = false;
  asr.rl = '';

  proc.stdin.on('error', () => {});
  proc.stderr.on('data', (d) => {
    const s = d.toString('utf8').trim();
    if (!s) return;
    asr.lastError = s.slice(0, 400);
    console.error(`[asr:py] ${s}`);
  });
  proc.stdout.on('data', (d) => {
    asr.rl += d.toString('utf8');
    let i;
    while ((i = asr.rl.indexOf('\n')) >= 0) {
      const line = asr.rl.slice(0, i).trim();
      asr.rl = asr.rl.slice(i + 1);
      if (!line) continue;
      let m; try { m = JSON.parse(line); } catch { continue; }
      if (m.type === 'ready') {
        asr.ready = true;
        asr.restartDelay = 1000;
        console.log(`[asr] ready model=${m.model} load=${m.loadSeconds}s`);
        broadcast({ type: 'asr_ready', model: m.model, loadSeconds: m.loadSeconds });
      } else if (m.type === 'vad') {
        if (m.event === 'start') globalThis.__utterPeak = 0;
        broadcast({ type: 'vad', event: m.event, seq: m.seq, speechMs: m.speechMs ?? null });
      } else if (m.type === 'asr_final') {
        console.log(`[asr] (${m.asrSeconds}s / RTF ${m.rtf} / 峰值rms ${(globalThis.__utterPeak || 0).toFixed(4)})`);
        broadcast({ type: 'asr_final', ...m });
      } else if (m.type === 'asr_empty') {
        broadcast({ type: 'asr_empty', seq: m.seq });
      } else if (m.type === 'error') {
        console.error(`[asr] worker error: ${m.message}`);
        broadcast({ type: 'asr_error', message: m.message });
      }
    }
  });
  proc.on('exit', (code, sig) => {
    counters.asrRestarts += 1;
    console.log(`[asr] worker 退出 code=${code} sig=${sig}`);
    asr.proc = null;
    asr.ready = false;
    broadcast({ type: 'asr_down', code });
    const delay = asr.restartDelay;
    asr.restartDelay = Math.min(15000, asr.restartDelay * 2);
    setTimeout(startAsr, delay);
  });
}

function asrFeed(seq, buf) {
  if (!asr.proc || !asr.ready) return false;
  if (asr.proc.stdin.writableLength > 4 * 1024 * 1024) return false; // 背压保护
  asr.proc.stdin.write(JSON.stringify({ type: 'audio', seq, pcm: buf.toString('base64') }) + '\n');
  return true;
}

startAsr();
tts.start();

const STATIC = {
  '/': ['web/index.html', 'text/html; charset=utf-8'],
  '/app.js': ['web/app.js', 'text/javascript; charset=utf-8'],
  '/pcm-worklet.js': ['web/pcm-worklet.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['web/style.css', 'text/css; charset=utf-8'],
  '/avatar.js': ['web/avatar.js', 'text/javascript; charset=utf-8'],
  '/live2d.js': ['web/live2d.js', 'text/javascript; charset=utf-8'],
  '/assets/avatar.jpg': ['web/assets/avatar.jpg', 'image/jpeg'],
  '/assets/layers/layers.json': ['web/assets/layers/layers.json', 'application/json; charset=utf-8'],
  '/assets/layers/head.webp': ['web/assets/layers/head.webp', 'image/webp'],
  '/assets/layers/hair_l.webp': ['web/assets/layers/hair_l.webp', 'image/webp'],
  '/assets/layers/hair_r.webp': ['web/assets/layers/hair_r.webp', 'image/webp'],
  '/test.wav': ['data/asr_fixture.wav', 'audio/wav'],
};

const server = http.createServer((req, res) => {
  if(!['127.0.0.1','localhost'].some(h=>req.headers.host===h+':'+PORT)){res.writeHead(403);res.end();return;}
  const url = new URL(req.url, 'http://localhost');
  if(['/vision','/office'].includes(url.pathname))return handleTool(req,res,url.pathname,PYTHON);
  if (url.pathname === '/health') {
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({
      ok: true,
      uptimeSec: Math.round(process.uptime()),
      rssMB: Math.round(process.memoryUsage().rss / 1048576),
      clients: wss?.clients.size ?? 0,
      counters,
      asr: { enabled: ASR_ENABLED, ready: asr.ready, model: asr.model, lastError: asr.lastError },
      llm: llmInfo, vision: visionInfo(),
      tts: { ...ttsInfo, ready: tts.ready, count: tts.stats.count, lastError: tts.lastError },
    }));
    return;
  }
  // 通用静态：/assets/** 与 /vendor/**（Live2D 模型、纹理、第三方库）
  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/vendor/') || /^\/voice\/[a-z]+(?:-\d+)?\.js$/.test(url.pathname)) {
    let rel;
    try{rel=decodeURIComponent(url.pathname).replace(/^\/+/,'');if(rel.includes('\0'))throw Error();}
    catch{res.writeHead(400);res.end();return;}
    const webRoot = path.join(ROOT, 'web');
    const file = path.normalize(path.join(webRoot, rel));
    if (!file.startsWith(webRoot+path.sep)) { res.writeHead(403); res.end('forbidden'); return; }
    const MIME = {
      '.html': 'text/html; charset=utf-8',
      '.js': 'text/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
      '.png': 'image/png',
      '.webp': 'image/webp',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.moc3': 'application/octet-stream',
      '.svg': 'image/svg+xml',
    };
    const ext = path.extname(file).toLowerCase();
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404); res.end('not found'); return; }
      res.writeHead(200, { 'content-type': MIME[ext] || 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(buf);
    });
    return;
  }

  const hit = STATIC[url.pathname];
  if (hit) {
    const file = path.join(ROOT, hit[0]);
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404); res.end('not found'); return; }
      res.writeHead(200, { 'content-type': hit[1], 'cache-control': 'no-store' });
      res.end(buf);
    });
    return;
  }
  res.writeHead(404); res.end('not found');
});

const wss = new WebSocketServer({ server, path: '/ws',
  verifyClient:({origin,req})=>!origin||['localhost','127.0.0.1'].some(h=>origin==='http://'+h+':'+PORT&&req.headers.host===h+':'+PORT)
});

wss.on('connection', (ws, req) => {
  const t0 = Date.now();
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  const ua = req.headers['user-agent'] || '';
  const who = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : ua.slice(0, 24);
  ws.clientTag = who;
  console.log(`[ws] connect ${req.socket.remoteAddress} client=${who}`);
  ws.send(JSON.stringify({ type: 'hello', ts: Date.now(), note: 'loopback skeleton v0.1' }));

  ws.on('message', (data, isBinary) => {
    if (isBinary) {
      // 收到一帧 16k / 16bit / 单声道 PCM：算电平，回给前端做可视化（接 ASR 时在这里转发给云）
      const samples = Math.floor(data.length / 2);
      let sum = 0, peak = 0;
      for (let i = 0; i < samples; i++) {
        const v = data.readInt16LE(i * 2) / 32768;
        sum += v * v;
        const a = v < 0 ? -v : v;
        if (a > peak) peak = a;
      }
      const rms = samples ? Math.sqrt(sum / samples) : 0;
      ws.audioFrames = (ws.audioFrames || 0) + 1;
      ws.audioBytes = (ws.audioBytes || 0) + data.length;
      ws.lastRms = rms;
      if (rms > (globalThis.__utterPeak || 0)) globalThis.__utterPeak = rms;
      if (ws.audioFrames % 25 === 0) {
        console.log(`[mic] frames=${ws.audioFrames} rms=${rms.toFixed(4)} peak=${peak.toFixed(3)}`);
      }
      // 转发给本地 ASR（VAD 判句在 Python 侧做）
      // 半双工门控：她在说话时抬高山门限，只放行明显更响的"真人在说话"，
      // 避免把自己的回声当成用户输入（浏览器已开 echoCancellation，这里再兜一层）
      const gate = ws.clientState === 'speaking' ? 0.045 : 0;
      if (ws.asrOn !== false && rms >= gate) asrFeed(ws.audioFrames, data);
      // 每 5 帧回一次，避免消息风暴
      if (ws.audioFrames % 5 === 1 || rms > 0.5) {
        ws.send(JSON.stringify({
          type: 'audio_metric',
          seq: ws.audioFrames,
          samples,
          rms: Number(rms.toFixed(4)),
          peak: Number(peak.toFixed(4)),
          bytes: data.length,
          totalBytes: ws.audioBytes,
          ts: Date.now(),
        }));
      }
      return;
    }
    let msg;
    try { msg = JSON.parse(data.toString()); } catch { return; }
    if (msg.type === 'ping') {
      ws.send(JSON.stringify({ type: 'pong', ts: Date.now(), echo: msg.ts ?? null }));
      return;
    }
    if (msg.type === 'text') {
      ws.send(JSON.stringify({ type: 'echo', text: msg.text ?? '', rtt: Date.now() - t0 }));
      return;
    }
    if (msg.type === 'audio_summary') {
      ws.send(JSON.stringify({
        type: 'audio_summary_ack',
        frames: ws.audioFrames || 0,
        bytes: ws.audioBytes || 0,
        seconds: Number(((ws.audioBytes || 0) / 32000).toFixed(2)),
        lastRms: Number((ws.lastRms || 0).toFixed(4)),
      }));
      return;
    }
    if (msg.type === 'asr_on') {
      for(const other of wss.clients)if(other!==ws)other.asrOn=false;
      ws.asrOn = true;
      console.log(`[ws] asr_on browser=${msg.browser || '?'} url=${msg.url || '?'} mic=${msg.mic || '?'}`);
      ws.send(JSON.stringify({ type: 'asr_state', on: true }));
      return;
    }
    if (msg.type === 'asr_off') { ws.asrOn = false; ws.send(JSON.stringify({ type: 'asr_state', on: false })); return; }
    if (msg.type === 'asr_reset') {
      asr.proc?.stdin.write(JSON.stringify({ type: 'reset' }) + '\n');
      ws.send(JSON.stringify({ type: 'asr_state', reset: true }));
      return;
    }
    if (msg.type === 'asr_status') {
      ws.send(JSON.stringify({ type: 'asr_status', ready: asr.ready, model: asr.model, lastError: asr.lastError }));
      return;
    }
    if (msg.type === 'llm_status') {
      ws.send(JSON.stringify({ type: 'llm_status', ...llmInfo }));
      ws.send(JSON.stringify({ type: 'tts_status', ...ttsInfo, ready: tts.ready }));
      return;
    }
    if (msg.type === 'tts_voice') {
      const ok = tts.setVoice(msg.voice);
      ws.send(JSON.stringify({ type: 'tts_status', ...ttsInfo, ready: tts.ready, changed: ok, voice: msg.voice }));
      return;
    }
    if (msg.type === 'tts_status') {
      ws.send(JSON.stringify({ type: 'tts_status', ...ttsInfo, ready: tts.ready, lastError: tts.lastError }));
      return;
    }
    if (msg.type === 'say') {
      // 直接念一句（试听/调试用，不经过模型）
      if (msg.voice) tts.setVoice(msg.voice);
      bumpSpeaker(ws, Date.now());          // 没有 speaker 就不会合成，这里补上
      speakToClient(ws, String(msg.text || ''), 'manual');
      return;
    }
    if (msg.type === 'state') {
      ws.clientState = String(msg.value || '');
      if (ws.clientState === 'speaking') globalThis.__utterPeak = 1;  // 她在说话，抬高山门限
      return;
    }
    if (msg.type === 'interrupt') {
      // 打断：作废本连接所有未发出的 TTS 音频
      if (ws.speaker) { ws.speaker.cancelled = true; ws.speaker.gen += 1; ws.speaker.buf = ''; }
      try { ws.llmAbort?.abort(); } catch {}
      console.log('[ws] 收到打断，已作废未播音频');
      ws.send(JSON.stringify({ type: 'interrupted', ts: Date.now() }));
      return;
    }
    if (msg.type === 'ask' || msg.type === 'reaction') {
      const isReaction = msg.type === 'reaction';
      const text = isReaction
        ? '（用户用手指戳了你一下，没有开口说话）用一到两句话、口语化地回应，20 字以内，可以撒娇或者吐槽，别说"作为AI"。'
        : String(msg.text || '').trim();
      if (!text) return;
      const history=Array.isArray(msg.history)?msg.history.slice(-24)
        .filter(m=>m&&['assistant','user'].includes(m.role)&&typeof m.content==='string')
        .map(m=>({role:m.role,content:m.content.slice(0,1600)})):ws.history||[];
      const facts=Array.isArray(msg.facts)?msg.facts.filter(f=>typeof f==='string').slice(-30).map(f=>f.slice(0,240)):[];
      try { ws.llmAbort?.abort(); } catch {}
      const ctrl = new AbortController();
      ws.llmAbort = ctrl;
      // 25 秒硬超时：模型不回就中断，交给 catch 里的降级话术
      const llmTimer = setTimeout(() => {
        try { ctrl.abort(new Error('llm timeout 25s')); } catch {}
      }, 25000);
      counters.turns += 1;
      ws.send(JSON.stringify({ type: 'llm_start', text: isReaction ? '（戳了她一下）' : text, provider: llmInfo.provider, model: llmInfo.model }));
      // 前端选"系统音"（含本地/自然）时由浏览器自己念，服务端不再合成
      if (msg.tts !== 'server') ws.speaker = null;
      else bumpSpeaker(ws, Date.now());
      streamChat({
        persona: msg.persona,
        facts, messages: [...history, { role: 'user', content: text }],
        signal: ctrl.signal,
        onDelta: (d) => {
          if(ctrl.signal.aborted)return;
          if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'llm_delta', text: d }));
          if (ws.speaker) { ws.speaker.buf += d; drainReady(ws); }
        },
        onDone: (info) => {
          clearTimeout(llmTimer);
          if(ctrl.signal.aborted)return;
          if(!isReaction&&!Array.isArray(msg.history))ws.history=[...history,{role:'user',content:text},{role:'assistant',content:info.text}].slice(-24);
          drainReady(ws, true);
          console.log(`[llm] first=${info.firstTokenMs}ms total=${info.totalMs}ms (${info.provider})`);
          if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'llm_done', ...info, firstAudioMs: ws.speaker?.firstAudioMs ?? null }));
        },
      }).catch((e) => {
        clearTimeout(llmTimer);
        if(ws.llmAbort!==ctrl||ctrl.signal.reason?.name==='AbortError')return;
        counters.llmErrors += 1;
        console.error('[llm] error', e.message);
        if (ws.readyState === 1) {
          ws.send(JSON.stringify({ type: 'llm_error', message: e.message }));
          // 降级话术：模型挂了也要能说话
          const fallback = '我这边网络有点卡，刚才那句没接上，你再说一遍？';
          ws.send(JSON.stringify({ type: 'llm_start', text: '', provider: 'fallback', model: 'local' }));
          ws.send(JSON.stringify({ type: 'llm_delta', text: fallback }));
          ws.send(JSON.stringify({ type: 'llm_done', text: fallback, firstTokenMs: 0, totalMs: 0, provider: 'fallback' }));
        }
      });
      return;
    }
  });

  ws.on('close',()=>{ws.llmAbort?.abort();console.log(`[ws] close after ${Date.now() - t0}ms`)});
  ws.send(JSON.stringify({ type: 'ready', idleTimeoutMs: CLIENT_IDLE_MS }));
});

// 心跳：15s 一次，防止中间层空闲断开
const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, 15000);
wss.on('close', () => clearInterval(heartbeat));

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[http] http://127.0.0.1:${PORT}  (ws://127.0.0.1:${PORT}/ws)`);
});
