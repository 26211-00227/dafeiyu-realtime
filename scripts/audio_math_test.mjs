// 服务端音频电平算法自测：直接往 WS 发合成的 440Hz 正弦 PCM，核对后端 rms/peak/帧计数
import WebSocket from 'ws';

const ws = new WebSocket('ws://127.0.0.1:8765/ws');
const RATE = 16000, FRAMES = 10, PER = 1600;
let metrics = [], summary = null;

const sine = (freq, amp, n) => {
  const b = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) {
    const s = Math.round(Math.sin((2 * Math.PI * freq * i) / RATE) * amp * 32767);
    b.writeInt16LE(s, i * 2);
  }
  return b;
};

ws.on('open', () => {
  // 预期 rms 与 peak：正弦波 rms = amp/√2 ≈ 0.7071*amp
  const amp = 0.5;
  for (let i = 0; i < FRAMES; i++) ws.send(sine(440, amp, PER));
  setTimeout(() => ws.send(JSON.stringify({ type: 'audio_summary' })), 400);
});

ws.on('message', (data) => {
  const m = JSON.parse(data.toString());
  if (m.type === 'audio_metric') metrics.push(m);
  if (m.type === 'audio_summary_ack') { summary = m; finish(); }
});

function finish() {
  const expectRms = 0.5 / Math.SQRT2;      // ≈0.3536
  const expectPeak = 0.5;                  // ≈0.5
  const got = metrics[metrics.length - 1] ?? {};
  const okRms = Math.abs((got.rms ?? 0) - expectRms) < 0.02;
  const okPeak = Math.abs((got.peak ?? 0) - expectPeak) < 0.03;
  const okFrames = summary?.frames === FRAMES;
  const okSeconds = Math.abs((summary?.seconds ?? 0) - (FRAMES * PER / RATE)) < 0.05;
  console.log(JSON.stringify({
    ok: okRms && okPeak && okFrames && okSeconds,
    expect: { rms: +expectRms.toFixed(4), peak: expectPeak, frames: FRAMES, seconds: FRAMES * PER / RATE },
    server: { rms: got.rms, peak: got.peak, frames: summary?.frames, seconds: summary?.seconds, bytes: summary?.bytes },
    checks: { okRms, okPeak, okFrames, okSeconds },
    metricSamples: metrics.length,
  }, null, 2));
  ws.close();
  process.exit(okRms && okPeak && okFrames && okSeconds ? 0 : 1);
}

setTimeout(() => { console.error('timeout'); process.exit(2); }, 8000);