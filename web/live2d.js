// Live2D 渲染（方案G）：用 pixi-live2d-display 播 Hiyori 官方示例模型
// 暴露和旧 canvas 版一致的接口：setAmplitude / setMode / nod / blinkOnce
// 模型来源：Live2D Inc. 官方示例数据（Live2D/CubismWebSamples），使用需遵守
// 《無償提供マテリアルの使用許諾契約書》与《Live2D Cubism サンプルデータ利用条件》，须标注版权。
const MODEL_URL = '/assets/live2d/hiyori/Hiyori.model3.json';

const st = {
  ready: false,
  app: null,
  model: null,
  amp: 0,
  targetAmp: 0,
  mode: 'idle',
  headX: 0,
  headY: 0,
  headZ: 0,
  emotion: { smile: 0, browY: 0, browAngle: 0, browForm: 0 },
  emotTarget: { smile: 0, browY: 0, browAngle: 0, browForm: 0 },
  gesture: 0,
  nodAt: 0,
  lastT: 0,
  raf: 0,
};

export function isSupported() {
  return typeof window.PIXI !== 'undefined' && !!window.PIXI?.live2d?.Live2DModel && typeof window.Live2DCubismCore !== 'undefined';
}

export async function init(container) {
  if (!isSupported()) return false;
  const PIXI = window.PIXI;

  const app = new PIXI.Application({
    backgroundAlpha: 0,
    antialias: true,
    autoStart: true,
    resizeTo: container,
    resolution: Math.min(2, window.devicePixelRatio || 1),
  });
  container.innerHTML = '';
  container.appendChild(app.view);
  app.view.style.width = '100%';
  app.view.style.height = '100%';
  st.app = app;

  const model = await PIXI.live2d.Live2DModel.from(MODEL_URL, { autoInteract: false });
  app.stage.addChild(model);
  st.model = model;

  const fit = () => {
    const w = app.screen.width;
    const h = app.screen.height;
    // 上半身取景：锚点放顶部中央，只露出头到胸
    const scale = (h * 1.9) / model.height;
    model.anchor.set(0.5, 0);
    model.scale.set(scale);
    model.x = w / 2;
    model.y = -(model.height * scale) * 0.05;
  };
  fit();
  window.addEventListener('resize', () => setTimeout(fit, 60));

  // 视线跟随鼠标
  const gaze = { x: 0, y: 0, tx: 0, ty: 0 };
  st.gaze = gaze;
  app.view.addEventListener('pointermove', (e) => {
    const rect = app.view.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width - 0.5;    // -0.5 ~ 0.5
    const ny = (e.clientY - rect.top) / rect.height - 0.5;
    gaze.tx = Math.max(-0.7, Math.min(0.7, nx * 1.6));
    gaze.ty = Math.max(-0.6, Math.min(0.6, ny * 1.4));
  });
  app.view.addEventListener('pointerleave', () => { gaze.tx = 0; gaze.ty = 0; });

  // 随机待机动作：每 8~15 秒换一个 Idle，避免看起来像卡住
  const idleTimer = setInterval(() => {
    const mm = model.internalModel.motionManager;
    const cur = mm?.state?.currentGroup;
    if (cur && cur !== 'Idle') return;             // 正在做别的动作就不打扰
    const n = (model.internalModel.settings?.motions?.Idle || []).length || 1;
    const idx = Math.floor(Math.random() * n);
    try { model.motion('Idle', idx); } catch {}
  }, 8000 + Math.random() * 7000);
  st.idleTimer = idleTimer;
  // 点她一下：命中判定 + 播放模型自带的 TapBody 动作
  app.view.style.cursor = 'pointer';
  app.view.addEventListener('pointerdown', (e) => {
    const rect = app.view.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    let hit = null;
    try { hit = model.hitTest(px, py); } catch {}
    const area = Array.isArray(hit) && hit.length ? hit[0] : null;
    // 命中身体区域才反应，点到空白处不打扰
    if (!area && !(px > rect.width * 0.25 && px < rect.width * 0.75)) return;
    try { model.motion('TapBody'); } catch {}
    st.nodAt = performance.now();
    st.tapHandler?.(area || 'Body');
  });

  // 眨眼交给模型的 EyeBlink 组；这里只负责口型和头部
  // 包住 coreModel.update：在真正提交参数前最后写一次，保证不被 motion/物理覆盖
  const cm0 = model.internalModel.coreModel;
  const origUpdate = cm0.update.bind(cm0);
  cm0.update = function patchedUpdate(...args) {
    const p = st.pending;
    if (p) {
      try {
        // 只有"说话"时才由我们控制头部；待机/动作期间交给模型自带 motion，动作才不会被压平
        const speaking = st.mode === 'speaking';
        if (speaking) {
          cm0.setParameterValueById('ParamAngleX', p.x);
          cm0.setParameterValueById('ParamAngleY', p.y);
          cm0.setParameterValueById('ParamAngleZ', p.z);
        }
        const e = st.emotion;
        cm0.setParameterValueById('ParamEyeLSmile', e.smile);
        cm0.setParameterValueById('ParamEyeRSmile', e.smile);
        cm0.setParameterValueById('ParamBrowLY', e.browY);
        cm0.setParameterValueById('ParamBrowRY', e.browY);
        cm0.setParameterValueById('ParamBrowLAngle', e.browAngle);
        cm0.setParameterValueById('ParamBrowRAngle', e.browAngle);
        cm0.setParameterValueById('ParamBrowLForm', e.browForm);
        cm0.setParameterValueById('ParamBrowRForm', e.browForm);
        const gs = st.gesture;
        cm0.setParameterValueById('ParamArmLA', -1.5 - 3.5 * gs);
        cm0.setParameterValueById('ParamArmRA', 1.5 + 3.5 * gs);
        cm0.setParameterValueById('ParamHandL', 0.25 * gs);
        cm0.setParameterValueById('ParamHandR', -0.25 * gs);
        cm0.setParameterValueById('ParamMouthOpenY', p.mouth);
        cm0.setParameterValueById('ParamMouthForm', 0.15 + p.mouth * 0.35);

        // 视线：思考时往上看，其余跟随鼠标（说话时轻微回中）
        const g = st.gaze || { x: 0, y: 0 };
        const damp = speaking ? 0.4 : 1;
        if (st.mode === 'thinking') {
          cm0.setParameterValueById('ParamEyeBallX', 0.5);
          cm0.setParameterValueById('ParamEyeBallY', 0.45);
        } else {
          cm0.setParameterValueById('ParamEyeBallX', g.x * damp);
          cm0.setParameterValueById('ParamEyeBallY', g.y * damp);
        }
      } catch {}
    }
    return origUpdate(...args);
  };

  st.ready = true;  window.__l2d = { setAmplitude, setMode, setEmotion, nod, getState, tapBody, model, st };
  tick();
  return true;
}

function core() {
  return st.model?.internalModel?.coreModel || null;
}

function setParam(id, value) {
  const c = core();
  if (!c) return;
  try { c.setParameterValueById(id, value); } catch {}
}

function tick() {
  st.raf = requestAnimationFrame(tick);
  if (!st.ready) return;
  const now = performance.now();
  const dt = st.lastT ? Math.min(0.05, (now - st.lastT) / 1000) : 0.016;
  st.lastT = now;
  const t = now;

  // 口型平滑
  st.amp += (st.targetAmp - st.amp) * Math.min(1, dt * 20);

  // 头部：呼吸摆动 + 说话时轻微点动 + 一次性点头脉冲
  const nodAge = st.nodAt ? now - st.nodAt : 99999;
  const nodPulse = nodAge < 900 ? Math.exp(-nodAge / 220) * 6 : 0;
  const speak = st.mode === 'speaking';
  const targetZ = Math.sin(t / 3400) * 2.0 + (speak ? Math.sin(t / 210) * 3.0 * st.amp : 0) + nodPulse;
  const targetY = Math.sin(t / 1500) * 2.5 + (speak ? Math.sin(t / 130) * 2.0 * st.amp : 0) + nodPulse * 0.8;
  const targetX = Math.sin(t / 5200) * 1.5 + (speak ? Math.sin(t / 300) * 1.2 * st.amp : 0);

  st.headX += (targetX - st.headX) * Math.min(1, dt * 8);
  st.headY += (targetY - st.headY) * Math.min(1, dt * 8);
  st.headZ += (targetZ - st.headZ) * Math.min(1, dt * 8);

  // 参数真正生效要放在模型 update 之前，否则会被 motion 覆盖
  st.pending = { x: st.headX, y: st.headY, z: st.headZ, mouth: Math.min(1, st.amp * 1.35) };

  // 情绪平滑
  for (const k of ['smile', 'browY', 'browAngle', 'browForm']) {
    st.emotion[k] += (st.emotTarget[k] - st.emotion[k]) * Math.min(1, dt * 7);
  }
  // 说话时抬手比划：慢速正弦 × 音量，幅度收着，避免像抽筋
  const gestureTarget = st.mode === 'speaking' ? (Math.sin(t / 430) * 0.6 + Math.sin(t / 170) * 0.35) * Math.min(1, st.amp * 1.2) : 0;
  st.gesture += (gestureTarget - st.gesture) * Math.min(1, dt * 6);

  // 视线平滑（真正的写入在 patched update 里）
  if (st.gaze) {
    st.gaze.x += (st.gaze.tx - st.gaze.x) * Math.min(1, dt * 9);
    st.gaze.y += (st.gaze.ty - st.gaze.y) * Math.min(1, dt * 9);
  }
}

// ── 对外接口（与 avatar.js 保持一致）──
export function setAmplitude(a) { st.targetAmp = Math.max(0, Math.min(1, a)); }
const EMOTIONS = {
  neutral: { smile: 0, browY: 0, browAngle: 0, browForm: 0 },
  happy: { smile: 0.85, browY: 0.35, browAngle: 0.12, browForm: 0.1 },
  playful: { smile: 1, browY: 0.55, browAngle: 0.28, browForm: 0.2 },
  thinking: { smile: 0, browY: 0.15, browAngle: -0.1, browForm: -0.45 },
  puzzled: { smile: 0, browY: -0.15, browAngle: -0.25, browForm: -0.8 },
};
export function setEmotion(name) {
  const e = EMOTIONS[name];
  if (!e) return;
  st.emotTarget = e;
  st.emotionName = name;
  // 表情走 exp3（Expression 在 motion 之后叠加，不会被 motion 曲线盖掉）
  try {
    if (name === 'neutral') st.model?.internalModel?.motionManager?.expressionManager?.resetExpression?.();
    else st.model?.expression(name);
  } catch (err) { console.warn('[live2d] expression fail', err?.message); }
  // 眉毛仍然用参数兜底
  if (name === 'neutral') st.emotTarget = { smile: 0, browY: 0, browAngle: 0, browForm: 0 };
}
export function setMode(mode) { st.mode = mode; }
export function nod() { st.nodAt = performance.now(); }
export function blinkOnce() { /* 模型自带眨眼 */ }
export function getState() { return { ready: st.ready, amp: st.amp, mode: st.mode, headZ: st.headZ }; }
export function setTapHandler(fn) { st.tapHandler = fn; }
export function tapBody() {
  try { st.model?.motion?.('TapBody'); } catch {}
}