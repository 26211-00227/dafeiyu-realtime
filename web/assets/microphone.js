// Hands-free mode still uses one browser recognition session per sentence.
// Never listen during playback or automatically resume after a hidden page,
// an error, a stop request, or a microphone permission change.
export function webMicrophone({ busy, prepare, show, heard, hint, consent }) {
  let current = null,
    enabled = false,
    retry = 0,
    quiet = 0,
    authorized = false;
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
    if (busy()) {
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
    r.onresult = (event) => {
      if (r !== current || received) return;
      const text = event.results?.[0]?.[0]?.transcript?.trim();
      if (!text) return;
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
      if (!received && ++quiet >= 3) {
        stop();
        hint('一段时间没有听到声音，已结束收音。');
        return;
      }
      show(false, enabled);
      if (enabled) retry = setTimeout(again, 650);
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
      hint(enabled ? '连续对话中，说“结束对话”或点停止即可退出。' : '正在听，试试说“比个心”。');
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
        ? '连续对话会在每次回复结束后重新打开麦克风。点停止或切换到其他标签页就会退出。'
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
    if (enabled) retry = setTimeout(again, 650);
  }
  return { start, stop, pause, active: () => enabled || !!current };
}
