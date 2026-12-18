// LLM 流式自测：连 WS → 发 ask → 收 llm_start/llm_delta/llm_done，测量首 token 与总耗时
// 用法: node scripts/llm_test.mjs "你是谁" ["第二句测试"]
import WebSocket from 'ws';

const questions = process.argv.slice(2);
const list = questions.length ? questions : ['你是谁', '现在几点了', '你能帮我记账吗'];
const URL = process.env.WS_URL || 'ws://127.0.0.1:8765/ws';

const ws = new WebSocket(URL);
const results = [];
let i = 0;
let t0 = 0;
let acc = '';

ws.on('open', () => { console.log(`[ws] connected ${URL}`); });
ws.on('message', (raw, isBinary) => {
  if (isBinary) return;
  let m; try { m = JSON.parse(raw.toString()); } catch { return; }
  if (m.type === 'ready') { ask(); }
  else if (m.type === 'llm_start') {
    t0 = Date.now();
    acc = '';
    console.log(`\n>> 问：${m.text}  [${m.provider}/${m.model}]`);
    process.stdout.write('<< 答：');
  } else if (m.type === 'llm_delta') {
    acc += m.text;
    process.stdout.write(m.text);
  } else if (m.type === 'llm_done') {
    console.log('');
    results.push({
      question: list[i - 1],
      answer: m.text,
      firstTokenMs: Date.now() - t0 - (m.totalMs - (m.firstTokenMs ?? 0)) + (m.firstTokenMs ?? 0) === undefined ? null : m.firstTokenMs,
      serverSideFirstTokenMs: m.firstTokenMs,
      totalMs: m.totalMs,
      provider: m.provider,
    });
    next();
  } else if (m.type === 'llm_error') {
    console.log(`\n[error] ${m.message}`);
    process.exit(1);
  }
});

function ask() {
  if (i >= list.length) { finish(); return; }
  const q = list[i++];
  ws.send(JSON.stringify({ type: 'ask', text: q }));
}
function next() { setTimeout(ask, 300); }

function finish() {
  console.log('\n' + JSON.stringify({ ok: results.every((r) => r.answer && r.answer.length > 0), results }, null, 2));
  ws.close();
  process.exit(0);
}

ws.on('error', (e) => { console.error('[ws] error', e.message); process.exit(1); });
setTimeout(() => { console.error('timeout'); process.exit(2); }, 90000);