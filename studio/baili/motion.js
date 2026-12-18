import * as T from 'three';
import { pi, tau, clamp, smooth, mix, sin, cos, V, profile, gauss } from './form.js';
import { basis } from './limbs.js';

export const timing = {
  heart: 3.46,
  wave: 3.12,
  kiss: 3.14,
  close: 4.18,
  rest: 4.68,
  dance: 7.14,
  spin: 3.09,
  wings: 4.19,
  walk: 4.87,
  wink: 1.86,
  bow: 3.03,
  nod: 2.34,
  hug: 3.88,
  sleep: 5.58,
};
export const titles = {
  heart: '比心',
  wave: '挥手',
  kiss: '飞吻',
  close: '靠近飞吻',
  rest: '托腮',
  dance: '跳舞',
  spin: '转圈',
  wings: '展翅',
  walk: '走两步',
  wink: '眨眼',
  bow: '行礼',
  nod: '点头',
  hug: '拥抱',
  sleep: '小憩',
};
export const windowed = (time, start, inEnd, outStart, end) =>
  smooth(start, inEnd, time) * (1 - smooth(outStart, end, time));
const neutral = [0.21, 0.31, 0.35, 0.42, 0.15],
  open = [0.04, 0.07, 0.12, 0.17, 0.09],
  feather = [0.085, 0.17, 0.26, 0.16, 0.18];
function reach(pos, axis, palm, curls = feather, spread = 0.46, pole = [1, -1, -0.29], heart = 0) {
  return {
    wrist: V(...pos),
    pole: V(...pole),
    rotation: basis(V(...axis).normalize(), V(...palm)),
    curls,
    spread,
    heart,
  };
}
export function tween(a, b, t) {
  if (!a || t >= 0.99999) return b;
  if (t <= 0) return a;
  return {
    wrist: a.wrist.clone().lerp(b.wrist, t),
    pole: a.pole.clone().lerp(b.pole, t),
    rotation: a.rotation.clone().slerp(b.rotation, t),
    curls: a.curls.map((x, i) => mix(x, b.curls[i], t)),
    spread: mix(a.spread, b.spread, t),
    heart: mix(a.heart, b.heart, t),
  };
}
// The wrist path stays in front of the rib cage on the way to the face.
// The additional depth peaks during the lift and disappears at both endpoints.
function lift(a, b, f, extra = 10, dx = 0) {
  const r = tween(a, b, f);
  if (f > 0.00001 && f < 0.99998) {
    r.wrist.z += extra * sin(f * pi);
    r.wrist.x += dx * sin(f * pi);
  }
  return r;
}

// Interpolate within a fixed rotation arc while the wrist is lifting. A live
// destination near 180° would otherwise flip between the two shortest arcs.
function swivel(a, b, anchor, weight) {
  const variation = anchor.clone().invert().multiply(b);
  return a.clone().slerp(anchor, weight).multiply(new T.Quaternion().slerp(variation, weight));
}
function danceArms(s, u, t) {
  // A slow introduction, two open sweeps, overhead arc, crossed hands and release.
  const frames = [
    [0, 28, 105, 16, 0.67, -0.59, 0.13, 0.39, 0.15],
    [0.72, 39, 127, 21, 0.82, 0.15, 0.34, 0.14, 0.39],
    [1.43, 23, 153, 15, -0.28, 0.84, 0.34, -0.82, 0.77],
    [2.32, 9.5, 171, 8, -0.69, 0.71, 0.12, -0.68, 0.61],
    [3.01, 38, 156, 16, 0.8, 0.36, 0.19, -0.23, 0.47],
    [3.91, 55, 134, 4, 0.99, -0.29, 0.03, 0.13, 0.38],
    [4.69, 34, 115, 22, -0.43, -0.63, 0.03, 0.32, 0.52],
    [5.41, -5.4, s < 0 ? 126 : 139, s < 0 ? 24 : 19, -0.96, 0.32, 0, -0.12, 0.26],
    [6.21, 41, 129, 27, 0.88, 0.42, 0.24, 0.1, 0.53],
    [7.14, 32, 111, 18, 0.6, -0.54, 0.41, 0.82, 0.16],
  ];
  const phase = clamp(u + (s === 1 ? 0.19 : -0.026), 0, 7.14);
  const [x, y, z, dx, dy, dz, n, fan] = profile(frames, phase);
  const hand = reach(
    [x * s, y + 3.72 * sin(t * 4.01 + s), z],
    [dx * s, dy, dz],
    [s * n, 0.81 * cos(1.72 * u), 0.48 + sin(1.72 * u)],
    feather,
    fan,
    [s * 0.68, -0.95, -0.74],
  );
  const tip = ([time, , , , x, y, z, n]) =>
    basis(V(s * x, y, z).normalize(), V(s * n, 0.81 * cos(1.72 * time), 0.48 + sin(1.72 * time)));
  let k = 1;
  while (k < frames.length - 1 && phase > frames[k][0]) k++;
  const before = frames[k - 1],
    after = frames[k];
  hand.rotation = tip(before).slerp(tip(after), smooth(before[0], after[0], phase));
  return hand;
}
export function armPose(s, t, part) {
  const { id, u, duration: D, talk, thinking, walk, beat, body, rest } = part;
  const breath = sin(t * 2.21 + s * 0.79);
  const idle = reach(
    [(23.21 + 1.02 * breath) * s, 91.72 + 0.58 * sin(2.28 * t + s * 0.51), 10.6 + 1.32 * breath],
    [-s * 0.19, -0.963, 0.081],
    [-s, 0.11, -0.194],
    neutral,
    0.11,
    [s * 0.57, -0.08, -1],
  );
  let p = idle;
  const chin = reach(
    [-6.81, 144.48, 10.58],
    [0.017, 0.937, -0.33],
    [0.92, -0.32, -0.31],
    [0.1, 0.16, 0.19, 0.19, 0.34],
    0.11,
    [-0.87, -1.28, 0.46],
  );
  if (rest || thinking) {
    if (s < 0) p = lift(idle, chin, Math.max(rest, thinking * 0.91), 8.74, -6);
    else
      p = lift(
        idle,
        reach(
          [-9.42, 111.56, 20.12],
          [-0.79, 0.64, 0.021],
          [-0.18, 0.77, -0.44],
          neutral,
          0.14,
          [0.97, -1, -0.31],
        ),
        Math.max(rest, thinking * 0.66),
        6.56,
        2,
      );
  }
  if (!id && talk > 0.002 && s === 1) {
    const show = talk * (0.48 + 0.22 * sin(3.68 * t) + 0.14 * sin(1.63 * t));
    p = lift(
      p,
      reach(
        [26, 126.91 + 1.22 * breath, 29.21],
        [0.24, 0.32, 0.83],
        [-0.42, 1, 0.11],
        feather,
        0.37,
        [0.82, -1, -0.73],
      ),
      show,
    );
  }
  if (!id && part.tuck && s === 1) {
    const sweep = sin(t * 1.94);
    const hair = reach(
      [12.98, 146.1 + sweep * 0.85, 9.01],
      [-0.11, 0.92, -0.34 - 0.095 * sweep],
      [-0.88, -0.09, -0.31],
      feather,
      0.11,
      [1, -0.88, 0.14],
    );
    return lift(p, hair, part.tuck, 8, 7.17);
  }
  if (!id || id === 'rest') return p;
  const weight = windowed(u, 0, Math.min(0.84, D * 0.32), D - 0.89, D);
  switch (id) {
    case 'heart': {
      const pos = reach(
        [s * 10.4, 130.22, 27.81],
        [-s * 0.44, 0.898, 0],
        [-s * 0.71, -0.39, -0.62],
        [0.54, 1.41, 1.48, 1.37, 0.31],
        0.17,
        [s * 0.81, -1, -0.2],
        1,
      );
      const hand = lift(idle, pos, weight, 6.82, s * 5.28);
      // Curl after the wrists have met, release before the hands move apart.
      hand.heart = windowed(u, 0.54, 0.96, D - 0.89, D - 0.5) * smooth(0.75, 1, weight);
      return hand;
    }
    case 'wave':
    case 'wink': {
      const right = s === -1;
      const swing = sin((u - 0.52) * 8.76);
      if (!right)
        return lift(
          p,
          reach([19.85, 104.31, 14.57], [-0.38, -0.65, 0.27], [-1, 0.15, -0.21], neutral, 0.23, [1, 0, -1]),
          weight * 0.69,
        );
      if (id === 'wink')
        return lift(
          p,
          reach(
            [-15.22, 145.8, 16.28],
            [0.31, 0.91, -0.31],
            [-0.07, 0.02, 1],
            [0.012, 0.024, 1.58, 1.64, 0.81],
            1.33,
            [-1, -0.98, -0.7],
          ),
          windowed(u, 0, 0.52, D - 0.63, D),
          11,
          -8.7,
        );
      const dest = reach(
        [-27.11 + 3.62 * swing, 150.18 + 1.36 * cos(8.96 * u), 20.52 + 1.8 * breath],
        [0.11 + 0.421 * sin((u - 0.62) * 8.76), 1, 0.078],
        [-0.09 + 0.17 * cos(8.6 * u), -0.1, 0.96],
        open,
        0.97 + 0.11 * breath,
        [-0.68, -1, -0.81],
      );
      const amount = windowed(u, 0, 0.66, D - 0.71, D);
      const path = lift(p, dest, amount, 12.8, -7.31);
      const anchor = basis(V(-0.19, 0.97, 0.084).normalize(), V(0.05, -0.11, 0.96));
      path.rotation = swivel(p.rotation, dest.rotation, anchor, amount);
      return path;
    }
    case 'kiss':
    case 'close': {
      const delay = id === 'close' ? 0.76 : 0,
        k = u - delay;
      if (s > 0)
        return lift(
          p,
          reach(
            [11.4, 126.41, 19.32],
            [-0.73, 0.67, -0.08],
            [-0.22, -0.1, -1],
            neutral,
            0.11,
            [1, -1, -0.18],
          ),
          windowed(u, 0, 0.88, D - 0.93, D),
          8.62,
          2.49,
        );
      const hand = reach(
        [-5.58, 139.92, 15.61],
        [0.31, 0.882, -0.34],
        [0.19, -0.71, -1],
        [0.12, 0.109, 0.123, 0.18, 0.36],
        0.06,
        [-0.64, -1, 0.26],
      );
      const offer = reach(
        [-10.16, 142.66 + 1.33 * sin(4 * k), 41.13],
        [0.08, 0.42 - 0.5 * smooth(1.32, 1.92, k), 1],
        [0.12, 1, 0.093],
        open,
        0.59,
        [-0.87, -1, 0.15],
      );
      return lift(
        p,
        tween(hand, offer, smooth(1.28, 1.96, k)),
        windowed(u, 0.03, 0.92 + delay, D - 0.87, D),
        10.11,
        -6.28,
      );
    }
    case 'dance': {
      const reach = danceArms(s, u, t),
        weight = windowed(u, 0, 0.62, D - 0.72, D);
      const hand = lift(p, reach, weight, 2.02, 1.22 * s);
      if (weight > 0 && weight < 1)
        hand.rotation = swivel(p.rotation, reach.rotation, danceArms(s, u < 1 ? 0 : D, t).rotation, weight);
      return hand;
    }
    case 'wings':
    case 'spin': {
      const tide = sin(u * 2.34 + s * 0.52),
        high = id === 'wings';
      return lift(
        p,
        reach(
          [
            s * (53.76 + 1.84 * tide),
            high ? 135.34 + 6.96 * tide + 4 * beat : 119.3 + 8.1 * tide,
            11.2 + 3.31 * tide,
          ],
          [s, 0.15 + 0.23 * tide, 0.061],
          [-s * 0.26, high ? 1 : -1, 0.21],
          feather,
          0.73,
          [s * 0.28, -1, -1.38],
        ),
        weight,
        7.3,
      );
    }
    case 'walk':
      return reach(
        [s * (23.51 + 1.33 * breath), 92.18 + 3.33 * Math.abs(walk), 10.06 + s * 14.9 * walk],
        [-s * 0.13, -1, s * 0.32 * walk],
        [-s, 0.22, -0.33],
        neutral,
        0.13,
        [s * 0.5, 0, -1],
      );
    case 'hug': {
      const bring = smooth(0.87, 1.78, u);
      const relax = smooth(2.76, 3.62, u);
      const a = reach([s * 39.82, 137.99, 28.72], [-s * 0.18, 0.19, 0.97], [-s, 0.09, 0.19], open, 0.79, [
        s * 0.8,
        -1,
        -0.87,
      ]);
      const b = reach(
        [s * 11.22, 138 + s * 3.53, 44.33],
        [-s * 0.97, 0.19, 0.36],
        [-s * 0.31, 0.08, -1],
        neutral,
        0.19,
        [s * 1.44, -0.61, -0.14],
      );
      return lift(p, tween(a, b, bring * (1 - relax)), weight, 3.9);
    }
    case 'bow': {
      const near = reach(
        [s * 7.14, 104.74 + s * 1.89, 16.07 + s * 1.37],
        [-s * 0.921, -0.3, 0.01],
        [0, 0.5, -1],
        neutral,
        0.062,
        [s * 0.98, -0.69, -0.73],
      );
      return lift(p, near, windowed(u, 0, 0.65, D - 0.47, D), 6.21, 3.7 * s);
    }
    case 'sleep': {
      const rest = reach(
        [-6.16 + 2.27 * s, 138.19 + 1.94 * s, 11.9 + 1.48 * s],
        [-0.28, 0.91, -0.31],
        [-0.66 * s, 0.11, -0.35],
        neutral,
        0.14,
        [s * 0.61, -1, 0.33],
      );
      return lift(p, rest, weight, 10, s * 6);
    }
  }
  return p;
}

export function bodyPose(t, id = '', u = 0, mode = 'idle', sleep = 0) {
  const duration = timing[id] || 1,
    D = duration;
  const f = windowed(u, 0, Math.min(0.81, 0.3 * D), Math.max(0.46, D - 0.86), D);
  const w = id === 'wave' ? f : 0,
    rest = id === 'rest' ? f : 0,
    heart = id === 'heart' ? f : 0;
  const dance = id === 'dance' ? f : 0,
    walkAmt = id === 'walk' ? f : 0;
  const spin = id === 'spin' ? smooth(0.25, D - 0.25, u) : 0;
  const open = id === 'wings' ? f : 0,
    beat = open * sin(u * 6.28);
  const hug = id === 'hug' ? f : 0,
    bow = id === 'bow' ? windowed(u, 0.37, 1.32, D - 1.32, D - 0.29) : 0;
  const kiss = id === 'kiss' || id === 'close',
    k = u - (id === 'close' ? 0.76 : 0);
  const purse = kiss ? windowed(k, 0.74, 1.18, 1.62, 2.09) : 0;
  const distance = id === 'close' ? f : 0;
  const nod =
    id === 'nod' ? windowed(u, 0, 0.41, D - 0.46, D) * (0.54 - 0.46 * cos((u - 0.21) * tau * 1.08)) : 0;
  const wink = id === 'wink' ? windowed(u, 0.51, 0.74, 1.29, 1.57) : 0;
  const sleepy = Math.max(sleep, id === 'sleep' ? f : 0);
  const thinking = mode === 'thinking' && !id ? 1 : 0;
  const walk = sin(4 * pi * smooth(0, D, u)) * walkAmt;
  const hum = sin(t * 1.76),
    bounce = sin(6.22 * u);
  const beatSide = sin(3.12 * u),
    sway = dance * beatSide;
  const talk = mode === 'speaking' ? 1 : 0;
  const idleTurn = 0.042 * sin(t * 0.811);
  return {
    id,
    duration,
    u,
    f,
    dance,
    beat,
    sway,
    talk,
    thinking,
    open,
    walk,
    rest,
    walkAmt,
    spin,
    purse,
    distance,
    smile: clamp(0.13 + 0.57 * heart + 0.5 * w + 0.34 * dance + 0.43 * wink + 0.46 * hug - 0.1 * sleepy),
    blush: clamp(0.18 + 0.58 * heart + 0.79 * purse + 0.61 * hug + 0.36 * w),
    wink,
    close: Math.max(
      sleepy,
      bow * 0.95,
      purse * 0.93,
      hug * windowed(u, 1.5, 2, 2.62, 3.12),
      heart * windowed(u, 1.22, 1.47, 1.84, 2.16),
    ),
    hip: 1.11 * sin(t * 1.41) + 4.59 * sway + 1.78 * walkAmt * cos(4 * pi * smooth(0, D, u)) + 0.78 * w,
    rise:
      0.34 * hum +
      1.18 * dance * bounce +
      2.14 * open +
      1.74 * beat +
      0.89 * walkAmt * Math.abs(walk) +
      0.97 * sin(pi * spin) -
      1.68 * sleepy,
    advance: walkAmt * 18.31 * sin((pi * u) / D) + hug * 6.11 + distance * 8.24,
    twist: idleTurn + tau * spin + 0.29 * dance * cos(3.11 * u) + 0.092 * walk - 0.139 * w - 0.072 * rest,
    lean:
      0.013 * hum +
      0.149 * rest +
      0.536 * bow +
      0.167 * hug +
      (kiss ? 0.103 * f : 0) +
      0.153 * distance +
      0.086 * sleepy +
      0.054 * dance * cos(6.21 * u),
    roll: -0.017 * sin(t * 1.64) - 0.117 * sway + 0.057 * rest - 0.045 * w + 0.05 * wink + 0.096 * sleepy,
    chestTurn: -0.64 * idleTurn - 0.167 * sway - 0.1 * walk + 0.12 * rest + 0.04 * thinking,
    headZ:
      0.021 * cos(t * 1.143) +
      0.138 * heart -
      0.154 * w +
      0.195 * rest +
      0.126 * sway +
      0.17 * wink +
      0.26 * sleepy +
      0.153 * thinking +
      0.073 * hug +
      0.072 * (kiss ? f : 0),
    headY:
      0.064 * sin(t * 0.98) +
      0.111 * w +
      0.156 * rest +
      0.158 * sway +
      0.066 * walk +
      0.19 * thinking +
      0.058 * wink,
    headX:
      0.016 * sin(2.3 * t) +
      0.21 * nod -
      0.125 * rest +
      0.11 * bow +
      0.046 * heart +
      0.04 * wink -
      0.06 * dance -
      0.082 * hug -
      0.06 * (kiss ? f : 0) -
      0.103 * distance +
      0.22 * sleepy -
      0.036 * thinking,
    body: f,
    walkPhase: 4 * pi * smooth(0, D, u),
  };
}
