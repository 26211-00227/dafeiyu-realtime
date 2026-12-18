// AudioWorklet：把输入音频切成 100ms / 1600 采样的 Int16 单声道帧，转给主线程
// 采样率由 AudioContext 保证是 16000（Chrome 会自动重采样麦克风流）
class PCMCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.size = 1600;              // 16000Hz * 100ms
    this.buf = new Int16Array(this.size);
    this.n = 0;
    this.sent = 0;
  }

  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    for (let i = 0; i < ch.length; i++) {
      let s = ch[i];
      if (s > 1) s = 1; else if (s < -1) s = -1;
      this.buf[this.n++] = s < 0 ? s * 0x8000 : s * 0x7fff;
      if (this.n === this.size) {
        this.port.postMessage({ type: 'chunk', seq: ++this.sent, pcm: this.buf.buffer }, [this.buf.buffer]);
        this.buf = new Int16Array(this.size);
        this.n = 0;
      }
    }
    return true;
  }
}

registerProcessor('pcm-capture', PCMCapture);