// TTS 引擎：默认用 Windows 自带 SAPI（离线、免费、单句 40~90ms）
// 备用 edge-tts（音色更好，但单句约 1.9~2.1s）；用 TTS_ENGINE=edge 切换
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PYTHON = process.env.PYTHON_BIN || path.join(ROOT, '.venv', 'Scripts', 'python.exe');

const ENGINE = (process.env.TTS_ENGINE || 'edge').toLowerCase();
let VOICE = process.env.TTS_VOICE || (ENGINE === 'sapi' ? 'Microsoft Huihui Desktop' : 'zh-CN-XiaoyiNeural');
const RATE = Number(process.env.TTS_SAPI_RATE || 2);

export const ttsInfo = { engine: ENGINE, voice: VOICE, get currentVoice() { return tts.voice || VOICE; } };

class TtsEngine {
  constructor() {
    this.proc = null;
    this.ready = false;
    this.pending = new Map();   // id -> {resolve, reject, t0}
    this.seq = 0;
    this.rl = '';
    this.queue = Promise.resolve();  // 串行化，避免并发把 SAPI 打乱
    this.lastError = null;
    this.stats = { count: 0, totalMs: 0 };
    this.restartDelay = 1000;
  }

  start() {
    if (this.proc) return;
    const args = ENGINE === 'sapi'
      ? ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(ROOT, 'tts', 'sapi_worker.ps1')]
      : [path.join(ROOT, 'tts', 'worker.py')];
    const cmd = ENGINE === 'sapi' ? 'powershell.exe' : PYTHON;

    const proc = spawn(cmd, args, {
      cwd: ROOT,
      env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUNBUFFERED: '1', TTS_VOICE: VOICE },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.proc = proc;
    proc.on('error',err=>{this.lastError=err.message; this.ready=false; this.proc=null;});
    this.rl = '';

    proc.stdin.on('error', () => {});
    proc.stderr.on('data', (d) => {
      const s = d.toString('utf8').trim();
      if (s) { this.lastError = s.slice(0, 300); console.error(`[tts] ${s.slice(0, 300)}`); }
    });
    proc.stdout.on('data', (d) => {
      this.rl += d.toString('utf8');
      let i;
      while ((i = this.rl.indexOf('\n')) >= 0) {
        const line = this.rl.slice(0, i).trim();
        this.rl = this.rl.slice(i + 1);
        if (!line) continue;
        let m; try { m = JSON.parse(line); } catch { continue; }
        if (m.type === 'ready') {
          this.ready = true;
          console.log(`[tts] ready engine=${m.engine} voice=${m.voice}`);
          // 用 JSON 协议选音色（命令行传含空格的名字会被拆开）
          const cfg = ENGINE === 'sapi'
            ? { type: 'config', voice: VOICE, rate: RATE }
            : { type: 'config', voice: VOICE, rate: process.env.TTS_RATE || '+8%' };
          try { this.proc.stdin.write(JSON.stringify(cfg) + '\n'); } catch {}
        } else if (m.type === 'config_ok') {
          this.voice = m.voice;
          console.log(`[tts] voice=${m.voice} rate=${m.rate}`);
        } else if (m.type === 'pong') {
          // 忽略
        } else if (m.id != null && this.pending.has(m.id)) {
          const item = this.pending.get(m.id);
          if (m.type === 'audio') {
            this.pending.delete(m.id);
            this.stats.count++;
            this.stats.totalMs += m.ms;
            item.resolve({ wav: Buffer.from(m.b64, 'base64'), ms: m.ms, chars: m.chars, marks: m.marks || [] });
          } else if (m.type === 'error') {
            this.pending.delete(m.id);
            item.reject(new Error(m.message));
          }
        }
      }
    });
    proc.on('exit', (code) => {
      console.log(`[tts] worker exit code=${code}，准备重启`);
      this.proc = null;
      this.ready = false;
      for (const [, item] of this.pending) item.reject(new Error('tts worker exited'));
      this.pending.clear();
      // 自愈：1s→8s 退避重拉，避免字幕有声音没有
      const delay = this.restartDelay || 1000;
      this.restartDelay = Math.min(8000, delay * 2);
      setTimeout(() => { try { this.start(); } catch (e) { console.error('[tts] restart failed', e.message); } }, delay);
    });
  }

  /** 合一句，返回 {wav, ms}；排队串行执行 */
  speak(text) {
    const clean = String(text || '').trim();
    if (!clean) return Promise.resolve(null);
    const run = () => new Promise((resolve, reject) => {
      if (!this.proc) this.start();
      const id = ++this.seq;
      this.pending.set(id, { resolve, reject, t0: Date.now() });
      const payload = JSON.stringify({ id, text: clean }) + '\n';
      this.proc.stdin.write(payload, (err) => { if (err) { this.pending.delete(id); reject(err); } });
      setTimeout(() => {
        if (this.pending.has(id)) { this.pending.delete(id); reject(new Error('tts timeout')); }
      }, 15000);
    });
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => {});
    return p;
  }

  /** 切换音色：写配置给 worker，立刻生效 */
  setVoice(name) {
    const v = String(name || '').trim();
    if (!v) return false;
    VOICE = v;
    this.voice = v;
    ttsInfo.voice = v;
    if (!this.proc) { this.start(); return true; }
    const cfg = ENGINE === 'sapi'
      ? { type: 'config', voice: v, rate: RATE }
      : { type: 'config', voice: v, rate: process.env.TTS_RATE || '+8%' };
    try { this.proc.stdin.write(JSON.stringify(cfg) + '\n'); } catch (e) { console.error('[tts] setVoice fail', e.message); }
    console.log(`[tts] 切换音色 -> ${v}`);
    return true;
  }

  stop() {
    try { this.proc?.stdin.end(); } catch {}
    try { this.proc?.kill(); } catch {}
    this.proc = null;
    this.ready = false;
  }
}

export const tts = new TtsEngine();

/** 把一句话按标点切成适合逐句合成的片段（首段尽量短，先出声） */
export function splitSentences(buffer, { firstMax = 16, max = 34 } = {}) {
  const hard = /[。！？!?；;\n]/;
  const soft = /[，,、：:]/;
  const out = [];
  let rest = buffer;
  while (rest.length > max) {
    // 先在窗口内找硬标点
    let cut = -1;
    for (let i = 0; i < rest.length && i <= max; i++) {
      if (hard.test(rest[i])) { cut = i + 1; break; }
    }
    if (cut < 0) {
      for (let i = 0; i < rest.length && i <= max; i++) {
        if (soft.test(rest[i])) { cut = i + 1; break; }
      }
    }
    if (cut < 0) cut = max;
    out.push(rest.slice(0, cut));
    rest = rest.slice(cut);
    max = 34;
    firstMax = 34;
  }
  // 剩余部分：遇到硬标点就切
  const tail = [];
  let cur = rest;
  let idx;
  while ((idx = cur.search(hard)) >= 0) {
    tail.push(cur.slice(0, idx + 1));
    cur = cur.slice(idx + 1);
  }
  if (cur) tail.push(cur);
  out.push(...tail);
  return out.filter((s) => s.trim());
}