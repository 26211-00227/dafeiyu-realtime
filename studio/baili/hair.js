import {
  pi,
  tau,
  sin,
  cos,
  V,
  cord,
  strand,
  profile,
  oval,
  loft,
  node,
  clamp,
  smooth,
  mix,
  gauss,
  grid,
  surface,
  path,
} from './form.js';
import { blossom, knot, pendant, loop } from './jewels.js';

// Carved tapered horns, with nested flutes following the curvature.
function horn(parent, m, s) {
  const pts = [
    [7, 18.86, -0.44],
    [9.1, 20.56, -0.65],
    [10.1, 23.45, -0.37],
    [9.8, 26.72, 0.24],
    [8.44, 29.27, 1.48],
    [7.6, 29.84, 1.69],
  ].map(([x, y, z]) => [x * s, y, z]);
  const width = (t) => Math.max(0.025, 2.62 * Math.pow(1 - t, 1.17) * (1 + 0.053 * sin(51 * t + 0.9)));
  strand(parent, m.bone, pts, width, 0.89, {
    segments: 86,
    sides: 24,
    mod: (u, v) => 1 + 0.027 * cos(10 * pi * u + v * 14),
  });
  const line = path(pts);
  for (let i = 0; i < 9; i++) {
    const t = 0.07 + i * 0.102,
      center = line.getPoint(t),
      dir = line.getTangent(t);
    const a = V(0, 0, 1).cross(dir).normalize(),
      b = dir.clone().cross(a);
    const ridge = (offset, scale) =>
      Array.from({ length: 25 }, (_, j) => {
        const ang = (tau * j) / 25;
        return center
          .clone()
          .addScaledVector(a, width(t) * cos(ang) * scale)
          .addScaledVector(b, width(t) * 0.89 * sin(ang) * scale)
          .addScaledVector(dir, 0.21 * sin(ang * 3 + t * 12) * (1 - t) + offset);
      });
    cord(parent, m.edge, ridge(0, 1.014), 0.066 * (1 - t) + 0.011, 29, 6, true);
    cord(parent, m.pearl, ridge(0.096, 0.99), 0.084 * (1 - t) + 0.012, 29, 6, true);
  }
}
function lock(parent, m, pts, w, depth = 0.41, twist = 0, opt = {}) {
  const taper = (t) =>
    w *
    (opt.root ? smooth(0, opt.root, t) : 1) *
    Math.max(0.003, Math.pow(clamp(1 - t), opt.power || 0.64) * (0.8 + 0.4 * sin(t * pi)));
  const detail = {
    segments: opt.segments ?? 30,
    sides: opt.sides ?? 10,
    axis: opt.axis || [1, 0, 0],
    twist: (t) => twist * t + 0.14 * sin(t * tau),
    mod: (u, v) => 1 + 0.048 * sin(u * tau * 3 + v * 2),
  };
  strand(parent, m, pts, taper, depth, detail);
}

export function hair(parent, m) {
  const moving = [],
    pins = [];
  // The cap is cut higher over the forehead, below the occiput at the back.
  surface(
    parent,
    m.scalp,
    grid(
      60,
      30,
      (u, v) => {
        const a = (u - 0.5) * tau;
        const end = 1.79 - 0.62 * smooth(-0.12, 1, cos(a));
        const phi = end * (1 - v);
        return [10.21 * sin(a) * sin(phi), 13.46 + 11.25 * cos(phi), -0.67 + 10.69 * cos(a) * sin(phi)];
      },
      false,
      true,
    ),
  );
  for (const s of [-1, 1]) {
    horn(parent, m, s);
    const mirror = (pts) => pts.map((p) => [p[0] * s, p[1], p[2]]);
    // Parted bangs. Hair is a collection of solid, tapering locks, not cutouts.
    const bangs = [
      [
        [
          [-0.64, 24.25, 2.7],
          [-0.84, 21.9, 6.9],
          [-0.52, 17.65, 9.29],
          [0.81, 13.55, 9.81],
          [2.44, 11.86, 9.39],
        ],
        1.5,
        0.38,
        -0.19,
      ],
      [
        [
          [0.12, 24.41, 1.86],
          [2.09, 22.34, 6.63],
          [2.98, 18.16, 8.92],
          [4.33, 14.65, 8.45],
          [6.92, 12.26, 6.09],
        ],
        2.27,
        0.43,
        0.39,
      ],
      [
        [
          [1.89, 24.26, 1.78],
          [4.8, 21.61, 5.75],
          [6.04, 17.42, 7.48],
          [7.43, 13.77, 6.04],
          [8.95, 11, 3.8],
        ],
        1.8,
        0.5,
        0.64,
      ],
      [
        [
          [3.02, 23.42, 1.43],
          [6.83, 20.39, 4.85],
          [8.04, 16.41, 5.66],
          [8.86, 12.24, 4.49],
          [8.09, 8.02, 4.69],
          [6.58, 6.4, 5.3],
        ],
        1.52,
        0.44,
        0.82,
      ],
    ];
    for (const [i, [pts, w, d, tw]] of bangs.entries()) {
      if (i === 0 && s > 0) continue;
      const hair = mirror(pts).map(([x, y, z], k) => [x, y + (s === 1 ? 0.52 : 0) * (k / 4), z]);
      lock(parent, i % 2 ? m.hair : m.fringe, hair, w, d, tw * s, { power: 0.72 });
    }
    lock(
      parent,
      m.hairHi,
      mirror([
        [0.45, 24.67, 1.44],
        [0.29, 21.83, 7.24],
        [0.65, 17.95, 9.52],
        [1.95, 14.21, 9.67],
        [3.8, 12.28, 8.82],
      ]),
      0.65,
      0.34,
    );
    lock(
      parent,
      m.hairLow,
      mirror([
        [2.38, 24.33, 1.9],
        [4.28, 21.6, 7.29],
        [4.99, 16.54, 8.28],
        [6.41, 13.88, 6.97],
        [8.48, 12.22, 5.8],
      ]),
      0.34,
      0.23,
    );
    // Thin flyaway locks and side fringe around the ear.
    for (let i = 0; i < 6; i++) {
      const pts = mirror([
        [0.25 + i * 0.55, 24.54, 0.65],
        [i * 0.9 + 0.46, 22.19, 6.94 - i * 0.12],
        [1.5 + i * 1.12, 17.2, 9.48 - i * 0.257],
        [1.86 + i * 1.21, 14 - i * 0.29, 9.47 - i * 0.59],
        [3.83 + i * 1.11, 12.4 - i * 0.22, 8.96 - i * 0.97],
      ]);
      lock(parent, i % 2 ? m.hairHi : m.hairLow, pts, 0.087 + (i % 3) * 0.046, 0.57, 0.31);
    }
    for (let i = 0; i < 11; i++) {
      const a = 0.78 + i * 0.227;
      const points = [];
      for (let j = 0; j < 8; j++) {
        const k = j / 7,
          phi = k * (1.59 + 0.335 * smooth(0.85, 1.43, a)),
          th = a + 0.1 * sin(k * pi * 1.8 + i);
        const R = 10.52 + (i % 3) * 0.27;
        points.push([s * sin(th) * sin(phi) * R, 13.61 + 11.58 * cos(phi), -0.73 + cos(th) * sin(phi) * R]);
      }
      lock(parent, i % 3 === 0 ? m.hairLow : m.hair, points, 1.91, 0.44, 0.27 * s, {
        root: 0.13,
        axis: [s * cos(a), 0, -sin(a)],
      });
    }
    lock(
      parent,
      m.hair,
      mirror([
        [3.5, 22.8, 1.2],
        [7.52, 19.62, 5.2],
        [9.14, 14.3, 3.68],
        [8.95, 8.8, 3.32],
        [8.1, 6.1, 3.67],
      ]),
      1.91,
      0.63,
      s * 0.68,
      { root: 0.28, axis: [0, 0, 1] },
    );
    const fore = node(parent, '鬓发', 0, 0, 0);
    moving.push([fore, 0.25, s]);
    lock(
      fore,
      m.fringe,
      mirror([
        [7.1, 18.6, 5.39],
        [8.18, 12.04, 5.2],
        [7.63, 7.39, 5.28],
        [8.26, 1.24, 6.49],
        [9.0, -4.8, 8.35],
        [8.16, -9.28, 9.99],
        [6.4, -12.7, 10.69],
        [6.38, -15.9, 12.01],
      ]),
      1.43,
      0.56,
      s * 0.59,
      { power: 0.61, segments: 48 },
    );
    lock(
      fore,
      m.hairHi,
      mirror([
        [7.41, 14.36, 5.7],
        [8.17, 9.62, 5.77],
        [8.16, 4.6, 6.26],
        [9.41, 0.15, 6.97],
        [10.45, -4.55, 8.26],
        [10.2, -8.92, 9.28],
      ]),
      0.48,
      0.46,
      s * 0.54,
    );
    lock(
      fore,
      m.hair,
      mirror([
        [8.66, 15, 5.59],
        [8.3, 9.31, 5.67],
        [8.78, 5.16, 5.46],
        [11.54, 2.47, 5.05],
        [13.2, 0.97, 4.47],
        [13.74, 0.72, 3.28],
      ]),
      0.21,
      0.58,
    );
    pins.push([pendant(parent, m, [s * 8.7, 7.87, 0.24], 0.89, 3.52), s]);
    // Volume behind the neck, with top and middle tiers parting around shoulders.
    const strata = Array.from({ length: 3 }, (_, layer) => {
      const root = node(parent, '长发');
      moving.push([root, 0.5 + 0.31 * layer, s]);
      return root;
    });
    for (let i = 0; i < 15; i++) {
      const a = i / 14,
        theta = 1.78 + a * 1.36;
      const len = 49 + 11 * sin(i * 4.1) + a * 19;
      const bend = 2.5 + 1.44 * cos(i * 3.1);
      const root = strata[i % 3];
      const pts = [
        [3.2 * sin(theta) * s, 23.5, -0.81 + 3.5 * cos(theta)],
        [6.76 * sin(theta) * s, 21.46, -1.22 + 7.43 * cos(theta)],
      ];
      for (let j = 0; j <= 13; j++) {
        const k = j / 13,
          phase = k * (7.9 + (i % 3)) + i * 1.29;
        const z0 = -1.31 + 10.16 * cos(theta);
        const x0 = 9.12 * sin(theta);
        const distance = smooth(0.04, 0.59, k);
        const x =
          x0 +
          smooth(0.0, 0.14, k) * 0.93 * sin(theta) +
          distance * (6.6 * sin(theta) + bend * sin(phase) + 2.3 * sin(k * pi)) +
          (i % 3) * 0.5 * k;
        const z = mix(z0, -10.2 - 7.7 * a - 3.42 * cos(i * 1.7) - 2.1 * cos(phase), smooth(0, 0.46, k));
        pts.push([x * s, 16.2 + 1.8 * sin(i * 2.65) - len * k, z]);
      }
      lock(
        root,
        [m.hairLow, m.hair, m.hair, m.hairHi][i % 4],
        pts,
        2.35 + 0.98 * (i % 2),
        0.73,
        0.73 * sin(i * 4.9),
        { segments: 45, power: 0.54, root: 0.22 },
      );
      if (i % 2 === 0)
        lock(
          root,
          m.hairHi,
          pts.map(([x, y, z], k) => [x + s * 2.42 * sin(k * 0.61), y - 0.25, z - 1.36]),
          0.41,
          0.57,
          0.38,
        );
    }
    for (let i = 0; i < 4; i++) {
      const lockRoot = strata[1];
      const pts = mirror([
        [6.8, 20.43, -1.6 - i],
        [9.79, 15.84, -2.6 - i],
        [10.38, 9.95, -2.8 - i * 1.02],
        [10.14 + i * 0.54, 3.06, -2.72 - i],
        [13.2 + i, -3.15, -4.4 - i],
        [18.6 + i, -8.64, -5.36 - i],
        [20.5 + i * 0.66, -14.68, -4.93 - i],
        [18.14 + i * 0.69, -20.41, -6.51 - i],
        [19.26 + i, -27.3, -6.28 - i],
        [23.7 - i, -31.2 - 2 * i, -4.72 - i],
        [24.4 - i, -34.8 - 2 * i, -6.17 - i],
        [20.5 - i, -36 - 2 * i, -4.17 - i],
      ]);
      lock(lockRoot, i % 2 === 1 ? m.hairHi : m.hair, pts, i === 3 ? 0.45 : 1.72, 0.58, s * 0.9, {
        segments: 51,
        root: 0.14,
      });
    }
    lock(
      parent,
      m.hairLow,
      mirror([
        [8.76, 18.7, -0.49],
        [10.85, 10.23, -1.91],
        [11.4, 6.26, -1.38],
        [14.3, 3.1, -1.66],
        [16.2, 3.7, -2.24],
        [16.34, 5.36, -2.31],
      ]),
      0.54,
      0.53,
    );
  }
  lock(
    parent,
    m.hair,
    [
      [0, 24.5, 1.65],
      [-1.05, 26.9, 0.86],
      [-0.56, 28.7, 1.08],
      [1.68, 29.4, 1],
      [3.14, 28.45, 1.3],
      [3.01, 27.2, 1.05],
    ],
    0.46,
    0.57,
    1.2,
  );
  lock(
    parent,
    m.hairHi,
    [
      [0, 24.5, 1.81],
      [-1.27, 26.7, 1.5],
      [-0.4, 28.96, 1.56],
      [1.39, 29.48, 1.51],
    ],
    0.14,
    0.52,
  );
  const ornament = knot(parent, m, [8.9, 16.32, 5.95], 2.18);
  ornament.rotation.y = 0.59;
  blossom(parent, m, [9.02, 17.98, 6.9], 1.12);
  blossom(parent, m, [7.66, 16.31, 7.17], 0.79);
  blossom(parent, m, [10.33, 16.49, 5.86], 0.8);
  pins.push([pendant(parent, m, [10.68, 15.08, 5.18], 0.67, 9.8), 1]);
  pins.push([pendant(parent, m, [10.18, 14.78, 5.26], 0.45, 5.88), 1]);
  return (t, turn, dance, lean) => {
    for (const [i, [h, strength, s]] of moving.entries()) {
      h.rotation.z = (0.017 * sin(t * 1.8 + i * 0.28) + 0.02 * turn + 0.041 * dance) * strength;
      h.rotation.x = (0.02 * sin(t * 1.52 + i * 0.25) + 0.048 * Math.abs(dance) + lean * 0.27) * strength;
    }
    for (const [item, s] of pins) item.rotation.z = 0.12 * sin(t * 1.86 + s) + turn * 0.12 + dance * 0.27;
  };
}
