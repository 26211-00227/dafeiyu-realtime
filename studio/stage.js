import { storage } from '../web/assets/storage.js';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import { createAvatar } from './baili/avatar.js';
import { timing, titles, windowed } from './baili/motion.js';
import { setDetail, V, node, clamp, gauss, mix, pi, sin, cos } from './baili/form.js';

const $ = (id) => document.getElementById(id);
const clock = () => performance.now() * 0.001;

export function init(host, tap) {
  const settings = $('renderMode');
  const choice = storage.getItem('baili.render') || 'auto';
  if (['auto', 'quality', 'fluid'].includes(choice)) settings.value = choice;
  settings.onchange = () => {
    storage.setItem('baili.render', settings.value);
    settings.nextElementSibling.hidden = false;
  };
  settings.nextElementSibling.onclick = () => location.reload();
  // Only consult the graphics driver to select a mesh budget. No fingerprint
  // or driver name is persisted or sent anywhere.
  const canvas = document.createElement('canvas');
  let software = false;
  if (choice === 'auto') {
    const probe = document.createElement('canvas').getContext('webgl2');
    const debug = probe?.getExtension('WEBGL_debug_renderer_info');
    software =
      debug &&
      /swiftshader|llvmpipe|software rasterizer/i.test(probe.getParameter(debug.UNMASKED_RENDERER_WEBGL));
    probe?.getExtension('WEBGL_lose_context')?.loseContext();
  }
  const small = matchMedia('(max-width:640px)').matches;
  const light = choice === 'fluid' || (choice === 'auto' && (software || small));
  setDetail(light);
  const renderer = new T.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: !light || (small && !software && choice !== 'fluid'),
    powerPreference: 'high-performance',
  });
  host.append(canvas);
  canvas.style.touchAction = 'none';
  canvas.tabIndex = 0;
  canvas.setAttribute('aria-label', '白璃的三维形象，左右拖动旋转，滚轮缩放，双击回正');
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(21, 1, 1, 2000);
  const orbit = node(scene, '视角'),
    original = node(orbit, '白璃');
  const key = new T.DirectionalLight(0xfff5eb, 1.2),
    rim = new T.DirectionalLight(0xfeecfe, 1.6);
  key.position.set(4, 6, 5);
  rim.position.set(-3, 3, -4);
  scene.add(new T.HemisphereLight(0xfffaff, 0xfff4ec, 2.36), key, rim);
  const girl = createAvatar(original);
  const shadow = new T.Mesh(
    new T.PlaneGeometry(134, 19),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader:
        'varying vec2 st;void main(){st=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader:
        'varying vec2 st;void main(){float r=length((st-.5)*2.);gl_FragColor=vec4(.106,.057,.25,.46*pow(1.-smoothstep(.0,.95,r),1.86));}',
    }),
  );
  shadow.position.set(0, 1.89, -4);
  scene.add(shadow);
  let width = 0,
    height = 0;
  function resize() {
    width = host.clientWidth;
    height = host.clientHeight;
    if (!width || !height) return;
    renderer.setPixelRatio(
      Math.min(devicePixelRatio || 1, 2, Math.sqrt((light ? 345000 : 2060000) / (width * height))),
    );
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(host);
  resize();

  let view = 'half',
    zoom = 1,
    yaw = 0,
    pitch = 0,
    pan = 0,
    orbiting = false,
    framing,
    drag,
    vrm,
    whale,
    whaleBones = {},
    avatarKind = storage.getItem('baili.avatar') || 'whale';
  let gaze = 0,
    focus = 0,
    mode = 'idle',
    emotion = '',
    amp = 0,
    rounded = 0,
    wide = 0,
    nodAt = -10,
    press = -10,
    pulse = -10,
    annoyed = -10,
    lastActivity = clock();
  let queue = [],
    action = '',
    startTime = 0,
    since = 0,
    autoFrame = true;
  function updateActive() {
    lastActivity = clock();
  }
  for (const event of ['pointerdown', 'keydown']) window.addEventListener(event, updateActive);
  function currentGesture(id) {
    action = id || '';
    $('actionState').textContent = titles[action] || '';
    host.dataset.action = action;
    window.dispatchEvent(new CustomEvent('gesture', { detail: action }));
  }
  function perform(actions) {
    if (vrm && actions.length) $('builtin').click();
    queue = actions.filter((id) => Object.hasOwn(timing, id));
    startTime = clock();
    since = 0;
    autoFrame = true;
    updateActive();
    currentGesture(queue.shift());
  }
  function turn(active) {
    orbiting = active;
    $('turn').setAttribute('aria-pressed', active);
    $('turn').textContent = active ? '暂停旋转' : '环绕';
  }
  function frameView(v, manual = true) {
    if (manual) autoFrame = false;
    view = v;
    zoom = 1;
    pan = 0;
    for (const id of ['half', 'full', 'portrait']) $(id).setAttribute('aria-pressed', view === id);
    try {
      storage.setItem('baili.web.frame', v);
    } catch {}
  }
  function reset() {
    turn(false);
    yaw = 0;
    pitch = 0;
    pan = 0;
    zoom = 1;
    orbit.rotation.y = Math.atan2(sin(orbit.rotation.y), cos(orbit.rotation.y));
  }
  $('turn').onclick = () => turn(!orbiting);
  $('reset').onclick = reset;
  for (const key of ['half', 'full', 'portrait']) $(key).onclick = () => frameView(key);
  try {
    const v = storage.getItem('baili.web.frame');
    if (['half', 'full', 'portrait'].includes(v)) view = v;
  } catch {}
  frameView(view, false);
  canvas.ondblclick = reset;
  function zoomBy(ratio) {
    autoFrame = false;
    zoom = clamp(zoom * ratio, 0.72, 2.48);
    pan = clamp(pan, -52, 52);
  }
  canvas.onwheel = (e) => {
    e.preventDefault();
    zoomBy(Math.exp(-0.0012 * e.deltaY * (e.deltaMode ? 14 : 1)));
  };
  const points = new Map();
  function separation() {
    const [a, b] = [...points.values()];
    return Math.max(3, Math.hypot(a[0] - b[0], a[1] - b[1]));
  }
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId);
    points.set(e.pointerId, [e.clientX, e.clientY]);
    turn(false);
    drag = { x: e.clientX, y: e.clientY, yaw, pitch, pan, moved: false };
    if (points.size >= 2) drag.pinch = separation();
  };
  canvas.onpointermove = (e) => {
    if (points.has(e.pointerId) && drag) {
      points.set(e.pointerId, [e.clientX, e.clientY]);
      if (points.size >= 2) {
        const dist = separation();
        zoomBy(dist / drag.pinch);
        drag.pinch = dist;
        drag.moved = true;
        return;
      }
      const dx = e.clientX - drag.x,
        dy = e.clientY - drag.y;
      if (Math.hypot(dx, dy) > 4) drag.moved = true;
      yaw = drag.yaw + (dx / Math.min(width, 900)) * pi * 1.76;
      if (e.shiftKey || zoom > 1.23) pan = clamp(drag.pan + (dy * 155) / height / zoom, -100, 72);
      else pitch = clamp(drag.pitch + (dy / height) * 1.17, -0.55, 0.59);
    } else {
      gaze = clamp((2 * e.offsetX) / width - 1, -1, 1);
      focus = clamp((2 * e.offsetY) / height - 0.76, -1, 1);
    }
  };
  canvas.onpointerleave = () => {
    gaze = 0;
    focus = 0;
  };
  function release(e) {
    const wasTap = points.size === 1 && drag && !drag.moved;
    points.delete(e.pointerId);
    if (points.size) {
      const [x, y] = [...points.values()][0];
      drag = { x, y, yaw, pitch, pan, moved: true };
    } else drag = null;
    if (wasTap && e.type === 'pointerup' && Math.abs(e.offsetX / width - 0.5) < 0.37) {
      const now = clock();
      if (now - press < 0.82) annoyed = now;
      else tap('白璃');
      press = now;
    }
  }
  canvas.onpointercancel = canvas.onpointerup = release;
  canvas.onkeydown = (e) => {
    const delta = { ArrowLeft: -0.28, ArrowRight: 0.28 }[e.key];
    if (delta) {
      e.preventDefault();
      turn(false);
      yaw += delta;
    }
    if (['+', '=', '-'].includes(e.key)) {
      e.preventDefault();
      zoomBy(e.key === '-' ? 0.88 : 1.13);
    }
    if (e.key === 'Home') reset();
  };
  function refresh() {
    document.body.dataset.scene = $('place').value;
    girl.paint($('palette').value, $('finish').value);
    const flat = $('finish').value === 'flat';
    key.intensity = flat ? 0.47 : 1.02;
    rim.intensity = flat ? 0.5 : 1.52;
  }
  for (const id of ['place', 'palette', 'finish']) $(id).addEventListener('change', refresh);
  refresh();
  function syncAvatarUi() {
    const sw = $('switchAvatar');
    const usingWhale = !vrm && avatarKind === 'whale' && !!whale;
    original.visible = !vrm && !usingWhale;
    if (whale) whale.visible = usingWhale;
    $('palette').disabled = $('finish').disabled = !!vrm || usingWhale;
    if (sw) {
      sw.textContent = usingWhale ? '切原版白璃' : '切鲸鱼娘';
      sw.hidden = !!vrm;
    }
    if (!vrm) {
      $('modelNote').textContent = usingWhale ? '蓝发鲸鱼娘 · 3D' : '白龙 · 全身 3D';
    }
  }
  async function loadWhale() {
    if (whale) {
      syncAvatarUi();
      return;
    }
    const url = './assets/whale_maid_rigged.glb';
    try {
      const loader = new GLTFLoader();
      const gltf = await loader.loadAsync(url);
      const root = gltf.scene;
      const bounds = new T.Box3().setFromObject(root);
      const scale = 176 / (bounds.max.y - bounds.min.y);
      root.scale.setScalar(scale);
      root.position.y = -bounds.min.y * scale;
      root.traverse((obj) => {
        if (obj.isMesh && obj.material) {
          obj.material.roughness = 0.82;
          obj.material.metalness = 0.0;
          obj.material.needsUpdate = true;
        }
        if (obj.isBone && obj.name) whaleBones[obj.name] = obj;
      });
      whale = root;
      orbit.add(whale);
      syncAvatarUi();
    } catch (err) {
      console.warn('Whale maid model unavailable, falling back to Baili:', err);
      avatarKind = 'baili';
      syncAvatarUi();
    }
  }
  if ($('switchAvatar')) {
    $('switchAvatar').onclick = async () => {
      avatarKind = avatarKind === 'whale' ? 'baili' : 'whale';
      try {
        storage.setItem('baili.avatar', avatarKind);
      } catch {}
      if (avatarKind === 'whale' && !whale) {
        $('modelNote').textContent = '载入鲸鱼娘…';
        await loadWhale();
      } else {
        syncAvatarUi();
      }
    };
  }
  if (avatarKind === 'whale') loadWhale();
  else syncAvatarUi();
  function use(next) {
    if (vrm) {
      vrm.scene.removeFromParent();
      VRMUtils.deepDispose(vrm.scene);
    }
    vrm = next;
    if (next) orbit.add(next.scene);
    $('builtin').hidden = !next;
    syncAvatarUi();
    perform([]);
    reset();
    frameView(next ? 'full' : 'half');
  }
  $('builtin').onclick = () => {
    use(null);
  };
  $('vrm').onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    e.target.disabled = true;
    try {
      $('modelNote').textContent = '载入中…';
      if (file.size > 80 * 1024 * 1024) throw Error('文件超过 80 MB');
      const manager = new T.LoadingManager();
      manager.setURLModifier((url) => {
        if (!/^(blob:|data:)/i.test(url)) throw Error('只支持内嵌贴图');
        return url;
      });
      const loader = new GLTFLoader(manager).register((p) => new VRMLoaderPlugin(p));
      const model = (await loader.parseAsync(await file.arrayBuffer(), '')).userData.vrm;
      if (!model) throw Error('请选择有效的 VRM 人物');
      VRMUtils.rotateVRM0(model);
      const bounds = new T.Box3().setFromObject(model.scene);
      const scale = 176 / (bounds.max.y - bounds.min.y);
      if (!Number.isFinite(scale) || scale <= 0) throw Error('模型尺寸异常');
      model.scene.scale.setScalar(scale);
      model.scene.position.y = -bounds.min.y * scale;
      use(model);
      $('modelNote').textContent = file.name + ' · 本次使用';
    } catch (err) {
      $('modelNote').textContent = '导入失败 · ' + err.message;
    } finally {
      e.target.disabled = false;
      e.target.value = '';
    }
  };

  // Move the camera independently of the skeleton. Every view, including a
  // close-up or a full turn, uses the same geometry and animation clock.
  function compose(t, dt, pose) {
    const immersive = document.body.classList.contains('immersive');
    const narrow = width < 570;
    let full = view === 'full' ? 1 : 0,
      close = view === 'portrait' ? 1 : 0;
    if (action && autoFrame) {
      if (['wings', 'spin', 'walk', 'dance', 'bow'].includes(action)) {
        full = 1;
        close = 0;
      } else if (view !== 'full') close = action === 'close' ? 0.88 : 0;
    }
    document.body.classList.toggle('wide', !!full);
    const framed = full ? 'full' : close ? 'portrait' : 'half';
    if ($(framed).getAttribute('aria-pressed') !== 'true') {
      for (const id of ['full', 'half', 'portrait']) $(id).setAttribute('aria-pressed', id === framed);
    }
    const fullHeight = Math.max(immersive ? 200 : 214, (action === 'wings' ? 177 : 144) / camera.aspect);
    const camHeight = full
      ? fullHeight
      : close
        ? mix(105, 54, close)
        : Math.max(106, (action === 'wave' || action === 'wink' ? 94 : 78) / camera.aspect);
    const h = clamp(camHeight / zoom, 31, 326);
    let y = full ? 89 - (immersive ? 0 : 6.5) : close ? mix(136, 158, close) : 134;
    if (narrow && !immersive && full) y -= 4;
    if (narrow && immersive && !full && !close) y -= Math.min(17, Math.max(0, (h - 115) * 0.36));
    if (view !== 'full' && action === 'close' && autoFrame) y += pose.distance * 2;
    y += Math.max(0, camHeight - h) * 0.34;
    y = clamp(y + pan, 4, 167.6);
    if (!framing) framing = { h, y, pitch };
    const k = 1 - Math.exp(-dt * 6.33);
    framing.h = mix(framing.h, h, k);
    framing.y = mix(framing.y, y, k);
    framing.pitch = mix(framing.pitch, pitch, k);
    if (orbiting) yaw += dt * 0.505;
    const delta = yaw - orbit.rotation.y;
    orbit.rotation.y += delta * (1 - Math.exp(-dt * 18));
    const distance = (framing.h * 0.5) / Math.tan((camera.fov * pi) / 360),
      a = framing.pitch;
    camera.position.set(0, framing.y + sin(a) * distance, cos(a) * distance);
    camera.lookAt(0, framing.y, 0);
    shadow.visible = full && pitch > -0.085;
    shadow.position.z = (pose.advance || 0) - 4;
  }
  let last = clock(),
    pose = {};
  renderer.setAnimationLoop((ms) => {
    const t = ms * 0.001,
      dt = clamp(t - last, 0, 0.12);
    if (software && mode === 'thinking' && !action && !drag && t - last < 0.26) return;
    if (ms !== undefined && t - last < 0.013) return;
    last = t;
    const idle = mode === 'idle' && !action ? Math.max(t - lastActivity, 0) : 0;
    const yawn = idle > 116 && idle < 120 ? sin(((idle - 116) * pi) / 4) : 0;
    const talk = Math.max(amp, t < pulse ? 0.84 : 0);
    since = action ? Math.max(0, t - startTime) : 0;
    while (action && since >= timing[action] - (queue.length ? 0.54 : 0)) {
      startTime += timing[action] - (queue.length ? 1.03 : 0);
      currentGesture(queue.shift());
      since = action ? t - startTime : 0;
    }
    if (vrm) {
      const bone = (name) => vrm.humanoid.getNormalizedBoneNode(name)?.rotation;
      bone('head')?.set(focus * 0.13, gaze * 0.19, 0.047 * sin(t));
      bone('leftUpperArm')?.set(0, 0, -1.24);
      bone('rightUpperArm')?.set(0, 0, 1.24);
      for (const [k, v] of Object.entries({
        blink: gauss((t % 4.4) - 3.5, 0.09),
        aa: talk,
        happy: emotion === 'happy' ? 0.55 : 0,
      }))
        vrm.expressionManager?.setValue(k, v);
      vrm.update(dt);
    } else if (whale && whale.visible) {
      const nodAmt = t > nodAt && t - nodAt < 0.58 ? sin(((t - nodAt) * pi) / 0.58) : 0;
      const actP = action && timing[action] ? clamp(since / timing[action], 0, 1) : 0;
      const actEnv = action ? sin(actP * pi) : 0;
      const breath = sin(t * 1.9);
      const talkBounce = talk * sin(t * 11.5);
      const happyBoost = emotion === 'happy' || ['dance', 'wave', 'heart', 'kiss'].includes(action) ? 1.8 : 1.0;

      // Reset root transform and apply gentle motion / gestures
      let rootYaw = 0,
        rootAdvance = 0,
        rootBob = breath * 0.65;
      if (action === 'spin') rootYaw = actP * pi * 2;
      else if (action === 'dance') {
        rootYaw = sin(t * 4.2) * 0.22 * actEnv;
        rootBob += Math.abs(sin(t * 6.5)) * 2.2 * actEnv;
      } else if (action === 'walk') {
        rootAdvance = sin(actP * pi) * 14;
        rootBob += Math.abs(sin(t * 7.0)) * 1.6 * actEnv;
      } else if (action === 'close' || action === 'hug' || action === 'kiss') {
        rootAdvance = actEnv * 16;
      }
      whale.rotation.y = rootYaw;
      whale.position.z = rootAdvance;
      whale.position.y = rootBob;

      const { Hips, Spine, Chest, Neck, Head, Tail } = whaleBones;
      const bowAmt = action === 'bow' ? actEnv * 0.34 : 0;
      const cuteTilt =
        ['cheek', 'heart', 'wave', 'wink', 'kiss'].includes(action) ? actEnv * 0.14 : 0;
      if (Hips) {
        Hips.rotation.set(bowAmt * 0.35, sin(t * 0.7) * 0.03, action === 'dance' ? sin(t * 4.2) * 0.08 * actEnv : 0);
      }
      if (Spine) {
        Spine.rotation.set(bowAmt * 0.45 + breath * 0.015, 0, cuteTilt * 0.25);
      }
      if (Chest) {
        Chest.rotation.set(
          bowAmt * 0.35 + breath * 0.02 + talk * 0.03,
          gaze * 0.05,
          sin(t * 1.1) * 0.018 + cuteTilt * 0.3,
        );
      }
      if (Neck) {
        Neck.rotation.set(focus * 0.06 + nodAmt * 0.12 + talkBounce * 0.025, gaze * 0.09, cuteTilt * 0.35);
      }
      if (Head) {
        const actionNod = action === 'nod' ? sin(actP * pi * 2) * 0.22 : 0;
        Head.rotation.set(
          focus * 0.14 + nodAmt * 0.22 + actionNod + talkBounce * 0.05,
          gaze * 0.22 + (action === 'wave' ? sin(t * 6) * 0.08 * actEnv : 0),
          sin(t * 1.3) * 0.035 + cuteTilt * 0.55,
        );
      }
      if (Tail) {
        const tailFreq = 2.4 * happyBoost + talk * 2.5;
        const tailAmp = 0.14 * happyBoost + talk * 0.08;
        Tail.rotation.set(sin(t * tailFreq * 0.7) * 0.06, sin(t * tailFreq) * tailAmp, cos(t * tailFreq) * tailAmp * 0.45);
      }
      pose = { advance: rootAdvance, distance: actEnv, close: 0, smile: 0, mouth: talk, twist: gaze };
    } else {
      pose = girl.update({
        t,
        id: action,
        u: since,
        mode,
        emotion,
        talk,
        rounded,
        wide,
        idle,
        lookX: gaze,
        lookY: focus,
        sleep: idle > 123 ? 1 : 0,
        yawn,
        next: queue[0],
        nod: t > nodAt && t - nodAt < 0.58 ? sin(((t - nodAt) * pi) / 0.58) : 0,
        annoyed: windowed(t - annoyed, 0, 0.21, 1.08, 1.67),
      });
    }
    compose(t, dt, pose);
    renderer.render(scene, camera);
  });
  return {
    perform,
    setAmplitude: (a) => {
      amp = clamp(a);
      rounded = 0;
      wide = 0;
    },
    setArticulation: (a, r, w) => {
      amp = clamp(a);
      rounded = clamp(r);
      wide = clamp(w);
    },
    setMode: (m) => {
      mode = m;
      updateActive();
    },
    setEmotion: (e) => {
      emotion = e;
    },
    pulseMouth: (s, d = 120) => (pulse = clock() + d * 0.001),
    nod: () => (nodAt = clock()),
    getState: () => ({
      mode,
      amp,
      rounded,
      wide,
      emotion,
      pose: action || 'idle',
      elapsed: since,
      view,
      yaw: orbit.rotation.y,
      zoom,
      queued: queue.slice(),
      quality: light ? 'fluid' : 'quality',
      triangles: renderer.info.render.triangles,
      height: framing?.h,
      blink: pose.close,
      smile: pose.smile,
      mouth: pose.mouth,
      turn: pose.twist,
    }),
  };
}
