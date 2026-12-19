// Hands-free speech sessions. Listening during playback requires explicit headphone mode.
export function webMicrophone({
  busy,
  prepare,
  show,
  heard,
  hint,
  consent,
  allowInterruption = () => false,
  interim = () => {},
  interrupt = () => {},
}) {
  let current = null,
    enabled = false,
    retry = 0,
    quiet = 0,
    authorized = false;
  const duplex = () => enabled && allowInterruption();
  function stop() {
    clearTimeout(retry);
    enabled = false;
    const old = current;
    current = null;
    if (old)
      try {
        old.abort();
      } catch {}
    show(false, false);
  }
  function again() {
    clearTimeout(retry);
    if (!enabled || current) return;
    if (document.hidden) {
      stop();
      return;
    }
    if (!duplex() && busy()) {
      retry = setTimeout(again, 240);
      return;
    }
    begin();
  }
  function begin() {
    const Reader = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Reader) {
      stop();
      hint('这个浏览器不支持语音识别。请使用输入框。');
      return;
    }
    if (document.hidden) {
      stop();
      return;
    }
    let r,
      received = false;
    try {
      r = current = new Reader();
    } catch {
      stop();
      hint('这台设备暂时不能使用麦克风。');
      return;
    }
    r.lang = 'zh-CN';
    r.continuous = false;
    r.interimResults = true;
    let interrupted = false;
    r.onresult = (event) => {
      if (r !== current || received) return;
      const result = event.results?.[event.resultIndex || 0];
      const text = result?.[0]?.transcript?.trim();
      if (!text) return;
      if (!interrupted && duplex() && busy()) {
        interrupted = true;
        interrupt();
      }
      if (result.isFinal === false) {
        interim(text);
        return;
      }
      received = true;
      quiet = 0;
      hint('');
      if (/^停止(对话|收音|聆听)|^结束对话/.test(text)) {
        stop();
        hint('已结束收音。');
        return;
      }
      heard(text);
    };
    r.onend = () => {
      if (r !== current) return;
      current = null;
      if (!received && !busy() && ++quiet >= 12) {
        stop();
        hint('一段时间没有听到声音，已结束收音。');
        return;
      }
      show(false, enabled);
      if (enabled) retry = setTimeout(again, duplex() ? 180 : 420);
      else if (!received) hint('没有听清，可以点一下再说。');
    };
    r.onerror = (e) => {
      if (r !== current) return;
      if (e.error === 'no-speech' && enabled) return;
      stop();
      hint(
        e.error === 'not-allowed'
          ? '麦克风权限未开启，可在浏览器中允许或直接打字。'
          : '语音识别暂不可用，请检查网络和麦克风，或直接打字。',
      );
    };
    try {
      show(true, enabled);
      if (!busy()) hint(enabled ? '正在听，说“结束对话”或点停止即可退出。' : '正在听，试试说“比个心”。');
      r.start();
    } catch {
      stop();
      hint('请检查麦克风权限或改用输入框。');
    }
  }
  function start(loop = false) {
    if (enabled || current) {
      stop();
      hint('收音已停止。');
      return;
    }
    if (!window.SpeechRecognition && !window.webkitSpeechRecognition) {
      begin();
      return;
    }
    if (loop || !authorized) {
      const description = loop
        ? (allowInterruption()
            ? '请戴耳机，白璃回答时也会收音，说话可打断她。'
            : '每次回复结束后会自动继续听。') + '点停止或切换标签页就会退出。'
        : '语音指令每次听一句。';
      if (!consent(description + '浏览器可能把语音发送给它的在线识别服务，是否开始？')) return;
      authorized = true;
    }
    prepare();
    enabled = loop;
    quiet = 0;
    begin();
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && (current || enabled)) stop();
  });
  window.addEventListener('pagehide', stop);
  function pause() {
    if (!current) return;
    const old = current;
    current = null;
    try {
      old.abort();
    } catch {}
    show(false, enabled);
    if (enabled) retry = setTimeout(again, duplex() ? 180 : 420);
  }
  function resumeNow() {
    if (!enabled || current || document.hidden) return;
    clearTimeout(retry);
    prepare();
    quiet = 0;
    begin();
  }
  return { start, stop, pause, resumeNow, listening: () => !!current, active: () => enabled || !!current };
}
