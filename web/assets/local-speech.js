import { localSpeechWorker } from './speech-worker.js';
// Classic scripts allow the same ZIP to run under both file:// and HTTP.
// The pack contains data only. Check lengths and hashes before loading the worker.
async function part(path) {
  const embedded = document.getElementById('voice-' + path);
  if (embedded) return JSON.parse(embedded.textContent);
  if (window.BUNDLED && !window.SPLIT_VOICE) throw Error('当前是轻量版。朗读新句子请打开完整网页。');
  return new Promise((resolve, reject) => {
    const tag = document.createElement('script');
    tag.src = new URL('voice/' + path, location.href);
    tag.onload = () => {
      const value = globalThis.__bailiPart;
      delete globalThis.__bailiPart;
      tag.remove();
      resolve(value);
    };
    tag.onerror = () => {
      tag.remove();
      reject(Error('找不到 voice 文件夹，请将整个网页包解压到同一个目录。'));
    };
    document.head.appendChild(tag);
  });
}
function fromBase64(str) {
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(str);
  const s = atob(str),
    a = new Uint8Array(s.length);
  for (let i = 0; i < a.length; i++) a[i] = s.charCodeAt(i);
  return a;
}
async function readBinary(info) {
  const compressed = [];
  if (window.BAILI_SITE) {
    // Fetch a few binary segments at a time, then use the same hash check as offline builds.
    for (let n = 0; n < info.parts.length; n += 4) {
      const batch = await Promise.all(
        info.parts.slice(n, n + 4).map(async (file) => {
          const res = await fetch('./voice/' + file, { cache: 'force-cache', credentials: 'omit' });
          if (!res.ok) throw Error('音色包下载失败，请检查网络。');
          return new Uint8Array(await res.arrayBuffer());
        }),
      );
      compressed.push(...batch);
    }
  } else for (const path of info.parts) compressed.push(fromBase64(await part(path)));
  const buffer = await new Response(
    new Blob(compressed).stream().pipeThrough(new DecompressionStream('deflate')),
  ).arrayBuffer();
  if (buffer.byteLength !== info.size) throw Error('音色包文件不完整');
  if (crypto.subtle) {
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', buffer)), (c) =>
      c.toString(16).padStart(2, '0'),
    ).join('');
    if (hash !== info.sha) throw Error('音色包校验失败');
  }
  return buffer;
}
export function createVoice(onStatus) {
  let worker,
    initializing,
    active,
    number = 0;
  async function load() {
    const manifest = window.BAILI_SITE || (await part('pack.js')),
      bytes = {};
    for (const [i, f] of manifest.entries()) {
      onStatus('正在载入本地音色 ' + (i + 1) + ' / ' + manifest.length);
      bytes[f.key] = await readBinary(f);
    }
    const src = new Blob(['(' + localSpeechWorker.toString() + ')()'], { type: 'text/javascript' });
    const url = URL.createObjectURL(src);
    worker = new Worker(url, { type: 'module' });
    return new Promise((resolve, reject) => {
      worker.onmessage = ({ data }) => {
        if (data.job === 0) {
          URL.revokeObjectURL(url);
          if (data.kind === 'ready') {
            onStatus('本地音色已就绪');
            resolve();
          } else reject(Error(data.detail));
          return;
        }
        if (active?.id !== data.job) return;
        if (data.kind === 'progress') {
          onStatus('正在合成 ' + Math.round(data.detail * 100) + '%');
          return;
        }
        const result = active;
        active = null;
        if (data.kind === 'audio') result.resolve(data.pcm);
        else result.reject(Error(data.detail));
      };
      worker.onerror = (e) => {
        URL.revokeObjectURL(url);
        const err = Error(e.message || '请用新版 Edge 或 Chrome 重试');
        reject(err);
        active?.reject(err);
        active = null;
        initializing = null;
        worker?.terminate();
        worker = null;
      };
      worker.postMessage({ kind: 'open', job: 0, bytes }, Object.values(bytes));
    });
  }
  function warmup() {
    if (!initializing)
      initializing = load().catch((e) => {
        worker?.terminate();
        worker = null;
        initializing = null;
        throw e;
      });
    return initializing;
  }
  function cancel() {
    number++;
    if (active) {
      active.reject(new DOMException('已停止', 'AbortError'));
      active = null;
      worker?.postMessage({ job: -1, kind: 'cancel' });
    }
  }
  async function generate(text, steps = 4) {
    cancel();
    const id = number;
    await warmup();
    if (number !== id) throw new DOMException('已停止', 'AbortError');
    return new Promise((resolve, reject) => {
      active = { id, resolve, reject };
      worker.postMessage({ job: id, kind: 'run', text, steps });
    });
  }
  return { cancel, generate, warmup };
}
