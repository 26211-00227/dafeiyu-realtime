// Runs in a private module worker. No fetches: the parent transfers the four
// binary resources, pronunciation dictionary, reference spectrogram and runtime.
export function localSpeechWorker() {
  let ort,
    encoder,
    decoder,
    vocoder,
    lex,
    reference,
    refIDs,
    interp = 0;
  const F = Float32Array;
  const emit = (job, kind, detail) => self.postMessage({ job, kind, detail });
  const tensor = (data, shape, type = 'float32') => new ort.Tensor(type, data, shape);
  const scalar = (x) => tensor(F.of(x), []);
  const ids = (arr) => tensor(BigInt64Array.from(arr, BigInt), [1, arr.length], 'int64');
  const alphabet =
    '诶 比 西 迪 伊 艾弗 吉 艾尺 艾 杰 凯 艾勒 艾姆 恩 欧 皮 丘 阿尔 艾斯 提 优 维 达不溜 艾克斯 歪 贼'.split(
      ' ',
    );
  function tokenize(text) {
    text = text
      .normalize('NFKC')
      .replace(/[a-z]/gi, (c) => alphabet[c.toUpperCase().charCodeAt(0) - 65])
      .replace(/\d/g, (c) => '零一二三四五六七八九'[+c])
      .replace(/[，、；:]/g, ',')
      .replace(/。/g, '.')
      .replace(/\s+/g, ' ');
    const result = [];
    for (let i = 0; i < text.length;) {
      let match = false;
      for (let n = Math.min(8, text.length - i); n; n--) {
        const key = text.slice(i, i + n);
        if (Object.hasOwn(lex, key)) {
          result.push(...lex[key]);
          i += n;
          match = true;
          break;
        }
      }
      if (!match) i++;
    }
    return result;
  }
  const decode = (b) => new TextDecoder().decode(b);
  async function open(bytes) {
    const url = URL.createObjectURL(new Blob([bytes.runtime], { type: 'text/javascript' }));
    try {
      ort = await import(url);
    } finally {
      URL.revokeObjectURL(url);
    }
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.wasmBinary = bytes.wasm;
    ort.env.wasm.proxy = false;
    const [text, dict] = JSON.parse(decode(bytes.vocabulary));
    lex = dict;
    reference = new F(bytes.reference);
    refIDs = tokenize(text);
    if (refIDs.length < 8 || reference.length % 100) throw Error('音色数据不完整');
    const create = async (name) => {
      const s = await ort.InferenceSession.create(new Uint8Array(bytes[name]), {
        executionProviders: ['wasm'],
        graphOptimizationLevel: 'all',
        enableCpuMemArena: false,
      });
      delete bytes[name];
      return s;
    };
    encoder = await create('encoder');
    decoder = await create('decoder');
    vocoder = await create('synth');
    emit(0, 'ready');
  }
  // Vocos produces polar STFT coefficients (513 bins per frame). Restore
  // conjugate symmetry and overlap-add the inverse FFTs with a periodic Hann window.
  const N = 1024,
    H = 256,
    sin = new F(N),
    cos = new F(N),
    rev = new Uint16Array(N);
  for (let i = 0; i < N; i++) {
    sin[i] = Math.sin((i * 2 * Math.PI) / N);
    cos[i] = Math.cos((i * 2 * Math.PI) / N);
    let j = i;
    for (let k = 0; k < 10; k++) {
      rev[i] = (rev[i] << 1) | (j & 1);
      j >>= 1;
    }
  }
  function waveform(out) {
    const re = new F(N),
      im = new F(N),
      mag = out.mag.data,
      x = out.x.data,
      y = out.y.data;
    const frames = mag.length / 513;
    if (!Number.isInteger(frames) || frames < 2) throw Error('合成结果不完整');
    const samples = new F((frames - 1) * H + N),
      power = new F(samples.length);
    for (let t = 0; t < frames; t++) {
      for (let i = 0; i < N; i++) {
        const k = (i <= 512 ? i : N - i) * frames + t,
          index = rev[i];
        re[index] = mag[k] * x[k];
        im[index] = mag[k] * y[k] * (i > 512 ? -1 : 1);
      }
      for (let width = 2; width <= N; width *= 2) {
        const stride = N / width,
          half = width >> 1;
        for (let a = 0; a < N; a += width) {
          for (let j = 0; j < half; j++) {
            const i = a + j,
              k = i + half,
              idx = j * stride;
            const r = cos[idx] * re[k] - sin[idx] * im[k],
              q = sin[idx] * re[k] + cos[idx] * im[k];
            re[k] = re[i] - r;
            im[k] = im[i] - q;
            re[i] += r;
            im[i] += q;
          }
        }
      }
      for (let n = 0; n < N; n++) {
        const w = (1 - cos[n]) * 0.5;
        samples[t * H + n] += (re[n] * w) / N;
        power[t * H + n] += w * w;
      }
    }
    const result = samples.slice(512, -512);
    let peak = 0;
    for (let i = 0; i < result.length; i++) {
      result[i] /= Math.max(1e-6, power[i + 512]);
      peak = Math.max(peak, Math.abs(result[i]));
    }
    if (!(peak > 0.0001) || !Number.isFinite(peak)) throw Error('这句话没有可朗读的内容');
    const gain = Math.min(4, 0.9 / peak);
    for (let i = 0; i < result.length; i++)
      result[i] *= gain * Math.min(1, i / 150, (result.length - i) / 350);
    return result;
  }
  function noise(target, seed) {
    function rand() {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return (seed + 0.5) / 4294967296;
    }
    for (let k = 0; k < target.length; k += 2) {
      const r = Math.sqrt(-2 * Math.log(rand())),
        theta = Math.PI * 2 * rand();
      target[k] = r * Math.cos(theta);
      target[k + 1] = r * Math.sin(theta);
    }
  }
  async function run(job, text, steps) {
    const tokens = tokenize(text);
    if (!tokens.some((n) => n > 13)) throw Error('请至少输入一个汉字');
    if (tokens.length > 115) throw Error('请将文字分成短句');
    const promptLen = reference.length / 100;
    const { text_condition: cond } = await encoder.run({
      tokens: ids(tokens),
      prompt_tokens: ids(refIDs),
      prompt_features_len: tensor(BigInt64Array.of(BigInt(promptLen)), [], 'int64'),
      speed: scalar(0.914),
    });
    const [b, n, d] = cond.dims;
    if (n <= promptLen || n > 1600 || b !== 1 || d !== 100) throw Error('请试试长短适中的中文短句');
    const x = new F(n * d),
      speech = new F(n * d);
    speech.set(reference);
    noise(
      x,
      tokens.reduce((v, c) => (Math.imul(v, 31) + c) | 0, 763),
    );
    const xs = tensor(x, [1, n, d]),
      ss = tensor(speech, [1, n, d]);
    const at = (k) => k / (2 * steps - k);
    for (let k = 0; k < steps; k++) {
      if (interp !== job) return;
      emit(job, 'progress', k / steps);
      const t = at(k);
      const { v } = await decoder.run({
        t: scalar(t),
        x: xs,
        text_condition: cond,
        speech_condition: ss,
        guidance_scale: scalar(1),
      });
      const field = v.data,
        dt = at(k + 1) - t;
      for (let i = 0; i < x.length; i++) x[i] += field[i] * dt;
      v.dispose();
      await new Promise((res) => setTimeout(res, 0));
    }
    if (interp !== job) return;
    const len = n - promptLen,
      mel = new F(len * d);
    for (let i = 0; i < len; i++)
      for (let j = 0; j < d; j++) mel[j * len + i] = x[(promptLen + i) * d + j] * 10;
    const out = await vocoder.run({ mels: tensor(mel, [1, d, len]) });
    const pcm = waveform(out);
    Object.values(out).forEach((t) => t.dispose());
    if (interp === job) self.postMessage({ job, kind: 'audio', pcm }, [pcm.buffer]);
  }
  let chain = Promise.resolve();
  self.onmessage = ({ data }) => {
    interp = data.job;
    if (data.kind === 'cancel') return;
    chain = chain
      .then(() => {
        if (data.kind === 'open') return open(data.bytes);
        if (data.job === interp) return run(data.job, data.text, Math.max(2, Math.min(6, data.steps || 4)));
      })
      .catch((e) => emit(data.job, 'error', e.message));
  };
}
