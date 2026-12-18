// Optional web-only chat. A connection exists only until this page is closed.
// Never log or persist credentials, fetch third-party model lists, or follow
// redirects carrying conversation history or a bearer token.
const $ = (id) => document.getElementById(id);
let connection = null,
  active = null;

export function modelEndpoint(input) {
  const url = new URL(input.trim());
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash)
    throw Error('请使用不含密码和参数的模型接口地址。');
  if (url.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
    throw Error('外部服务需要使用 https 地址。');
  url.pathname = url.pathname.replace(/\/+$/, '');
  if (!url.pathname.endsWith('/chat/completions')) {
    url.pathname = (url.pathname === '/' ? '/v1' : url.pathname) + '/chat/completions';
  }
  return url;
}
export const currentModel = () =>
  connection ? { origin: connection.url.origin, model: connection.model } : null;
export function disconnectRequest() {
  active?.abort();
  active = null;
}
export async function complete(messages, { signal, vision = false } = {}) {
  const dest = connection;
  if (!dest) throw Error('还没有连接对话模型。');
  const controller = new AbortController();
  if (!vision) {
    disconnectRequest();
    active = controller;
  }
  const key = dest.key;
  const cancel = () => controller.abort();
  signal?.addEventListener('abort', cancel, { once: true });
  let expired = false;
  const timer = setTimeout(() => {
    expired = true;
    controller.abort();
  }, 60000);
  try {
    const result = await fetch(dest.url.href, {
      method: 'POST',
      signal: controller.signal,
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: 'Bearer ' + key } : {}) },
      body: JSON.stringify({ model: dest.model, messages, stream: false, max_tokens: vision ? 700 : 300 }),
    });
    if (!result.ok) throw Error('模型请求失败（' + result.status + '），请检查地址、密钥和模型名称。');
    const text = (await result.json()).choices?.[0]?.message?.content;
    if (dest !== connection || signal?.aborted) throw new DOMException('已停止', 'AbortError');
    if (typeof text !== 'string' || !text.trim())
      throw Error('没有收到可显示的回复，请检查模型是否支持此功能。');
    return text.trim();
  } catch (err) {
    if (expired) throw Error('模型响应超时，可以稍后重试。');
    if (err instanceof TypeError) throw Error('无法连接，请检查网络及服务商是否允许浏览器跨域请求。');
    throw err;
  } finally {
    signal?.removeEventListener('abort', cancel);
    clearTimeout(timer);
    if (active === controller) active = null;
  }
}
export function setupOnline(openTab, stop) {
  if (!window.BUNDLED) {
    $('onlineOptions').hidden = true;
    return;
  }
  const options = $('onlineOptions');
  const status = $('modelStatus');
  const button = $('connectModel');
  $('configureModel').onclick = () => {
    openTab('dialogue');
    options.open = true;
    options.scrollIntoView({ block: 'nearest' });
    $('provider').focus({ preventScroll: true });
  };
  button.onclick = () => {
    if (connection) {
      stop();
      connection = null;
      status.textContent = '已断开，本页已清除密钥。';
      button.textContent = '启用本次连接';
      $('conn').textContent = '本机互动 · 白璃音色';
      $('visionInfo').textContent = '可以预览一张图片。发送分析前请先设置支持图片的模型。';
      $('llmstate').textContent = '当前使用本机动作指令与日常短句。';
      $('provider').disabled = $('providerModel').disabled = false;
      $('providerKey').hidden = false;
      return;
    }
    try {
      const model = $('providerModel').value.trim();
      const url = modelEndpoint($('provider').value);
      if (!model) throw Error('请填写服务商给出的模型名称。');
      const key = $('providerKey').value.trim();
      if (
        !confirm('使用 ' + url.origin + ' 处理自由对话？对话文字和启用的记忆会发送给该服务。图片需逐张确认。')
      )
        return;
      connection = { url, model, key };
      $('providerKey').value = '';
      $('providerKey').hidden = true;
      $('provider').disabled = $('providerModel').disabled = true;
      $('conn').textContent = '对话模型 · ' + model.slice(0, 16);
      $('llmstate').textContent = '当前接口为 ' + url.origin + '，发送对话时才会访问。';
      status.textContent = '已设置，发送第一条消息时验证连接。';
      button.textContent = '断开并清除密钥';
      $('visionInfo').textContent = '将使用 ' + model + ' 分析图片。只取一帧，发送前会再次确认。';
    } catch (err) {
      status.textContent = err instanceof TypeError ? '请填写正确的接口地址。' : err.message;
    }
  };
}
