import { V, node, pivot, batch, clamp, mix, smooth, sin, cos, gauss, pi, tau } from './form.js';
import { headShape } from './face.js';
import { hair } from './hair.js';
import { torso, train } from './dress.js';
import { wings, tail } from './dragon.js';
import { arm, leg } from './limbs.js';
import { palette } from './shade.js';
import { bodyPose, armPose, tween, windowed } from './motion.js';

function eyeOpen(t) {
  // A brief close followed by a slightly slower recovery. Occasionally blink twice.
  const k = t % 13.56;
  return 1 - Math.max(...[2.51, 5.79, 6.11, 10.61].map((x) => gauss(k - x, k < x ? 0.054 : 0.093)));
}
function shortest(a, b) {
  return a + Math.atan2(sin(b - a), cos(b - a));
}

export function createAvatar(parent) {
  const m = palette();
  const feet = node(parent, '步伐');
  const waist = node(feet, '胯部');
  const spine = pivot(waist, '脊柱', 0, 106.23, 0);
  const neck = pivot(spine.model, '颈部', 0, 152.88, -1.18);
  const head = node(neck.model, '白璃', 0, 149, -0.69);
  const face = headShape(head, m),
    locks = hair(head, m);
  torso(spine.model, m);
  const skirt = train(waist, m);
  const fly = wings(spine.model, m),
    sweep = tail(waist, m);
  const sides = [-1, 1].map((s) => ({ s, move: arm(spine.model, waist, m, s), step: leg(waist, m, s) }));
  batch(parent);
  let last = {},
    hands = [],
    turnSpeed = 0,
    lastTime = 0,
    drift = 0;
  const dynamic = [
    'hip',
    'rise',
    'advance',
    'lean',
    'roll',
    'chestTurn',
    'headX',
    'headY',
    'headZ',
    'sway',
    'open',
    'beat',
    'walk',
    'dance',
    'wink',
    'smile',
    'blush',
    'purse',
    'close',
    'mouth',
    'lookX',
    'lookY',
  ];
  function update({
    t,
    id = '',
    u = 0,
    mode = 'idle',
    emotion = '',
    talk = 0,
    rounded = 0,
    wide = 0,
    idle = 0,
    sleep = 0,
    lookX = 0,
    lookY = 0,
    nod = 0,
    annoyed = 0,
    yawn = 0,
    snap = false,
    blink,
    next,
  }) {
    const dt = clamp(t - lastTime, 0, 0.12);
    lastTime = t;
    const alpha = (rate) => (snap || last.twist === undefined ? 1 : 1 - Math.exp(-dt * rate));
    const p = bodyPose(t, id, u, mode, sleep);
    // Occasional gaze changes and a tuck behind the ear while at rest.
    const cycle = idle % 47;
    const tuck = windowed(cycle, 11.46, 12.51, 14.09, 15.19) * (1 - sleep);
    const glance = windowed(cycle, 24.02, 25.08, 25.94, 27.21) * (1 - sleep);
    const stretch = windowed(cycle, 37.15, 38.41, 40.93, 42.4) * (1 - sleep);
    p.tuck = tuck;
    p.headZ += 0.101 * tuck - 0.09 * stretch;
    p.headY += 0.133 * tuck - 0.238 * glance;
    p.headX -= 0.079 * tuck + 0.09 * stretch;
    p.open += 0.28 * stretch;
    p.smile += 0.2 * tuck;
    p.chestTurn -= 0.088 * glance;
    const target = { ...p };
    p.mouth = clamp(Math.max(talk * 1.22, yawn * 0.78)) * (1 - 0.82 * p.purse);
    p.purse = clamp(p.purse + rounded * 0.48);
    p.smile += 0.27 * wide;
    p.lookX = clamp(lookX - 0.53 * glance + 0.16 * sin(1.21 * t) + 0.083 * sin(5.19 * t), -1, 1);
    p.lookY = clamp(lookY + 0.096 * sin(1.58 * t), -1, 1);
    p.headY += 0.144 * lookX * (1 - 0.92 * p.body) - 0.43 * annoyed;
    p.headX +=
      0.086 * lookY * (1 - 0.89 * p.body) +
      0.16 * nod +
      0.036 * (mode === 'listening') -
      0.15 * yawn +
      0.022 * talk;
    p.headZ +=
      -0.15 * annoyed + (emotion === 'puzzled' ? 0.17 : emotion === 'playful' ? -0.12 : 0) * (1 - p.body);
    p.smile = clamp(p.smile + (emotion === 'happy' ? 0.31 : 0) - 0.35 * annoyed);
    p.close = Math.max(p.close, yawn * 0.77);
    p.blush = clamp(p.blush + annoyed);
    for (const k of dynamic) {
      const speed =
        k === 'mouth' ? 41 : k === 'close' || k === 'wink' ? 32 : k === 'lookX' || k === 'lookY' ? 11 : 15;
      p[k] = mix(last[k] ?? p[k], p[k], alpha(speed));
    }
    const prev = last.twist ?? p.twist;
    const spinChange = (shortest(prev, p.twist) - prev) * alpha(18);
    p.twist = snap || last.twist === undefined ? p.twist : prev + clamp(spinChange, -dt * 4.32, dt * 4.32);
    const drive = dt > 0 && !snap ? clamp((p.twist - prev) / dt, -4, 4) : 0;
    turnSpeed = mix(turnSpeed, drive, alpha(6));
    drift = mix(drift, p.sway - 0.23 * turnSpeed, alpha(5.8));
    feet.position.z = p.advance;
    feet.rotation.y = p.twist;
    waist.position.set(p.hip, p.rise, 0);
    spine.joint.rotation.set(p.lean, p.chestTurn, p.roll, 'YXZ');
    neck.joint.rotation.set(p.headX, p.headY, p.headZ, 'YXZ');
    m.clock.value = t;
    m.stride.value.set(p.walk, drift, p.dance);
    const awake = blink ?? eyeOpen(t);
    face.blink.value = clamp(awake * (1 - p.close));
    face.wink.value = clamp(1 - p.wink);
    face.smile.value = p.smile;
    face.blush.value = p.blush;
    face.mouth.value = p.mouth;
    face.purse.value = p.purse;
    face.look.value.set(p.lookX, p.lookY);
    locks(t, turnSpeed, drift, p.lean + p.headX);
    skirt(t, drift);
    sweep(t, turnSpeed, drift);
    fly(t, p.open, p.dance, p.beat);
    for (const [i, { s, move, step }] of sides.entries()) {
      let desired = armPose(s, t, target);
      if (next && u >= p.duration - 0.99) {
        const other = armPose(s, t, bodyPose(t, next, 0.49, mode, 0));
        const hold = armPose(s, t, bodyPose(t, id, p.duration - 0.99, mode, 0));
        desired = tween(hold, other, smooth(p.duration - 0.99, p.duration - 0.54, u));
      }
      const old = hands[i],
        weight = alpha(20);
      const hand = tween(old, desired, weight);
      if (old && !snap) {
        const turn = old.rotation.angleTo(desired.rotation);
        if (turn * weight > dt * 9.32)
          hand.rotation = old.rotation.clone().rotateTowards(desired.rotation, dt * 9.32);
        const distance = old.wrist.distanceTo(desired.wrist);
        if (distance * weight > dt * 166)
          hand.wrist = old.wrist.clone().lerp(desired.wrist, (dt * 166) / distance);
      }
      hands[i] = hand;
      // Keep non-leading fingers from stretching between poses if a heart
      // gesture is interrupted halfway through the lift.
      const heart = hand.heart * smooth(12, 1, hand.wrist.distanceTo(V(s * 10.4, 130.22, 27.81)));
      move({ ...hand, heart }, t, drift);
      const stride = Math.max(0, -s * cos(p.walkPhase)) * p.walkAmt;
      const footLift = 4.23 * stride ** 2 + 1.7 * Math.max(0, s * p.sway);
      step(
        5.36 * s - p.hip + s * 2.62 * p.dance,
        7.85 - p.rise + footLift,
        (s < 0 ? 4.56 : 1.39) - s * 10.6 * p.walk + s * 3.3 * p.sway,
        stride,
      );
    }
    last = p;
    return p;
  }
  return { update, paint: m.paint, state: () => last };
}
