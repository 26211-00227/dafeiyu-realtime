// 第 3 步：麦克风采集（16k 单声道 / 100ms 一帧）→ 后端 ASR（faster-whisper + VAD）→ 页面显示文字
// 自检模式：http://127.0.0.1:8765/?selftest=1 用振荡器代替麦克风，不需要真人说话/麦克风
// 第 6 步：麦克风采集 → 本地 ASR → DeepSeek → TTS/系统语音，同时驱动 2D 形象的口型与状态
import * as L2D from '/live2d.js';
import * as CV from '/avatar.js';

// 形象驱动适配器：优先 Live2D，失败退回 canvas 版
let driver = null;
const setAmplitude = (a) => driver?.setAmplitude?.(a);
const setMode = (m) => driver?.setMode?.(m);
const nod = (s = 1) => driver?.nod?.(s);
const setEmotion = (name) => driver?.setEmotion?.(name);
const pulseMouth = (s, d = 120) => {
  if (driver?.pulseMouth) return driver.pulseMouth(s, d);
  driver?.setAmplitude?.(s);
  setTimeout(() => driver?.setAmplitude?.(0.08), d);
};
const getAvatarState = () => driver?.getState?.() || driver?.getAvatarState?.() || {};

const logEl = document.getElementById('log');
const connEl = document.getElementById('conn');
const dotEl = document.getElementById('dot');
const micEl = document.getElementById('mic');
const sayEl = document.getElementById('say');
const avatarEl = document.getElementById('avatar');
const transcriptEl = document.getElementById('transcript');
const asrStateEl = document.getElementById('asrstate');
const llmStateEl = document.getElementById('llmstate');
const ttsStateEl = document.getElementById('ttsstate');
const replyEl = document.getElementById('reply');
const autoAskEl = document.getElementById('autoAsk');
const ringEl = document.querySelector('.ring');

// ── 形象 ─────────────────────────────────────────────
const canvasEl = document.getElementById('avatarCanvas');
const live2dHost = document.getElementById('live2dHost');
const avatarTagEl = document.getElementById('avatarTag');
const avatarStateEl = document.getElementById('avatarstate');

async function initAvatarStack() {
  try {
    if (live2dHost && L2D.isSupported()) {
      const ok = await L2D.init(live2dHost);
      if (ok) {
        driver = L2D;
        if (canvasEl) canvasEl.style.display = 'none';
        if (avatarStateEl) avatarStateEl.textContent = '形象：Live2D（Hiyori 官方示例模型）已加载';
        // 点她一下的反馈：动作已经在 live2d.js 里播，这里补一句短话
        L2D.setTapHandler?.((area) => {
          if (state === 'speaking') return;          // 她正在说话就别插嘴
          const now = Date.now();
          if (now - lastTapAt < 1200) return;        // 防连点
          lastTapAt = now;
          nod(0.8);
          addLog(`她被你点了一下（${area}），正在想怎么回应…`);
          if (ws?.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'reaction' }));   // 让模型现生成一句
            setState('thinking');
          } else {
            const lines = ['哎？', '嗯？你戳我干嘛', '嘿，痒！', '在呢在呢', '别老点我啦'];
            const line = lines[Math.floor(Math.random() * lines.length)];
            pulseMouth(0.9, 160);
            if (!speechSynthesis.speaking) speakSystem(line);
          }
        });
        addLog('形象：Live2D 渲染已启用', 'ok');
        return;
      }
    }
  } catch (e) {
    addLog(`Live2D 加载失败，退回 canvas：${e.message}`, 'warn');
  }
  if (canvasEl) {
    CV.initAvatar(canvasEl);
    CV.startBlinkLoop();
    if (live2dHost) live2dHost.style.display = 'none';
    driver = CV;
    if (avatarStateEl) avatarStateEl.textContent = '形象：canvas 兜底模式';
  }
}

function setAvatarMode(mode, label) {
  setMode(mode);
  if (avatarTagEl) avatarTagEl.textContent = label || { idle: '待机', listening: '在听', thinking: '思考中', speaking: '说话中' }[mode] || mode;
  document.body.dataset.avatarMode = mode;
}
initAvatarStack();
setAvatarMode('idle');

// ── 状态机：idle → listening → thinking → speaking → idle ──
// 允许的转移写在表里，越界就忽略并记一条日志，避免状态乱跳把嘴型和播放松掉
const TRANSITIONS = {
  idle: ['listening', 'thinking', 'speaking'],
  listening: ['thinking', 'idle', 'listening'],
  thinking: ['speaking', 'listening', 'idle'],
  speaking: ['listening', 'idle', 'thinking'],
};
let state = 'idle';

function setState(next) {
  if (next === state) { setAvatarMode(next); return; }
  if (!TRANSITIONS[state]?.includes(next)) {
    addLog(`状态转移被拦下：${state} → ${next}`, 'warn');
    return;
  }
  const prev = state;
  state = next;
  setAvatarMode(next);
  try { ws?.send?.(JSON.stringify({ type: 'state', value: next })); } catch {}
  if (prev !== next) addLog(`状态：${prev} → ${next}`);
}

/** 打断：停播放、清队列、通知服务端作废未播音频 */
function bargeIn() {
  stopSpeaking();
  try { ws?.send?.(JSON.stringify({ type: 'interrupt' })); } catch {}
  setState('listening');
}

const addTranscript = (text, cls) => {
  const hint = transcriptEl.querySelector('.hint');
  if (hint) hint.remove();
  const row = document.createElement('div');
  row.className = `line ${cls || ''}`.trim();
  row.textContent = text;
  transcriptEl.prepend(row);
  while (transcriptEl.children.length > 40) transcriptEl.lastChild.remove();
};

const SELFTEST = new URLSearchParams(location.search).get('selftest') === '1';
const SAMPLE_RATE = 16000;

const addLog = (text, cls) => {
  const li = document.createElement('li');
  li.textContent = text;
  if (cls) li.className = cls;
  logEl.prepend(li);
  while (logEl.children.length > 300) logEl.lastChild.remove();
};
const fmt = (n, d = 3) => Number(n).toFixed(d);

// ── WS ───────────────────────────────────────────────
let ws = null, heartbeat = null, retry = 0, lastPongAt = 0, lastRtt = null;
const outbox = [];

function connect() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}/ws`);
  ws.binaryType = 'arraybuffer';

  ws.onopen = () => {
    retry = 0;
    connEl.textContent = '已连接本地后端';
    connEl.className = 'status ok';
    dotEl.className = 'dot ok';
    lastPongAt = Date.now();
    clearInterval(heartbeat);
    // 应用层心跳：15s 一次，60s 没收到 pong 就主动断开触发重连
    heartbeat = setInterval(() => {
      if (ws?.readyState !== WebSocket.OPEN) return;
      ws.send(JSON.stringify({ type: 'ping', ts: Date.now() }));
      if (Date.now() - lastPongAt > 60000) {
        addLog('心跳超时 60s，主动重连', 'warn');
        try { ws.close(); } catch {}
      }
    }, 15000);
    // 断线重连后恢复现场：还在录就重新登记 ASR，并重新查询各引擎状态
    ws.send(JSON.stringify({ type: 'asr_status' }));
    ws.send(JSON.stringify({ type: 'llm_status' }));
    ws.send(JSON.stringify({ type: 'state', value: state }));
    if (recording) ws.send(JSON.stringify({ type: 'asr_on' }));
    while (outbox.length && ws.readyState === WebSocket.OPEN) ws.send(outbox.shift());
  };

  ws.onmessage = (ev) => {
    if (typeof ev.data !== 'string') return;
    let m; try { m = JSON.parse(ev.data); } catch { return; }
    if (m.type === 'audio_metric') {
      lastRms = m.rms;
      meter.style.width = `${Math.min(100, m.rms * 300)}%`;
      if (m.seq === 1 || m.seq % 20 === 0) {
        addLog(`帧#${m.seq} rms=${fmt(m.rms)} peak=${fmt(m.peak)} 累计=${(m.totalBytes / 32000).toFixed(2)}s`);
      }
    } else if (m.type === 'audio_summary_ack') {
      addLog(`服务端统计：${m.frames} 帧 / ${m.seconds}s / ${m.bytes} 字节 / 末帧 rms=${fmt(m.lastRms)}`, 'ok');
    } else if (m.type === 'pong') {
      lastPongAt = Date.now();
      lastRtt = Date.now() - (m.ts ?? Date.now());
      if (lastRtt > 800) addLog(`心跳偏慢 rtt≈${lastRtt}ms`, 'warn');
    } else if (m.type === 'echo') {
      addLog(`echo: ${m.text}`);
    } else if (m.type === 'ready') {
      addLog(`服务端就绪（空闲超时 ${m.idleTimeoutMs}ms）`);
      ws.send(JSON.stringify({ type: 'asr_status' }));
      ws.send(JSON.stringify({ type: 'llm_status' }));
    } else if (m.type === 'llm_status') {
      llmStateEl.textContent = m.hasKey
        ? `大模型：${m.provider}/${m.model} 已配置`
        : '大模型：未配置 key（当前用 mock 假回答）';
      llmStateEl.className = m.hasKey ? 'status ok' : 'status warn';
    } else if (m.type === 'tts_status') {
      ttsStateEl.textContent = `语音：${m.engine} / ${m.voice}${m.ready ? ' 已就绪' : ' 启动中…'}`;
      ttsStateEl.className = m.ready ? 'status ok' : 'status';
    } else if (m.type === 'tts_audio') {
      ttsStateEl.textContent = `语音：合成 ${m.ms}ms（${m.chars}字）· 首段 ${m.firstAudioMs ?? '-'}ms`;
      enqueueTts(m);
    } else if (m.type === 'tts_error') {
      ttsDegraded = true;
      ttsStateEl.textContent = `语音：云端出错，已降级为系统音（${String(m.message).slice(0, 40)}）`;
      ttsStateEl.className = 'status warn';
      addLog('TTS 降级：改用浏览器系统音继续播', 'warn');
    } else if (m.type === 'asr_ready') {
      asrStateEl.textContent = `识别引擎：${m.model} 已就绪（加载 ${m.loadSeconds}s）`;
      asrStateEl.className = 'status ok';
      addLog(`ASR 就绪：faster-whisper ${m.model}`, 'ok');
    } else if (m.type === 'asr_down') {
      asrStateEl.textContent = '识别引擎：进程退出，正在重启…';
      asrStateEl.className = 'status warn';
    } else if (m.type === 'asr_status') {
      asrStateEl.textContent = m.ready ? `识别引擎：${m.model} 已就绪` : `识别引擎：未就绪${m.lastError ? '（' + m.lastError.slice(0, 80) + '）' : ''}`;
      asrStateEl.className = m.ready ? 'status ok' : 'status warn';
    } else if (m.type === 'vad') {
      if (m.event === 'start') {
        // 打断（barge-in）：她在说话时你开口，立刻停嘴、清队列、让服务端作废待播音频
        if (state === 'speaking') {
          bargeIn();
          addLog('你打断了她的发言', 'ok');
        }
        ringEl?.classList.add('active');
        asrStateEl.textContent = '识别引擎：正在听…';
        setState('listening');
      } else {
        ringEl?.classList.remove('active');
        asrStateEl.textContent = '识别引擎：判句完成，识别中…';
        setState('thinking');
        addLog(`VAD 收句：语音 ${m.speechMs}ms`, 'ok');
      }
    } else if (m.type === 'asr_final') {
      addTranscript(m.text, 'final');
      asrStateEl.textContent = `识别引擎：就绪（上一句 ${m.asrSeconds}s / RTF ${m.rtf}）`;
      asrStateEl.className = 'status ok';
      addLog(`识别：「${m.text}」 语音${m.speechMs}ms / 耗时${m.asrSeconds}s / RTF ${m.rtf}`, 'ok');
      setState('thinking');
      nod(1.1);                        // 听到你说完，先点个头
      if (autoAskEl?.checked) ask(m.text);
      else setState('idle');
    } else if (m.type === 'llm_start') {
      replyEl.innerHTML = '';
      llmStateEl.textContent = `大模型：${m.provider}/${m.model} 正在生成…`;
      llmStateEl.className = 'status';
      setState('thinking');
      setEmotion(m.text && m.text.includes('戳') ? 'playful' : 'thinking');
      addLog(`→ 问模型：「${m.text}」`);
    } else if (m.type === 'interrupted') {
      addLog('服务端已作废未播完的语音', 'ok');
    } else if (m.type === 'llm_delta') {
      if (replyEl.querySelector('.hint')) replyEl.innerHTML = '';
      replyEl.insertAdjacentText('beforeend', m.text);
      if (ttsMode().startsWith('system') || ttsDegraded) { speakBuffer += m.text; drainSystemSpeech(); }
    } else if (m.type === 'llm_done') {
      llmStateEl.textContent = `大模型：${m.provider} · 首字 ${m.firstTokenMs}ms · 全文 ${m.totalMs}ms`;
      llmStateEl.className = 'status ok';
      addLog(`← 回答（首字 ${m.firstTokenMs}ms / 总 ${m.totalMs}ms）：「${m.text}」`, 'ok');
      setEmotion(pickEmotion(m.text));      // 按回答内容给个表情
    } else if (m.type === 'llm_error') {
      llmStateEl.textContent = `大模型：出错 ${m.message}`;
      llmStateEl.className = 'status warn';
      addLog(`LLM 错误：${m.message}`, 'warn');
      setEmotion('puzzled');
    } else if (m.type === 'asr_empty') {
      asrStateEl.textContent = '识别引擎：就绪（这句没识别出字）';
    } else if (m.type === 'asr_error') {
      addLog(`ASR 错误：${m.message}`, 'warn');
    }
  };

  ws.onclose = () => {
    connEl.textContent = '连接断开，重连中…';
    connEl.className = 'status';
    dotEl.className = 'dot warn';
    clearInterval(heartbeat);
    setTimeout(connect, Math.min(30000, 800 * 2 ** retry++));
  };
  ws.onerror = () => addLog('WS 错误');
}

// ── 采集管线 ─────────────────────────────────────────
let ctx = null, node = null, sourceNode = null, micStream = null;
let chunks = [];         // Int16Array 列表，用于本地存 WAV
let lastRms = 0;
let recording = false;

// 进度条（电平）
const meterWrap = document.createElement('div');
meterWrap.className = 'meter-wrap';
const meter = document.createElement('div');
meter.className = 'meter';
meterWrap.appendChild(meter);
document.querySelector('.bar').appendChild(meterWrap);

async function startCapture({ selftest = false } = {}) {
  if (recording) return;
  ctx = new AudioContext({ sampleRate: SAMPLE_RATE, latencyHint: 'interactive' });
  await ctx.audioWorklet.addModule('/pcm-worklet.js');
  node = new AudioWorkletNode(ctx, 'pcm-capture', { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 1 });

  node.port.onmessage = async (e) => {
    if (e.data.type !== 'chunk') return;
    const pcm = new Int16Array(e.data.pcm);
    chunks.push(pcm);
    if (ws?.readyState === WebSocket.OPEN) {
      ws.send(e.data.pcm);      // 直接推二进制帧
    } else {
      outbox.push(e.data.pcm);
    }
  };

  if (selftest) {
    // 用振荡器 + 缓慢的音量包络冒充说话，验证「采集→传输→电平→回放」整条链路
    const osc = new OscillatorNode(ctx, { type: 'sine', frequency: 220 });
    const gain = new GainNode(ctx, { gain: 0 });
    osc.connect(gain).connect(node);
    osc.start();
    const t = ctx.currentTime;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.35, t + 0.15);
    // 模拟说话停顿：每 0.6s 一个音节起伏
    for (let i = 0; i < 120; i++) {
      const w = t + 0.15 + i * 0.25;
      gain.gain.linearRampToValueAtTime(i % 2 ? 0.35 : 0.05, w);
    }
    sourceNode = osc;
    micEl.textContent = '麦克风：自检模式（振荡器输入，未用真麦克风）';
    addLog('自检模式：220Hz 正弦 + 音量包络 已在运行', 'ok');
  } else {
    const devId = document.getElementById('micSel')?.value || '';
    micStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: devId ? { exact: devId } : undefined,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
        sampleRate: SAMPLE_RATE,
      },
    });
    sourceNode = ctx.createMediaStreamSource(micStream);
    sourceNode.connect(node);
    const track = micStream.getAudioTracks()[0];
    const s = track.getSettings();
    micEl.textContent = `麦克风：${track.label || '默认设备'} · ${s.sampleRate || '?'}Hz → 重采样 ${SAMPLE_RATE}Hz`;
    addLog(`getUserMedia 成功：${track.label || 'default'}`, 'ok');
  }

  recording = true;
  setState('listening');
  const ua = navigator.userAgent.slice(0, 60);
  const isEdge = /Edg\//.test(ua);
  ws?.send?.(JSON.stringify({
    type: 'asr_on',
    browser: isEdge ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : 'other',
    url: location.href,
    mic: micEl.textContent.slice(0, 60),
  }));
  addLog(`采集已开始（${SAMPLE_RATE}Hz / 16bit / 单声道 / 100ms 一帧）`);
}

async function stopCapture() {
  if (!recording) return;
  recording = false;
  setState('idle');
  try { sourceNode?.stop?.(); } catch {}
  try { sourceNode?.disconnect(); } catch {}
  try { node?.disconnect(); } catch {}
  micStream?.getTracks().forEach(t => t.stop());
  const total = chunks.reduce((a, c) => a + c.length, 0);
  addLog(`采集结束：${chunks.length} 帧 / ${(total / SAMPLE_RATE).toFixed(2)}s`, 'ok');
  ws?.send?.(JSON.stringify({ type: 'audio_summary' }));
  ws?.send?.(JSON.stringify({ type: 'asr_reset' }));
  const blob = encodeWav(chunks, SAMPLE_RATE);
  addLog(`WAV 已生成：${(blob.size / 1024).toFixed(1)}KB，开始回放`);
  const url = URL.createObjectURL(blob);
  const audio = new Audio(url);
  audio.onended = () => addLog('回放结束（听到刚才录的声音即链路通）', 'ok');
  audio.play().catch(err => addLog(`回放失败：${err.message}`));
  chunks = [];
  micEl.textContent = '麦克风：空闲';
  meter.style.width = '0%';
  await ctx?.close();
  ctx = null;
}

function encodeWav(chunkList, rate) {
  const total = chunkList.reduce((a, c) => a + c.length, 0);
  const buf = new ArrayBuffer(44 + total * 2);
  const dv = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); dv.setUint32(4, 36 + total * 2, true); str(8, 'WAVE');
  str(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, rate, true); dv.setUint32(28, rate * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
  str(36, 'data'); dv.setUint32(40, total * 2, true);
  let o = 44;
  for (const c of chunkList) { for (let i = 0; i < c.length; i++) { dv.setInt16(o, c[i], true); o += 2; } }
  return new Blob([buf], { type: 'audio/wav' });
}

// ── 交互 ─────────────────────────────────────────────
const btn = document.getElementById('rec');
btn.addEventListener('click', () => {
  if (recording) stopCapture();
  else startCapture({ selftest: SELFTEST }).catch(err => addLog(`启动失败：${err.message}`));
});

sayEl?.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || !sayEl.value.trim()) return;
  ask(sayEl.value.trim());
  sayEl.value = '';
});

// 按回答内容挑表情：笑/得意/疑惑/平常
function pickEmotion(text) {
  const t = String(text || '');
  if (/不知道|不确定|抱歉|没听清|卡|出错/.test(t)) return 'puzzled';
  if (/[哈嘿哈]|好玩|有趣|喜欢|开心|不错|好呀|当然/.test(t)) return 'happy';
  if (/别|才不|哼|干嘛|戳/.test(t)) return 'playful';
  return 'neutral';
}

function ask(text) {
  if (!text) return;
  if (ws?.readyState !== WebSocket.OPEN) { addLog('未连接，无法提问', 'warn'); return; }
  stopSpeaking();                 // 打断上一段语音
  const edgeVoice = localStorage.getItem('tts.edgeVoice');
  if (edgeVoice && ttsMode() === 'server') {
    ws?.send?.(JSON.stringify({ type: 'tts_voice', voice: edgeVoice }));
  }
  ttsDegraded = false;            // 每轮重新尝试云端语音
  warmUpVoice();
  lastAskAt = Date.now();
  speakBuffer = '';
  ws.send(JSON.stringify({ type: 'ask', text, tts: ttsMode() }));
}

// ── 系统语音（浏览器 speechSynthesis）：零延迟、离线、免费 ──
let speakBuffer = '';
let sysVoice = null;

function ttsMode() {
  return document.getElementById('ttsMode')?.value || 'system';
}

function pickVoice() {
  const mode = ttsMode();
  // 用户手动选过音色就优先用它
  const chosen = localStorage.getItem('tts.systemVoice') || '';
  if (chosen) {
    const hit = speechSynthesis.getVoices().find((v) => v.voiceURI === chosen || v.name === chosen);
    if (hit) { sysVoice = hit; return hit; }
  }
  if (sysVoice && sysVoice.__mode === mode) return sysVoice;
  const vs = speechSynthesis.getVoices();
  const zh = vs.filter((v) => /^zh[-_]CN/i.test(v.lang));
  let v = null;
  if (mode === 'system-local') {
    v = zh.find((x) => /Huihui|慧慧/.test(x.name)) || zh.find((x) => !/Online|Natural/.test(x.name)) || zh[0];
  } else {
    v = zh.find((x) => /晓伊/.test(x.name)) || zh.find((x) => /晓晓|Xiaoxiao/i.test(x.name)) || zh.find((x) => /Natural/i.test(x.name)) || zh[0];
  }
  v = v || vs[0] || null;
  if (v) { v.__mode = mode; addLog(`系统语音选用：${v.name}`); }
  sysVoice = v;
  return v;
}

// 预热自然音：第一次交互时静音念一句，把语音资源拉起来，后面起声快得多
let warmed = false;
function warmUpVoice() {
  if (warmed || ttsMode() === 'server') return;
  warmed = true;
  try {
    const u = new SpeechSynthesisUtterance('　');
    const v = pickVoice();
    if (v) u.voice = v;
    u.volume = 0;
    u.lang = 'zh-CN';
    speechSynthesis.speak(u);
  } catch {}
}
speechSynthesis?.addEventListener?.('voiceschanged', () => { sysVoice = null; pickVoice(); });

function drainSystemSpeech() {
  const HARD = /[。！？!?；;\n]/;
  let idx;
  while ((idx = speakBuffer.search(HARD)) >= 0) {
    const piece = speakBuffer.slice(0, idx + 1).trim();
    speakBuffer = speakBuffer.slice(idx + 1);
    if (piece) speakSystem(piece);
  }
  if (speakBuffer.length > 40) {
    const cut = speakBuffer.search(/[，,、：:]/);
    if (cut > 0) {
      const piece = speakBuffer.slice(0, cut + 1).trim();
      speakBuffer = speakBuffer.slice(cut + 1);
      if (piece) speakSystem(piece);
    }
  }
}

function speakSystem(text) {
  if (!('speechSynthesis' in window)) return;
  const u = new SpeechSynthesisUtterance(text);
  const v = pickVoice();
  if (v) u.voice = v;
  u.lang = 'zh-CN';
  u.rate = 1.05;
  u.pitch = 1.12;
  const t = Date.now();
  u.onstart = () => {
    ringEl?.classList.add('active');
    setState('speaking');
    if (isPreview) { isPreview = false; ttsStateEl.textContent = '语音：试听中'; ttsStateEl.className = 'status ok'; return; }
    const _since = lastAskAt ? Date.now() - lastAskAt : 0;
    ttsStateEl.textContent = _since
      ? `语音：系统音开始（首句 ${_since}ms）`
      : '语音：系统音（点触回应）';
    ttsStateEl.className = 'status ok';
  };
  u.onboundary = (e) => {
    lastBoundary = { charIndex: e.charIndex, name: e.name };
    pulseMouth(0.6 + Math.random() * 0.35, 110);
  };
  u.onerror = (e) => {
    addLog(`系统语音失败：${e.error || 'unknown'}`, 'warn');
    setAmplitude(0);
    ringEl?.classList.remove('active');
    if (state === 'speaking' || state === 'thinking') setState(recording ? 'listening' : 'idle');
  };
  u.onend = () => {
    if (!speechSynthesis.pending && !speechSynthesis.speaking) {
      ringEl?.classList.remove('active');
      setAmplitude(0);
      if (state === 'speaking') setState(recording ? 'listening' : 'idle');
    }
  };
  speechSynthesis.speak(u);
  addLog(`系统语音念（${(u.voice && u.voice.name) || "默认"}）：「${text}」`);
}

let lastAskAt = 0;
let ttsDegraded = false;   // 云端 TTS 失败后本轮改用系统音
let lastTapAt = 0;         // 点触防连点
let isPreview = false;     // 试听中
let lastBoundary = null;

// 调试口：控制台可用 __app.bargeIn() / __app.getState() 手动验证打断与状态机
window.__app = { bargeIn, setState, getState: () => ({ state, recording, playing, queue: playQueue.length }) };

// ── 上传音频试识别：任意格式 → 解码 → 重采样 16k → 走同一条 ASR 链路 ──
const pickAudioBtn = document.getElementById('pickAudio');
const audioFileEl = document.getElementById('audioFile');
const fileHintEl = document.getElementById('fileHint');

pickAudioBtn?.addEventListener('click', () => audioFileEl?.click());
audioFileEl?.addEventListener('change', async () => {
  const f = audioFileEl.files && audioFileEl.files[0];
  if (!f) return;
  if (fileHintEl) fileHintEl.textContent = `已选：${f.name}（${(f.size / 1024).toFixed(0)}KB），解码中…`;
  try {
    await streamFileToAsr(f);
  } catch (err) {
    addLog(`文件识别失败：${err.message}`, 'warn');
    if (fileHintEl) fileHintEl.textContent = `失败：${err.message}`;
  }
  audioFileEl.value = '';
});

async function streamFileToAsr(file) {
  if (ws?.readyState !== WebSocket.OPEN) throw new Error('未连接到后端');
  const raw = await file.arrayBuffer();
  const ac = new AudioContext();
  const decoded = await ac.decodeAudioData(raw.slice(0));
  const srcRate = decoded.sampleRate;
  const dur = decoded.duration;
  await ac.close();

  // 统一重采样到 16k 单声道
  let data;
  if (srcRate === SAMPLE_RATE) {
    data = decoded.getChannelData(0);
  } else {
    const len = Math.max(1, Math.ceil(dur * SAMPLE_RATE));
    const off = new OfflineAudioContext(1, len, SAMPLE_RATE);
    const src = off.createBufferSource();
    src.buffer = decoded;
    src.connect(off.destination);
    src.start();
    const rendered = await off.startRendering();
    data = rendered.getChannelData(0);
  }

  const i16 = new Int16Array(data.length);
  for (let i = 0; i < data.length; i++) {
    const v = Math.max(-1, Math.min(1, data[i]));
    i16[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
  }

  if (fileHintEl) fileHintEl.textContent = `${file.name} · ${dur.toFixed(1)}s · ${srcRate}Hz → 16kHz，开始推流`;
  addLog(`文件识别：${file.name} ${dur.toFixed(2)}s / 原采样 ${srcRate}Hz`, 'ok');

  ws.send(JSON.stringify({ type: 'asr_on' }));
  setState('listening');

  const FRAME = 1600;
  const total = Math.ceil(i16.length / FRAME);
  for (let f = 0; f < total; f++) {
    if (ws?.readyState !== WebSocket.OPEN) break;
    const slice = i16.subarray(f * FRAME, Math.min((f + 1) * FRAME, i16.length));
    const pad = new Int16Array(FRAME);
    pad.set(slice);
    ws.send(pad.buffer);
    if (f % 4 === 0) await new Promise((r) => setTimeout(r, 40));
  }
  // 补 1.2s 静音，逼 VAD 收句
  const silence = new Int16Array(FRAME);
  for (let k = 0; k < 12; k++) {
    if (ws?.readyState === WebSocket.OPEN) ws.send(silence.buffer);
    await new Promise((r) => setTimeout(r, 40));
  }
  addLog(`推流结束（${total} 帧），等识别结果`, 'ok');
  if (fileHintEl) fileHintEl.textContent = `${file.name} 推流完成，等识别结果…`;
  setState('thinking');
}

// ── TTS 播放队列 ─────────────────────────────────────
let audioCtx = null;
let playQueue = [];
let playing = false;
let currentSource = null;

function ensureCtx() {
  if (!audioCtx) {
    audioCtx = new AudioContext();
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 1024;
    analyser.connect(audioCtx.destination);
  }
  if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
  return audioCtx;
}

let analyser = null;
let ampTimer = null;
function startAmpMeter() {
  if (ampTimer || !analyser) return;
  const buf = new Uint8Array(analyser.fftSize);
  ampTimer = setInterval(() => {
    analyser.getByteTimeDomainData(buf);
    let sum = 0;
    for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; sum += v * v; }
    const rms = Math.sqrt(sum / buf.length);
    setAmplitude(Math.min(1, rms * 3.2));
  }, 50);
}
function stopAmpMeter() {
  clearInterval(ampTimer);
  ampTimer = null;
  setAmplitude(0);
}

async function enqueueTts(m) {
  try {
    const bin = Uint8Array.from(atob(m.b64), (c) => c.charCodeAt(0));
    const buf = await ensureCtx().decodeAudioData(bin.buffer);
    playQueue.push({ buf, text: m.text });
    pumpQueue();
  } catch (err) {
    addLog(`音频解码失败：${err.message}`, 'warn');
  }
}

async function pumpQueue() {
  if (playing) return;
  playing = true;
  ringEl?.classList.add('active');
  setState('speaking');
  startAmpMeter();
  while (playQueue.length) {
    const item = playQueue.shift();
    await new Promise((resolve) => {
      const src = ensureCtx().createBufferSource();
      currentSource = src;
      src.buffer = item.buf;
      src.connect(analyser || audioCtx.destination);
      src.onended = resolve;
      src.start();
    });
    currentSource = null;
  }
  playing = false;
  stopAmpMeter();
  ringEl?.classList.remove('active');
  // 被打断时 state 已经是 listening，这里不要再拉回 idle
  if (state === 'speaking') setState(recording ? 'listening' : 'idle');
  ttsStateEl.textContent = '语音：空闲';
}

function stopSpeaking() {
  playQueue = [];
  if (currentSource) { try { currentSource.stop(); } catch {} currentSource = null; }
  playing = false;
  try { speechSynthesis?.cancel(); } catch {}
  speakBuffer = '';
  stopAmpMeter();
  ringEl?.classList.remove('active');
}

connect();

// ── 麦克风设备列表（授权后才有名字）──
async function refreshMics() {
  const sel = document.getElementById('micSel');
  if (!sel) return;
  try {
    const devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput');
    const cur = sel.value;
    sel.innerHTML = '<option value="">麦克风：默认设备</option>';
    for (const d of devices) {
      if (!d.deviceId) continue;
      const o = document.createElement('option');
      o.value = d.deviceId;
      o.textContent = d.label || `输入设备 ${d.deviceId.slice(0, 6)}`;
      sel.appendChild(o);
    }
    if (cur) sel.value = cur;
    addLog(`检测到 ${devices.length} 个音频输入设备`);
  } catch (err) { addLog(`枚举麦克风失败：${err.message}`); }
}
// ── 音色列表：系统音（本机）+ edge 云端 ──
const EDGE_VOICES = [
  ['zh-CN-XiaoyiNeural', '晓伊（女·活泼）'],
  ['zh-CN-XiaoxiaoNeural', '晓晓（女·温柔）'],
  ['zh-CN-YunxiNeural', '云希（男·清朗）'],
  ['zh-CN-YunjianNeural', '云健（男·沉稳）'],
  ['zh-CN-YunyangNeural', '云扬（男·播音）'],
  ['zh-CN-YunxiaNeural', '云夏（男·少年）'],
  ['zh-CN-liaoning-XiaobeiNeural', '晓北（东北话）'],
  ['zh-CN-shaanxi-XiaoniNeural', '晓妮（陕西话）'],
];

function buildVoiceList() {
  const sel = document.getElementById('voiceSel');
  if (!sel) return;
  const cur = localStorage.getItem('tts.systemVoice') || sel.value || '';
  sel.innerHTML = '<option value="">音色：跟随引擎默认</option>';

  const sysGroup = document.createElement('optgroup');
  sysGroup.label = '系统音（本机）';
  const zh = speechSynthesis.getVoices().filter((v) => /^zh[-_]CN/i.test(v.lang));
  zh.forEach((v) => {
    const o = document.createElement('option');
    o.value = `sys:${v.voiceURI || v.name}`;
    o.textContent = `本机 · ${v.name.replace(/^Microsoft\s*/, '')}`;
    sysGroup.appendChild(o);
  });
  if (zh.length) sel.appendChild(sysGroup);

  const edgeGroup = document.createElement('optgroup');
  edgeGroup.label = '云端 edge';
  EDGE_VOICES.forEach(([id, label]) => {
    const o = document.createElement('option');
    o.value = `edge:${id}`;
    o.textContent = `云端 · ${label}`;
    edgeGroup.appendChild(o);
  });
  sel.appendChild(edgeGroup);

  if (cur) sel.value = cur;
  if (!sel.dataset.bound) {
    sel.dataset.bound = '1';
    sel.addEventListener('change', onVoiceChange);
  }
}

function onVoiceChange(e) {
  const val = e.target.value;
  if (!val) {
    localStorage.removeItem('tts.systemVoice');
    localStorage.removeItem('tts.edgeVoice');
    addLog('音色：恢复默认');
    return;
  }
  const [kind, id] = val.split(/:(.+)/);
  if (kind === 'sys') {
    localStorage.setItem('tts.systemVoice', id);
    sysVoice = null;
    addLog(`音色：系统音 → ${id}`);
    // 系统音要配合系统语音引擎
    const modeEl = document.getElementById('ttsMode');
    if (modeEl && modeEl.value === 'server') modeEl.value = 'system-local';
  } else if (kind === 'edge') {
    localStorage.setItem('tts.edgeVoice', id);
    addLog(`音色：云端 → ${id}`);
    const modeEl = document.getElementById('ttsMode');
    if (modeEl && modeEl.value !== 'server') modeEl.value = 'server';
    ws?.send?.(JSON.stringify({ type: 'tts_voice', voice: id }));
  }
}

// 试听：系统音直接念，云端音色让后端合成
const SAMPLE = '你好，我是大肥鱼，这个声音你觉得怎么样？';
document.getElementById('voiceTest')?.addEventListener('click', () => {
  const mode = ttsMode();
  const val = document.getElementById('voiceSel')?.value || '';
  if (mode === 'server' || val.startsWith('edge:')) {
    const voice = val.startsWith('edge:') ? val.slice(5) : (localStorage.getItem('tts.edgeVoice') || '');
    ws?.send?.(JSON.stringify({ type: 'say', text: SAMPLE, voice }));
    addLog(`试听（云端 edg${voice ? 'e · ' + voice : 'e'}）`);
    ttsStateEl.textContent = '语音：正在合成试听…';
  } else {
    stopSpeaking();
    isPreview = true;
    speakSystem(SAMPLE);
  }
});
buildVoiceList();
speechSynthesis?.addEventListener?.('voiceschanged', buildVoiceList);
refreshMics();
navigator.mediaDevices?.addEventListener?.('devicechange', refreshMics);

// 自检模式：连上后自动录 3 秒再回放，无需人工操作
if (SELFTEST) {
  setTimeout(async () => {
    try {
      await startCapture({ selftest: true });
      setTimeout(stopCapture, 3000);
    } catch (err) { addLog(`自检失败：${err.message}`); }
  }, 800);
}

// ── ASR 自检：把 /test.wav 当麦克风，按 100ms 实时推给后端，验证"页面→ASR→页面"整链 ──
const ASR_SELFTEST = new URLSearchParams(location.search).get('selftest') === 'asr';

async function streamTestWav() {
  addLog('ASR 自检：拉取 /test.wav 并模拟麦克风推流', 'ok');
  const res = await fetch('/test.wav');
  if (!res.ok) throw new Error('缺少测试样例：请按 README 生成 data/asr_fixture.wav。');
  const arr = await res.arrayBuffer();
  const ac = new AudioContext({ sampleRate: SAMPLE_RATE });
  const audioBuf = await ac.decodeAudioData(arr);
  const data = audioBuf.getChannelData(0);
  const i16 = new Int16Array(data.length);
  for (let i = 0; i < data.length; i++) i16[i] = Math.max(-1, Math.min(1, data[i])) * 32767;
  await ac.close();

  ws.send(JSON.stringify({ type: 'asr_on' }));
  addLog(`音频时长 ${(i16.length / SAMPLE_RATE).toFixed(2)}s，开始推流（实时 1 倍速）`);
  const FRAME = 1600;
  let f = 0;
  const timer = setInterval(() => {
    if (f * FRAME >= i16.length) {
      // 补 1.2s 静音让 VAD 收句
      for (let k = 0; k < 12; k++) {
        if (ws?.readyState === WebSocket.OPEN) ws.send(new Int16Array(FRAME).buffer);
      }
      clearInterval(timer);
      addLog('推流结束（已补静音触发收句）', 'ok');
      return;
    }
    if (ws?.readyState === WebSocket.OPEN) ws.send(i16.slice(f * FRAME, (f + 1) * FRAME).buffer);
    f++;
  }, 100);
}

if (ASR_SELFTEST) {
  const waitAsr = setInterval(() => {
    if (asrStateEl.className.includes('ok') && ws?.readyState === WebSocket.OPEN) {
      clearInterval(waitAsr);
      streamTestWav().catch((e) => addLog(`ASR 自检失败：${e.message}`, 'warn'));
    }
  }, 300);
  setTimeout(() => clearInterval(waitAsr), 30000);
}
