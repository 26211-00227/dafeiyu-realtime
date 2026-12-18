// 稳定性压测（温和版）：连续多轮对话 + 采样内存，验证不断线、不泄漏、不崩
// 用法: node scripts/soak_test.mjs [轮数] [间隔毫秒]
import WebSocket from 'ws';

const ROUNDS = Number(process.argv[2] || 8);
const GAP = Number(process.argv[3] || 2500);
const URL = process.env.WS_URL || 'ws://127.0.0.1:8765/ws';
const HEALTH = process.env.HEALTH_URL || 'http://127.0.0.1:8765/health';
const questions = [
  '你好，随便聊一句',
  '今天心情怎么样',
  '用一句话说说你自己',
  '帮我数到五',
  '现在该做点什么好',
  '你最喜欢什么颜色',
  '给我讲个笑话',
  '总结一下我们刚才聊了什么',
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ws = new WebSocket(URL);
const report = { rounds: [], rssMB: [], disconnects: 0, errors: [], ok: false };
let turnDone = null;
let turnBuf = '';

ws.on('open', () => console.log(`[soak] connected ${URL}`));
ws.on('close', () => { report.disconnects += 1; console.log('[soak] ws closed'); });
ws.on('error', (e) => { report.errors.push(e.message); });
ws.on('message', (raw, isBinary) => {
  if (isBinary) return;
  let m; try { m = JSON.parse(raw.toString()); } catch { return; }
  if (m.type === 'llm_delta') turnBuf += m.text;
  if (m.type === 'llm_error') report.errors.push(`llm: ${m.message}`);
  if (m.type === 'llm_done') turnDone?.(m);
  if (m.type === 'tts_error') report.errors.push(`tts: ${m.message}`);
});

async function health() {
  try {
    const r = await fetch(HEALTH);
    return await r.json();
  } catch (e) { return { error: e.message }; }
}

async function main() {
  await sleep(1200);
  for (let i = 0; i < ROUNDS; i++) {
    const q = questions[i % questions.length];
    const t0 = Date.now();
    turnBuf = '';
    const done = new Promise((resolve) => { turnDone = resolve; });
    ws.send(JSON.stringify({ type: 'ask', text: q, tts: 'system' }));
    const res = await Promise.race([done, sleep(30000).then(() => ({ timeout: true }))]);
    turnDone = null;
    const h = await health();
    report.rounds.push({
      i: i + 1,
      q,
      answer: (res?.text || turnBuf).slice(0, 40),
      firstTokenMs: res?.firstTokenMs ?? null,
      totalMs: res?.totalMs ?? Date.now() - t0,
      timeout: Boolean(res?.timeout),
      rssMB: h.rssMB ?? null,
      clients: h.clients ?? null,
    });
    if (h.rssMB) report.rssMB.push(h.rssMB);
    console.log(`[soak] #${i + 1} ${q} → ${(res?.text || turnBuf).slice(0, 24)} (${res?.totalMs ?? '?'}ms, rss=${h.rssMB}MB)`);
    await sleep(GAP);
  }
  const h = await health();
  const rss = report.rssMB;
  report.ok = report.disconnects === 0 && report.errors.length === 0 && report.rounds.every((r) => !r.timeout);
  report.summary = {
    rounds: report.rounds.length,
    timeouts: report.rounds.filter((r) => r.timeout).length,
    rssStartMB: rss[0],
    rssEndMB: rss[rss.length - 1],
    rssGrowthMB: rss.length ? rss[rss.length - 1] - rss[0] : null,
    counters: h.counters,
    stillConnected: ws.readyState === WebSocket.OPEN,
  };
  console.log('\n' + JSON.stringify(report, null, 2));
  ws.close();
  process.exit(report.ok ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });