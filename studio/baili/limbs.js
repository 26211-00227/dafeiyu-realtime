import * as T from 'three';
import {
  economical,
  V,
  pi,
  tau,
  sin,
  cos,
  node,
  rigid,
  strand,
  clamp,
  mix,
  smooth,
  oval,
  grid,
  loft,
  surface,
  cord,
  jewel,
} from './form.js';
import { knot, blossom } from './jewels.js';

const down = V(0, -1, 0),
  up = V(0, 1, 0);
export function basis(y, front) {
  const x = V().crossVectors(y, front).normalize();
  if (x.lengthSq() < 0.01) x.crossVectors(y, Math.abs(y.y) > 0.94 ? V(0, 0, 1) : up).normalize();
  return new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(x, y, V().crossVectors(x, y)));
}
// Two-bone inverse kinematics. The pole chooses on which side of the body the
// elbow or knee bends. Reach is limited to the anatomical bone lengths.
export function hinge(origin, goal, pole, a, b) {
  const direction = goal.clone().sub(origin);
  const d = clamp(direction.length(), Math.abs(a - b) + 0.02, a + b - 0.015);
  direction.normalize();
  const line = pole.clone().addScaledVector(direction, -pole.dot(direction));
  if (line.lengthSq() < 0.00001) line.crossVectors(direction, V(1, 0, 0));
  const along = (a * a + d * d - b * b) / (2 * d),
    perp = Math.sqrt(Math.max(0, a * a - along * along));
  return [
    origin.clone().addScaledVector(direction, along).addScaledVector(line.normalize(), perp),
    origin.clone().addScaledVector(direction, d),
  ];
}

function ring(parent, mat, y, x, z, r = 0.11) {
  const pts = Array.from({ length: 26 }, (_, i) => [x * cos((i * pi) / 13), y, z * sin((i * pi) / 13)]);
  cord(parent, mat, pts, r, 32, 5, true);
}
function towards(joint, p, q, front) {
  joint.position.copy(p);
  const axis = p.clone().sub(q).normalize();
  joint.quaternion.copy(front ? basis(axis, front) : new T.Quaternion().setFromUnitVectors(up, axis));
}

export function leg(parent, m, s) {
  const thigh = node(parent, '大腿'),
    calf = node(parent, '膝盖'),
    foot = node(parent, '足踝');
  // One continuous leg surface. Only the narrow band around the knee blends
  // the thigh and shin transforms. Both feet have independent floor targets.
  const leg = loft(
    parent,
    m.skin,
    [
      [-81, 2.7, 3.0, 0.32],
      [-77.3, 2.55, 2.95, 0.16],
      [-73.5, 2.34, 2.72, 0.05],
      [-64.26, 3.25, 3.83, -0.3],
      [-54.26, 4.38, 4.9, -0.53],
      [-48.2, 4.12, 4.36, -0.52],
      [-43.3, 3.79, 4.04, 0.025],
      [-40.3, 3.95, 4.09, 0.16],
      [-37, 4.14, 4.26, 0.12],
      [-30, 4.88, 5.19, 0],
      [-23, 5.96, 6.62, 0],
      [-12, 7.15, 7.74, 0],
      [-3, 7.42, 8.48, 0],
      [0, 7.12, 7.6, 0],
    ],
    24,
    46,
    (a, y) => [0, 0, 0.29 * Math.exp(-((y + 40.26) ** 2) / 7) * Math.max(0, cos(a)) ** 2],
  );
  leg.userData.dynamic = true;
  leg.frustumCulled = false;
  const { position: pos, normal: norm } = leg.geometry.attributes;
  const rest = pos.clone(),
    normal = norm.clone(),
    p = V(),
    q = V();
  const skin = () => {
    for (let i = 0; i < pos.count; i++) {
      const y = rest.getY(i),
        w = 1 - smooth(-44.14, -36.5, y);
      p.fromBufferAttribute(rest, i).applyQuaternion(thigh.quaternion).add(thigh.position);
      q.fromBufferAttribute(rest, i);
      q.y += 40.26;
      q.applyQuaternion(calf.quaternion).add(calf.position);
      p.lerp(q, w);
      pos.setXYZ(i, p.x, p.y, p.z);
      p.fromBufferAttribute(normal, i).applyQuaternion(thigh.quaternion);
      q.fromBufferAttribute(normal, i).applyQuaternion(calf.quaternion);
      p.lerp(q, w).normalize();
      norm.setXYZ(i, p.x, p.y, p.z);
    }
    pos.needsUpdate = norm.needsUpdate = true;
  };
  for (let i = 0; i < 2; i++) ring(calf, i === 0 ? m.edge : m.pearl, -33 - 0.61 * i, 2.62, 2.98, 0.13);
  blossom(calf, m, [0, -33.52, 2.91], 1.34);
  // Shoes with a raised back, a tapered toe box and ankle charms.
  loft(
    foot,
    m.skin,
    [
      [-6.96, 0.29, 0.97, 8.1],
      [-5.69, 3.79, 8.49, 6.23],
      [-4.24, 3.76, 8.46, 5.31],
      [-2.89, 3.41, 5.84, 2.26],
      [0.43, 2.92, 3.46, 0.21],
      [3.4, 2.65, 2.81, 0.18],
    ],
    28,
    19,
  );
  const shoe = [
    [0, -4.18, -3.7],
    [0, -4.72, 1.49],
    [0, -5.12, 8.81],
    [0, -5.11, 13.98],
    [0, -5.7, 17.18],
  ];
  const w = (v) => 0.04 + 3.41 * sin(pi * v) ** 0.42 + 1.13 * sin(pi * v);
  strand(foot, m.white, shoe, w, 0.61, { segments: 28, sides: 18, mod: (u, v) => 1 - 0.07 * cos(8 * u) });
  strand(
    foot,
    m.deep,
    shoe.map(([x, y, z]) => [x, -7.31, z]),
    (v) => w(v) * 0.98,
    0.096,
    { segments: 26, sides: 12 },
  );
  for (let j = 0; j < 2; j++) {
    ring(foot, j ? m.old : m.pearl, -0.74 - j * 0.57, 3.18, 3.51, 0.16);
    cord(
      foot,
      m.edge,
      [
        [-3.1, -0.78, 1],
        [-1.2, -2.19, 5.4],
        [1.98, -2.37, 6],
        [3.66, -4.8, 7.62],
      ].map(([x, y, z]) => [j ? x : -x, y, z]),
      0.16,
      14,
      5,
    );
  }
  const k = knot(foot, m, [0, -2.56, 12.08], 2.26);
  k.rotation.x = -1.09;
  const origin = V(s * 7.78, 88.85, -0.4);
  return (x, y, z, angle) => {
    const [knee, end] = hinge(origin, V(x, y, z), V(0.108 * s, 0, 1), 40.26, 41);
    towards(thigh, origin, knee);
    towards(calf, knee, end, V(0, 0, 1));
    foot.position.copy(end);
    foot.rotation.set(0.187 * angle, 0.13 * s, 0);
    skin();
    if (s > 0) m.knee.value.copy(knee);
  };
}

function upperSleeve(arm, m, s) {
  loft(
    arm,
    m.skin,
    [
      [-28.12, 0.2, 0.2],
      [-27, 2.58, 2.81],
      [-24.1, 3.27, 3.48],
      [-14.1, 4.04, 4.44],
      [-7.23, 4.34, 4.75],
      [-2.16, 4.61, 5.12],
      [0.28, 4.57, 4.8],
      [2.27, 3.55, 3.92],
      [3.41, 1.74, 1.84],
      [3.71, 0.32, 0.39],
    ],
    24,
    27,
  );
  // Layered bell sleeves edged with silver, open at the shoulders.
  loft(
    arm,
    m.fabric,
    [
      [-24.05, 6.89, 7.13],
      [-22.11, 6.31, 6.6],
      [-18.68, 5.11, 5.76],
      [-13.16, 4.77, 5.21],
      [-10.98, 4.5, 4.97],
      [-9.46, 4.42, 4.91],
    ],
    34,
    18,
    (a, y, v) => {
      const pleat = (1 - v) ** 1.4;
      const fold = 0.61 * pleat * sin(9 * a + y * 0.28);
      return [fold * sin(a), pleat * (2.1 * sin(a * s) + sin(a * 4 + 0.9)), fold * cos(a)];
    },
  );
  loft(
    arm,
    m.lav,
    [
      [-12.23, 4.69, 5.22],
      [-9.24, 4.66, 5.13],
    ],
    28,
    4,
  );
  for (let i = 0; i < 2; i++) ring(arm, m.edge, -9.41 - 2.7 * i, 4.69, 5.21, 0.156);
  const k = blossom(arm, m, [3.54 * s, -10.8, 3.67], 1.54);
  k.rotation.y = s * 0.68;
  for (const l of [0, 1]) {
    surface(
      arm,
      l ? m.silver : m.lav,
      grid(
        48,
        12,
        (u, v) => {
          const a = u * tau,
            lo = 1 - v;
          const r = 4.72 + lo * (2.09 + 1.33 * sin(a * 6 + l * 1.7 + lo * 1.63));
          return [
            sin(a) * r,
            -12.21 - l * 4.8 - lo * (8.76 + 2.34 * sin(4 * a) + 1.7 * cos(a)),
            cos(a) * (r + 0.57),
          ];
        },
        false,
        true,
      ),
    );
  }
}

function lowerSleeve(arm, m, s) {
  loft(
    arm,
    m.skin,
    [
      [-25.1, 1.83, 1.58],
      [-21.67, 2.17, 1.91],
      [-17.68, 2.37, 2.52],
      [-10.08, 3.35, 3.56],
      [-6.39, 3.6, 3.64],
      [-1.23, 3.08, 3.22],
      [1.42, 2.7, 2.68],
      [3.17, 0.11, 0.11],
    ],
    22,
    22,
  );
  for (let j = 0; j < 3; j++) ring(arm, j === 1 ? m.edge : m.pearl, -20.98 - j * 0.64, 2.47, 2.34, 0.15);
  const k = blossom(arm, m, [1.02 * s, -21.59, 2.09], 0.93);
  k.rotation.y = 0.43 * s;
  ring(arm, m.edge, -15.63, 2.86, 2.96, 0.125);
  for (let j = 0; j < 2; j++) {
    const pts = Array.from({ length: 10 }, (_, i) => {
      const t = i / 9,
        a = t * 2.63 + j * 1.12,
        r = 2.46 + t * 0.42;
      return [r * sin(a), -21.71 + t * 6.1, r * cos(a)];
    });
    cord(arm, m.old, pts, 0.095, 19, 5);
  }
}

function veil(parent, m, s) {
  const g = node(parent, '袖摆');
  for (let j = 0; j < 2; j++) {
    function sample(u, v) {
      const w = 1 - v,
        fold = u * 5.23 - v * 11.41 + j;
      const r = 3.28 + w * (5.73 + 1.66 * sin(v * 11.1) + 1.61 * sin(fold));
      const a = (u - 0.35) * 3.2 + j * 0.31;
      return [
        s * (r * sin(a) + 3.86 * w + 1.63 * sin(fold) * w),
        -(1 - v) * (39 + 7.78 * cos(5.53 * u + 1.2) + j * 11) + 1.84 * cos(a),
        -r * cos(a) - 2.1 * v - w * (4.27 + 3.86 * sin(fold) + 4.12 * j),
      ];
    }
    surface(g, j ? m.shade : m.satin, grid(15, 28, sample));
    surface(
      g,
      j ? m.satin : m.shade,
      grid(15, 2, (u, v) => {
        const p = sample(u, 0.048 * v);
        return [p[0] * 1.024, p[1], p[2] * 1.023, u, v * 0.048];
      }),
    );
  }
  return g;
}

// Palm-local +Y points to the knuckles, +Z is the palm normal. Fingertips
// are independently articulated, with a smooth, tapered skin over bends.
const fingers = [
  // position at palm, phalange lengths, radius, neutral fan angle
  [2.46, 8.44, 3.35, 2.22, 1.83, 0.874, 0.121],
  [0.88, 8.96, 3.76, 2.45, 2.0, 0.898, 0.026],
  [-0.83, 8.67, 3.38, 2.26, 1.79, 0.842, -0.081],
  [-2.44, 8.04, 2.62, 1.72, 1.53, 0.716, -0.205],
  [2.42, 2.94, 2.93, 2.45, 2, 1.066, 0.66],
];
function finger(parent, m, idx, s) {
  const [x, y, l1, l2, l3, r, fan] = fingers[idx],
    thumb = idx === 4;
  const sides = economical ? 6 : 9,
    N = economical ? 10 : 14;
  const g = grid(sides, N, (u, v) => [r * cos(u * tau), v * 7, -r * sin(u * tau)], false, true, true);
  const mesh = surface(parent, m.skin, g);
  mesh.userData.dynamic = true;
  mesh.frustumCulled = false;
  const nail = oval(parent, m.rose, [0, 0, 0], [r * 0.57, l3 * 0.36, 0.111], [0, 0, 0], 10);
  nail.userData.dynamic = true;
  const radial = V(),
    center = V(),
    axis = V(),
    normal = V(),
    tip = V(),
    p0 = V(),
    p1 = V(),
    p2 = V(),
    p3 = V(),
    a = V(),
    b = V(),
    c = V();
  const pos = g.attributes.position,
    normals = g.attributes.normal;
  const points = [p0, p1, p2, p3];
  const curve = new T.CatmullRomCurve3(points, false, 'catmullrom', 0.46);
  const turn = new T.Quaternion(),
    xAxis = V(1, 0, 0),
    thumbAxis = V(1, 0.51 * s, 0);
  const uPos = new Float32Array(sides + 1),
    vPos = new Float32Array(sides + 1);
  for (let k = 0; k <= sides; k++) {
    uPos[k] = cos((k * tau) / sides);
    vPos[k] = -sin((k * tau) / sides);
  }
  return (bend, spread, targets, fraction) => {
    const start = -s * x;
    p0.set(start, y - 0.56, thumb ? 0.44 : 0.1);
    const angle = -s * fan * (0.42 + spread);
    const v = thumb ? 0.13 : 0.008;
    for (let k = 0; k < 3; k++) {
      const tilt = angle * (thumb ? 1 - 0.23 * k : 1);
      const flex = bend * (thumb ? [0.82, 1.01, 1.26][k] : [0.74, 1.62, 2.16][k]) + v;
      const len = k === 0 ? l1 : k === 1 ? l2 : l3;
      points[k + 1]
        .copy(points[k])
        .addScaledVector(a.set(sin(tilt) * cos(flex), cos(tilt) * cos(flex), sin(flex)), len);
    }
    if (fraction > 0 && targets) for (let k = 1; k <= 3; k++) points[k].lerp(targets[k - 1], fraction);
    const last = V(0, 1, 0);
    for (let j = 0; j <= N; j++) {
      const t = Math.min(1, j / (N - 2));
      curve.getPoint(t, center);
      axis
        .copy(curve.getPoint(Math.min(1, t + 0.026), a))
        .sub(curve.getPoint(Math.max(0, t - 0.026), b))
        .normalize();
      if (j === 0) radial.copy(thumb ? thumbAxis : xAxis);
      if (j > 0) radial.applyQuaternion(turn.setFromUnitVectors(last, axis));
      radial.addScaledVector(axis, -axis.dot(radial)).normalize();
      last.copy(axis);
      normal.crossVectors(radial, axis).normalize();
      if (j === N - 3) {
        nail.position
          .copy(center)
          .addScaledVector(axis, 0.015)
          .addScaledVector(normal, -0.685 * r);
        nail.quaternion.copy(basis(axis, normal));
      }
      const pad = (1 - 0.261 * t + 0.05 * cos(5.7 * pi * t)) * (j === N - 1 ? 0.68 : j === N ? 0.008 : 1);
      const d = j > N - 2 ? (j === N - 1 ? 0.44 : 0.65) : 0;
      center.addScaledVector(axis, r * d);
      for (let k = 0; k <= sides; k++) {
        const point = j * (sides + 1) + k;
        c.copy(radial).multiplyScalar(uPos[k]).addScaledVector(normal, vPos[k]);
        tip.copy(center).addScaledVector(c, pad * r);
        pos.setXYZ(point, tip.x, tip.y, tip.z);
        c.addScaledVector(axis, d * 2.7).normalize();
        normals.setXYZ(point, c.x, c.y, c.z);
      }
    }
    pos.needsUpdate = normals.needsUpdate = true;
  };
}

function hand(parent, m, s) {
  const g = node(parent, '手掌');
  loft(
    g,
    m.skin,
    [
      [-1.72, 1.89, 1.56, -0.03],
      [-0.28, 2.26, 1.71],
      [1.59, 2.58, 1.73],
      [3.27, 3.11, 1.65],
      [5.6, 3.42, 1.43],
      [7.67, 3.42, 1.17],
      [8.31, 2.73, 0.9],
      [8.77, 1.61, 0.45],
      [9, 0.38, 0.16],
    ],
    27,
    21,
    (a, y) => [0, -s * sin(a) * smooth(6, 9, y) * 0.47, -0.22 * cos(2 * a) * smooth(5.1, 8.4, y)],
  );
  oval(g, m.skin, [-s * 1.86, 3.57, 0.74], [1.48, 2.71, 1.14], [0, 0, s * 0.31], 14);
  const digits = fingers.map((_, i) => finger(g, m, i, s));
  return (w, q, curl, spread, heart) => {
    g.position.copy(w);
    g.quaternion.copy(q);
    let index, thumb;
    if (heart > 0.0001) {
      // Convert the contour of the heart to local finger space. Both outer
      // fingertips converge on the same points even as the body moves.
      const inv = q.clone().invert(),
        mid = V(0, 137, 27.81);
      index = [
        [5.14, 3.27, 0.26],
        [2.39, 3.42, 0.34],
        [0.37, 1.58, 0.28],
      ].map(([x, y, z]) =>
        V(s * x, y, z)
          .add(mid)
          .sub(w)
          .applyQuaternion(inv),
      );
      thumb = [
        [4.26, -3.39, 1.11],
        [1.93, -4.68, 0.68],
        [0.36, -6.28, 0.47],
      ].map(([x, y, z]) =>
        V(s * x, y, z)
          .add(mid)
          .sub(w)
          .applyQuaternion(inv),
      );
    }
    for (let j = 0; j < 5; j++) digits[j](curl[j], spread, j === 0 ? index : j === 4 ? thumb : null, heart);
  };
}
export function arm(parent, drape, m, s) {
  const a = node(parent, '肩'),
    b = node(parent, '肘');
  upperSleeve(a, m, s);
  lowerSleeve(b, m, s);
  const shape = hand(parent, m, s),
    ribbon = veil(drape, m, s);
  const start = V(s * 15.96, 138.71, -0.79);
  return (pose, t, tilt = 0) => {
    const [elbow, wrist] = hinge(start, pose.wrist, pose.pole, 26.36, 24.33);
    towards(a, start, elbow, V(0, 0, 1));
    towards(b, elbow, wrist, V(0, 0, 1));
    shape(wrist, pose.rotation, pose.curls, pose.spread, pose.heart);
    const anchor = elbow
      .clone()
      .lerp(start, 0.27)
      .add(V(1.64 * s, 0, -1.31));
    ribbon.position.copy(drape.worldToLocal(parent.localToWorld(anchor)));
    ribbon.rotation.z = 0.14 * s + 0.071 * sin(t * 2.13 + s) + 0.19 * tilt;
    ribbon.rotation.x = 0.16 + 0.065 * cos(2.28 * t + 1.3 * s);
    ribbon.rotation.y = 0.28 * s + 0.21 * tilt;
    return { wrist, elbow };
  };
}
