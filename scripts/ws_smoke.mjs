// WS 冒烟测试：连上 -> 收 hello/ready -> 发 text 收 echo -> 发 ping 收 pong -> 发一段二进制音频帧收 audio_metric
import WebSocket from 'ws';

const ws = new WebSocket('ws://127.0.0.1:8765/ws');
const got = [];
const done = (code = 0) => {
  console.log(JSON.stringify({ ok: code === 0, messages: got }, null, 2));
  ws.close();
  process.exit(code);
};
const timer = setTimeout(() => { console.error('timeout'); done(2); }, 8000);

ws.on('open', () => { got.push('open'); });
ws.on('message', (data, bin) => {
  if (bin) return;
  const m = JSON.parse(data.toString());
  got.push(m.type);
  if (m.type === 'hello') ws.send(JSON.stringify({ type: 'text', text: '你好大肥鱼' }));
  else if (m.type === 'echo') {
    got.push(`echo=${m.text}`);
    ws.send(JSON.stringify({ type: 'ping', ts: Date.now() }));
  } else if (m.type === 'pong') {
    ws.send(Buffer.alloc(3200, 1)); // 100ms 16k 16bit 单声道
  } else if (m.type === 'audio_metric') {
    got.push(`audio_metric=${m.bytes}`);
    clearTimeout(timer);
    done(0);
  }
});
ws.on('error', (e) => { console.error('ws error', e.message); done(1); });