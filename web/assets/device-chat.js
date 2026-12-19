// Browser-only chat. No prompts, credentials or history go to the model host.
// The same published checksum protects direct downloads, cached blobs and imports.
import { storage } from './storage.js';
export const modelName = 'qwen2.5-0.5b-instruct-q4_k_m.gguf';
const download = 'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/' + modelName;
const sha = '74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db';
const modelKey = './models/' + sha;
const cacheName = 'baili-ai-v1';
let engine,
  pending,
  queue = Promise.resolve(),
  active;
const $ = (id) => document.getElementById(id);
const status = (text) => ($('deviceInfo').textContent = text);
export const deviceReady = () => !!engine;
export const generating = () => !!active;
export function cancelAnswer() {
  active?.abort();
  active = null;
}
const bytesToHex = (bytes) => [...new Uint8Array(bytes)].map((v) => v.toString(16).padStart(2, '0')).join('');
export async function verifyModel(blob) {
  if (blob.size < 480e6 || blob.size > 505e6) throw Error('文件大小不符，请选择 ' + modelName);
  const sum = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  if (bytesToHex(sum) !== sha) throw Error('模型校验失败，请重新下载官方 Q4_K_M 文件。');
}

async function fetchModel(signal) {
  const res = await fetch(download, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (!res.ok || !res.body) throw Error('无法下载模型。可展开导入选项，选择已下载的模型文件。');
  let bytes = 0;
  const stream = res.body.pipeThrough(
    new TransformStream({
      transform(chunk, control) {
        bytes += chunk.length;
        if (bytes > 505e6) throw Error('下载内容与模型不符。');
        $('deviceProgress').value = Math.min(99, bytes / 4910000);
        status('正在下载问答模型 · ' + Math.round(bytes / 1e6) + ' / 491 MB');
        control.enqueue(chunk);
      },
    }),
  );
  return new Response(stream).blob();
}

async function load(file, signal, cacheOnly) {
  let cache,
    cached,
    blob = file;
  try {
    cache = await caches.open(cacheName);
    if (!file) cached = await cache.match(modelKey);
  } catch {}
  if (cacheOnly && !cached) {
    storage.removeItem('baili.device');
    return;
  }
  if (!file) blob = cached ? await cached.blob() : await fetchModel(signal);
  signal.throwIfAborted();
  $('deviceProgress').removeAttribute('value');
  status('正在校验模型…');
  try {
    await verifyModel(blob);
  } catch (err) {
    if (cached) await cache.delete(modelKey);
    throw err;
  }
  signal.throwIfAborted();
  let saved = !!cached;
  if (!cached && cache) {
    try {
      await cache.put(modelKey, new Response(blob));
      saved = true;
    } catch {}
  }
  status('正在启动本机问答…');
  const { Wllama } = await import('@wllama/wllama/esm/index.js');
  const llm = new Wllama({ 'single-thread/wllama.wasm': new URL('./wllama.wasm', location.href).href });
  try {
    await llm.loadModel([blob], { n_threads: 1, n_ctx: 2048, n_batch: 128 });
    signal.throwIfAborted();
  } catch (err) {
    try {
      await llm.exit();
    } catch {}
    throw err;
  }
  engine = llm;
  if (saved) storage.setItem('baili.device', 'yes');
  status('本机问答已就绪' + (saved ? ' · 模型已缓存' : ' · 本次可用，存储空间不足以缓存'));
  $('conn').textContent = '本机 AI · 白璃';
  $('llmstate').textContent = '千问 0.5B · 在本机回答文字和语音问题。';
  $('say').placeholder = '直接提问，或说「给我比个心」';
}
export function setupDevice(stop, connected) {
  if (!window.BAILI_SITE) return;
  $('device').hidden = false;
  $('modelLink').href = download;
  const toggle = $('deviceLoad');
  const update = () => {
    toggle.textContent = pending ? '取消加载' : engine ? '关闭 AI' : '启用本机 AI';
    $('deviceProgress').hidden = !pending;
    $('importModelFile').disabled = !!pending || !!engine;
    $('connectModel').disabled = !!pending || !!engine;
    $('deviceMore').hidden = !!engine;
  };
  async function enable(file, cacheOnly = false) {
    if (connected()) return status('请先断开外部模型。');
    if (pending || engine) return;
    const job = (pending = new AbortController());
    update();
    $('deviceProgress').value = 0;
    status('正在检查本机缓存…');
    try {
      await load(file, job.signal, cacheOnly);
      if (!engine) status('免密钥 · 首次下载 491 MB');
    } catch (e) {
      status(
        job.signal.aborted
          ? '已取消，可随时重试。'
          : /文件|模型校验|无法下载/.test(e.message)
            ? e.message
            : '加载失败，请检查网络和设备内存，或展开下方选项导入模型。',
      );
      if (!job.signal.aborted) $('deviceMore').open = true;
    } finally {
      pending = null;
      update();
    }
  }
  toggle.onclick = async () => {
    if (pending) return pending.abort();
    if (!engine) return enable();
    stop();
    const old = engine;
    engine = null;
    storage.removeItem('baili.device');
    $('conn').textContent = '本机互动 · 白璃音色';
    $('llmstate').textContent = '已关闭自由问答，可用动作和日常短句。';
    status('本机问答已关闭');
    toggle.disabled = true;
    await queue;
    try {
      await old.exit();
    } catch {}
    toggle.disabled = false;
    update();
  };
  $('importModelFile').onchange = (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (file) enable(file);
  };
  update();
  if (storage.getItem('baili.device') === 'yes') enable(null, true);
}

// Keep the latest turns and bound the input even if a prior service generated a long answer.
export function promptFor(messages) {
  const block = (message, max) =>
    '<|im_start|>' +
    message.role +
    '\n' +
    message.content.replaceAll('<|', '').slice(0, max) +
    '<|im_end|>\n';
  return (
    block(messages[0], 180) +
    messages
      .slice(1, -1)
      .slice(-4)
      .map((m) => block(m, 88))
      .join('') +
    block(messages.at(-1), 320) +
    '<|im_start|>assistant\n'
  );
}
export async function answerOnDevice(messages, onText) {
  cancelAnswer();
  const llm = engine;
  const request = (active = new AbortController());
  const signal = request.signal;
  const run = queue.then(async () => {
    signal.throwIfAborted();
    const prompt = promptFor(messages);
    if ((await llm.tokenize(prompt, true)).length > 1830) throw Error('内容太长，请分成几个问题。');
    const text = await llm.createCompletion(prompt, {
      nPredict: 152,
      useCache: true,
      abortSignal: signal,
      sampling: { temp: 0.45, top_p: 0.9, penalty_repeat: 1.12 },
      onNewToken: (_, piece, t) => {
        if (!signal.aborted) onText(t.replace(/�+$/u, ''));
      },
    });
    signal.throwIfAborted();
    if (!text.trim()) throw Error('暂时没有回答，换个说法试试。');
    return text.trimEnd();
  });
  queue = run.catch(() => {});
  try {
    return await run;
  } catch (e) {
    signal.throwIfAborted();
    throw Error(
      /内容太长|暂时没有/.test(e.message) ? e.message : '本机问答遇到问题，请重新启用或换个短问题。',
    );
  } finally {
    if (request === active) active = null;
  }
}
