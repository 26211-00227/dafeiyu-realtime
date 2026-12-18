// LLM 流式接入：优先真实 DeepSeek（OpenAI 兼容 /chat/completions），没有 key 就走本地 mock
// 设计目标是"话音落地即开口"：短句、少废话、首 token 尽量快。

const PROVIDER = (process.env.LLM_PROVIDER || 'auto').toLowerCase();
const API_KEY = process.env.LLM_API_KEY || process.env.DEEPSEEK_API_KEY || '';
const BASE_URL = process.env.LLM_BASE_URL || 'https://api.deepseek.com';
const MODEL = process.env.LLM_MODEL || 'deepseek-chat';

export const llmInfo = {
  provider: API_KEY ? 'deepseek' : 'mock',
  model: API_KEY ? MODEL : 'mock-persona',
  baseUrl: API_KEY ? BASE_URL : null,
  hasKey: Boolean(API_KEY),
};

const SYSTEM_PROMPT = `你是「大肥鱼」，一个住在电脑里的语音助手，语气活泼、口语化、有点小得意。
规则：
1. 只说你真的要"念出来"的话，不要用 markdown、不要列表、不要括号解释。
2. 回答控制在一到两句话，最长不超过 60 个字，因为要立刻被念出来。
3. 别人问什么就答什么，别客套，别重复对方的话。
4. 不确定的事就说不知道，别编。`;

function mockReply(text) {
  const t = (text || '').trim();
  if (/几点|时间/.test(t)) return '现在快晚上八点了，你该歇会儿了。';
  if (/名字|你是谁/.test(t)) return '我是大肥鱼，你的语音小助手，刚学会听你说话。';
  if (/测试|听得到|听得见|听清/.test(t)) return '听得很清楚，你把整条链路都打通了。';
  if (/天气/.test(t)) return '我这边看不到天气，你抬头看看窗外更快。';
  if (/累|困|睡/.test(t)) return '那就别熬了，早点睡，我明天还在。';
  if (!t) return '我在，你说。';
  return `你说「${t.slice(0, 24)}」，我听到了。不过我现在还没接上真模型，接上之后就能好好答你了。`;
}

/** 流式吐字：onDelta(片段) / onDone(全文, 统计) */
export async function streamChat({ messages, onDelta, onDone, signal }) {
  const t0 = Date.now();
  let firstTokenMs = null;
  let full = '';
  const push = (piece) => {
    if (!piece) return;
    if (firstTokenMs === null) firstTokenMs = Date.now() - t0;
    full += piece;
    onDelta(piece);
  };

  if (llmInfo.provider === 'mock') {
    const reply = mockReply(messages[messages.length - 1]?.content || '');
    for (const ch of reply) {
      if (signal?.aborted) break;
      push(ch);
      await new Promise((r) => setTimeout(r, 18));
    }
    onDone({ text: full, firstTokenMs: firstTokenMs ?? Date.now() - t0, totalMs: Date.now() - t0, provider: 'mock' });
    return;
  }

  const body = {
    model: MODEL,
    messages: [{ role: 'system', content: SYSTEM_PROMPT }, ...messages],
    stream: true,
    temperature: 0.7,
    max_tokens: 200,
  };

  const res = await fetch(`${BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${API_KEY}` },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.body) {
    const errText = await res.text().catch(() => '');
    throw new Error(`LLM ${res.status}: ${errText.slice(0, 200)}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let idx;
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line || line.startsWith(':')) continue;
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (payload === '[DONE]') {
        onDone({ text: full, firstTokenMs: firstTokenMs ?? Date.now() - t0, totalMs: Date.now() - t0, provider: 'deepseek' });
        return;
      }
      try {
        const json = JSON.parse(payload);
        const delta = json.choices?.[0]?.delta?.content;
        if (delta) push(delta);
      } catch { /* 忽略半包 */ }
    }
  }
  onDone({ text: full, firstTokenMs: firstTokenMs ?? Date.now() - t0, totalMs: Date.now() - t0, provider: 'deepseek' });
}