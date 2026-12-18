// 第 6 步：2D 形象 + 口型 + 眨眼（纯前端 canvas，不需要额外切图）
// 思路：整张立绘不变，只对「嘴部」和「眼部」做局部形变——
// 嘴：按音量把唇部区域纵向拉伸 + 叠一层口腔暗影
// 眼：眨眼时把眼部区域纵向压扁成一条线
const IMG_SRC = '/assets/avatar.jpg';

// 原图（1728×2304）上的关键区域，按比例记，换算到显示尺寸
const ROI = {
  mouth: { cx: 0.524, cy: 0.506, w: 0.150, h: 0.062 },   // 唇部
  leftEye: { cx: 0.404, cy: 0.317, w: 0.105, h: 0.052 },
  rightEye: { cx: 0.618, cy: 0.317, w: 0.105, h: 0.052 },
};

const state = {
  amplitude: 0,      // 0..1 嘴张开程度
  targetAmp: 0,
  blink: 0,          // 0=睁 1=闭
  blinkTarget: 0,
  mode: 'idle',      // idle | listening | thinking | speaking
  headY: 0,
  headRot: 0,
  nodAt: 0,
  hairSway: 0,
  ready: false,
};

let canvas, ctx, img;
let raf = null;
let lastT = 0;

// 拆层（方案C）：头部 + 左右发梢，用于点头、呼吸、发丝摆动
const layers = { ready: false, head: null, hairL: null, hairR: null, meta: null };

async function loadLayers() {
  try {
    const meta = await (await fetch('/assets/layers/layers.json')).json();
    const load = (src) => new Promise((res, rej) => {
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = () => rej(new Error(`layer load failed: ${src}`));
      im.src = src;
    });
    const [head, hairL, hairR] = await Promise.all([
      load('/assets/layers/head.webp'),
      load('/assets/layers/hair_l.webp'),
      load('/assets/layers/hair_r.webp'),
    ]);
    layers.head = head;
    layers.hairL = hairL;
    layers.hairR = hairR;
    layers.meta = meta;
    layers.ready = true;
  } catch (e) {
    console.warn('[avatar] 分层素材没加载成功，退回单图模式：', e.message);
    layers.ready = false;
  }
}

export function initAvatar(canvasEl) {
  canvas = canvasEl;
  ctx = canvas.getContext('2d');
  img = new Image();
  img.onload = () => { state.ready = true; resize(); };
  img.src = IMG_SRC;
  window.addEventListener('resize', resize);
  loadLayers();
  if (raf == null) raf = requestAnimationFrame(loop);
  // 调试用：控制台里可以直接 window.__avatar.setAmplitude(0.8)
  window.__avatar = { setAmplitude, setMode, blinkOnce, pulseMouth, nod, getAvatarState, state };
}

function resize() {
  if (!canvas) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const rect = canvas.getBoundingClientRect();
  canvas.width = Math.max(1, Math.round(rect.width * dpr));
  canvas.height = Math.max(1, Math.round(rect.height * dpr));
}

/** 图像摆放：以高度为基准（略放大），水平居中，纵向偏上，保证头肩在画面里 */
function layout() {
  const cw = canvas.width, ch = canvas.height;
  const scale = (ch / img.height) * 1.16;
  const dw = img.width * scale, dh = img.height * scale;
  return { x: (cw - dw) / 2, y: -(dh - ch) * 0.32, dw, dh, scale };
}

function ellipsePath(cx, cy, rx, ry) {
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
}

function drawMouth(L, a) {
  if (a <= 0.02) return;
  const m = ROI.mouth;
  const cx = L.x + L.dw * m.cx;
  const cy = L.y + L.dh * m.cy;
  const rw = L.dw * m.w * 0.5;
  const rh = L.dh * m.h * 0.5;

  ctx.save();
  // 只在唇部椭圆内改动
  ellipsePath(cx, cy, rw * 1.15, rh * 1.5);
  ctx.clip();

  // 张口效果：只把「下唇以下」往下推，空出来的地方填口腔暗影 + 一条牙齿
  const mouthTop = cy - rh * 0.15;          // 上唇固定线
  const lowerSrcY = (m.cy + 0.02) * img.height;
  const lowerSrcH = img.height * (m.h * 0.5);
  const lowerDstX = L.x + L.dw * (m.cx - m.w / 2);
  const lowerDstY = cy + rh * 0.12 + a * rh * 0.55;
  const lowerDstH = L.dh * (m.h * 0.5) + a * rh * 0.30;

  // 1) 口腔暗影
  const cavity = ctx.createRadialGradient(cx, mouthTop + rh * 0.2, rh * 0.05, cx, mouthTop + rh * 0.2, rw * 0.95);
  cavity.addColorStop(0, `rgba(58,16,20,${0.62 * a})`);
  cavity.addColorStop(0.7, `rgba(64,20,24,${0.45 * a})`);
  cavity.addColorStop(1, 'rgba(46,12,16,0)');
  ctx.fillStyle = cavity;
  ctx.beginPath();
  ctx.ellipse(cx, mouthTop + rh * (0.18 + 0.18 * a), rw * (0.40 + 0.22 * a), rh * (0.10 + 0.42 * a), 0, 0, Math.PI * 2);
  ctx.fill();

  // 2) 上排牙齿：一条浅色窄带贴在口腔上缘
  if (a > 0.25) {
    ctx.save();
    ctx.globalAlpha = Math.min(1, (a - 0.25) * 2.2);
    const teethH = rh * 0.10 * a;
    ctx.fillStyle = 'rgba(226,214,200,0.75)';
    ctx.beginPath();
    ctx.ellipse(cx, mouthTop + rh * 0.12, rw * (0.34 + 0.18 * a), teethH, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 3) 下唇及以下整体下移
  ctx.drawImage(
    img,
    (m.cx - m.w / 2) * img.width, lowerSrcY, m.w * img.width, lowerSrcH,
    lowerDstX, lowerDstY, L.dw * m.w, lowerDstH,
  );

  ctx.restore();
}

function drawBlink(L, b) {
  if (b <= 0.05) return;
  for (const key of ['leftEye', 'rightEye']) {
    const e = ROI[key];
    const cx = L.x + L.dw * e.cx;
    const cy = L.y + L.dh * e.cy;
    const rw = L.dw * e.w * 0.5;
    const rh = L.dh * e.h * 0.5;

    ctx.save();
    ellipsePath(cx, cy, rw * 1.05, rh * 1.9);
    ctx.clip();
    // 把眼部区域纵向压扁
    const targetH = L.dh * 0.004 + L.dh * e.h * (1 - b);
    const topY = cy - rh;
    ctx.drawImage(
      img,
      (e.cx - e.w / 2) * img.width, (e.cy - e.h / 2) * img.height,
      e.w * img.width, e.h * img.height,
      cx - rw, topY, rw * 2, targetH,
    );
    // 眼皮补一条皮肤色压线
    ctx.fillStyle = `rgba(232,196,176,${0.5 * b})`;
    ctx.fillRect(cx - rw, cy - rh * 1.2, rw * 2, rh * 2.4);
    ctx.restore();
  }
}

function loop(t) {
  raf = requestAnimationFrame(loop);
  if (!state.ready || !canvas) return;
  const dt = lastT ? Math.min(0.05, (t - lastT) / 1000) : 0.016;
  lastT = t;

  // 平滑趋近
  state.amplitude += (state.targetAmp - state.amplitude) * Math.min(1, dt * 18);
  state.blink += (state.blinkTarget - state.blink) * Math.min(1, dt * 22);
  // 呼吸 + 发声时的轻点头 + 发梢慢摆（幅度都很小，靠"微动"骗过眼睛）
  state.headY = Math.sin(t / 1500) * 2.8 + (state.mode === 'speaking' ? Math.sin(t / 130) * 2.4 * state.amplitude : 0);
  const nodAge = state.nodAt ? (t - state.nodAt) : 9999;
  const nodPulse = nodAge < 900 ? Math.exp(-nodAge / 220) * (state.nodStrength || 1) * 0.055 : 0;
  state.headRot = Math.sin(t / 3400) * 0.020 + nodPulse + (state.mode === 'speaking' ? Math.sin(t / 210) * 0.032 * state.amplitude : 0);
  state.hairSway = Math.sin(t / 1900) * 4.0 + (state.mode === 'speaking' ? Math.sin(t / 150) * 3.2 * state.amplitude : 0);

  const L = layout();
  ctx.save();
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // 顶部渐变底
  const bg = ctx.createLinearGradient(0, 0, 0, canvas.height);
  bg.addColorStop(0, '#161b26');
  bg.addColorStop(1, '#0c1017');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.translate(0, state.headY * (canvas.height / 800));
  ctx.drawImage(img, L.x, L.y, L.dw, L.dh);

  if (layers.ready) {
    // 头部层：绕颈部锚点微旋转 + 同步做嘴型/眨眼，保证嘴和脸不脱节
    const hm = layers.meta.layers.head;
    const hx = L.x + L.dw * hm.norm.x;
    const hy = L.y + L.dh * hm.norm.y;
    const hw = L.dw * hm.norm.w;
    const hh = L.dh * hm.norm.h;
    const ax = hx + hw * 0.5;
    const ay = hy + hh * 0.92;           // 颈部锚点

    ctx.save();
    ctx.translate(ax, ay);
    ctx.rotate(state.headRot);
    ctx.translate(-ax, -ay);
    ctx.drawImage(layers.head, hx, hy, hw, hh);
    drawMouth(L, state.amplitude);
    drawBlink(L, state.blink);
    ctx.restore();

    // 发梢：向内/向外小幅倾斜
    const drawHair = (imgLayer, meta, dir) => {
      const x = L.x + L.dw * meta.norm.x;
      const y = L.y + L.dh * meta.norm.y;
      const w = L.dw * meta.norm.w;
      const h = L.dh * meta.norm.h;
      const px = x + w * (dir > 0 ? 0.1 : 0.9);
      ctx.save();
      ctx.translate(px, y + h * 0.35);
      ctx.rotate((state.hairSway / 260) * dir);
      ctx.translate(-px, -(y + h * 0.35));
      ctx.drawImage(imgLayer, x, y, w, h);
      ctx.restore();
    };
    drawHair(layers.hairL, layers.meta.layers.hair_l, -1);
    drawHair(layers.hairR, layers.meta.layers.hair_r, 1);
  } else {
    drawMouth(L, state.amplitude);
    drawBlink(L, state.blink);
  }

  // 状态光环
  if (state.mode !== 'idle') {
    const cx = canvas.width / 2;
    const cy = canvas.height * 0.5;
    const pulse = state.mode === 'listening' ? (0.35 + 0.25 * Math.sin(t / 300)) : 0.18;
    const r = Math.min(canvas.width, canvas.height) * 0.42;
    const ring = ctx.createRadialGradient(cx, cy, r * 0.6, cx, cy, r);
    const color = state.mode === 'listening' ? '61,220,151' : state.mode === 'thinking' ? '255,180,84' : '106,168,255';
    ring.addColorStop(0, `rgba(${color},0)`);
    ring.addColorStop(1, `rgba(${color},${pulse})`);
    ctx.fillStyle = ring;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.restore();
}

// ── 对外接口 ─────────────────────────────────────────
export function nod(strength = 1) { state.nodAt = performance.now(); state.nodStrength = strength; }
export function setAmplitude(a) { state.targetAmp = Math.max(0, Math.min(1, a)); }
export function setMode(m) { state.mode = m; }
export function blinkOnce(ms = 120) {
  state.blinkTarget = 1;
  setTimeout(() => { state.blinkTarget = 0; }, ms);
}
export function startBlinkLoop() {
  const tick = () => {
    blinkOnce(110 + Math.random() * 60);
    setTimeout(tick, 2400 + Math.random() * 3600);
  };
  setTimeout(tick, 1500);
}
/** 说话时按字数打节拍：每个字/词张一下嘴（给浏览器语音这种拿不到音量的场景用） */
export function pulseMouth(strength = 0.85, decayMs = 130) {
  setAmplitude(strength);
  setTimeout(() => setAmplitude(0.12), decayMs);
}
export function getAvatarState() { return { ...state }; }