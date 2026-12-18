import {
  V,
  node,
  pi,
  tau,
  mix,
  cos,
  sin,
  grid,
  surface,
  cord,
  strand,
  oval,
  clamp,
  smooth,
  profile,
  path,
} from './form.js';
import { blossom, knot } from './jewels.js';

// Membranes are sewn between five curved stays. Two-sided translucent fabric
// lets the pleats, hair and tail behind the wing remain visible in profile.
function wing(parent, m, s) {
  const g = node(parent, '翼根', s * 10.7, 120.21, -9.4);
  const anchor = [17.5, 10.7, -8.2];
  const ribs = [
    [
      [0, 0, 0],
      [-0.29, -13.6, 1.8],
      [-1.05, -27.71, 4.6],
    ],
    [
      [7.38, 0.04, -2.64],
      [6.9, -16.58, -1.76],
      [8.2, -34.8, -1.33],
    ],
    [
      [17.29, -2, -8.37],
      [18.98, -16.97, -6.23],
      [20.92, -37.21, -6.84],
    ],
    [
      [24.62, 1.23, -10.6],
      [34.47, -15.82, -11.73],
      [37.1, -33.3, -10.25],
    ],
    [
      [36.44, 0.56, -9.9],
      [51.89, -23.17, -9.94],
      [50.42, -52.12, -4.31],
    ],
  ].map((pts) => path([anchor, ...pts].map(([x, y, z]) => [x * s, y, z])));
  function skin(index, u, v) {
    const a = ribs[index].getPointAt(v),
      b = ribs[index + 1].getPointAt(v),
      lobe = sin(pi * u);
    const p = a.lerp(b, u);
    p.y += lobe ** 0.76 * v ** 2.46 * (index === 3 ? 10.42 : 5.8);
    p.z += lobe * (v * -1.21 - 2.1 * sin(pi * v));
    p.x += s * v ** 2 * lobe * (index === 3 ? -3.62 : 0);
    return p;
  }
  for (let k = 3; k >= 0; k--) {
    const sheet = surface(
      g,
      m.silk,
      grid(18, 31, (u, v) => skin(k, u, v)),
    );
    sheet.renderOrder = 1;
    const border = Array.from({ length: 26 }, (_, i) => skin(k, i / 25, 1));
    cord(g, m.edge, border, 0.124, 31, 5);
    for (let j = 1; j < 4; j++) {
      const thread = Array.from({ length: 18 }, (_, i) => skin(k, j * 0.25, i / 17));
      strand(g, m.mist, thread, (v) => 0.117 - 0.095 * v, 0.67, { segments: 17, sides: 4 });
    }
  }
  for (let i = 0; i < 5; i++) {
    const a = i === 0 || i === 4;
    const rib = ribs[i].getPoints(20);
    const w = (v) => (a ? 1.626 : 0.738) * Math.max(0.012, (1 - v) ** 0.71);
    strand(g, m.bone, rib, w, 0.78, { segments: 36, sides: 10 });
    strand(
      g,
      m.edge,
      rib.map((p, k) => p.clone().add(V(0.08 * s, 0, w(k / 20) * 0.76))),
      (v) => 0.128 * (1 - v) + 0.056,
      0.8,
      { segments: 34, sides: 5 },
    );
  }
  const fix = (p) => p.map(([x, y, z]) => [x * s, y, z]);
  strand(
    g,
    m.bone,
    fix([[-2, -1, 0], [4.2, 1.65, -1.3], [10.15, 5.7, -4.23], anchor]),
    (v) => 2.01 - 0.92 * v,
    1,
    { mod: (u, v) => 1 + 0.069 * sin(8 * tau * v + 3 * sin(u * tau)), segments: 35 },
  );
  strand(
    g,
    m.bone,
    fix([anchor, [17.13, 12.21, -8.04], [15.32, 13.52, -7.44], [12.37, 13.33, -6.7]]),
    (v) => 1.57 * (1 - v) ** 1.12,
    0.94,
  );
  oval(g, m.silver, [s * 17.5, 10.7, -8.2], [2.01, 1.86, 1.6]);
  blossom(g, m, [s * 17.9, 10.8, -6.6], 1.42);
  return g;
}

export function wings(parent, m) {
  const both = [-1, 1].map((s) => [wing(parent, m, s), s]);
  return (t, open = 0, dance = 0, beat = 0) => {
    for (const [g, s] of both) {
      const flutter = sin(1.57 * t + s * 0.17);
      g.rotation.order = 'ZXY';
      g.rotation.y = s * (0.038 + 0.056 * flutter + 0.19 * open + 0.09 * dance + beat * 0.23);
      g.rotation.z = s * (0.121 + 0.042 * flutter + 1.17 * open + 0.139 * dance + beat * 0.087);
      g.rotation.x = -0.058 + 0.076 * flutter - 0.15 * open;
    }
  };
}

export function tail(parent, m) {
  const root = node(parent, '银鳞龙尾', 0, 94, -9.76);
  const pts = [
    [0, 0, 0],
    [8, -5, -12],
    [19, -13.6, -18.4],
    [32.1, -25.7, -14.2],
    [40.85, -39.7, -4.76],
    [41.4, -56.71, 3.83],
    [38.5, -69.3, -8.5],
    [22.2, -77.1, -27.78],
    [-10, -77.1, -33],
    [-37, -73.8, -19],
    [-48.2, -73.2, 1.1],
    [-53.95, -78.3, 10.24],
    [-52.7, -84.4, 18.67],
    [-46.11, -85.31, 21.65],
    [-41.86, -82.21, 22.37],
  ];
  const line = path(pts),
    width = (v) => Math.min(7.93, (0.015 + 8.22 * (1 - v) ** 0.65) * (1 + 0.25 * sin(1.82 * pi * v)));
  strand(root, m.scale, pts, width, 0.93, {
    axis: [0.89, 0.41, 0],
    sides: 30,
    segments: 96,
    mod: (u, v) => 1 + 0.018 * cos(15 * u * tau + v * 21),
  });
  const up = V(0, 1, 0.05);
  for (let i = 1; i < 25; i++) {
    const t = i / 25,
      p = line.getPoint(t),
      n = line.getTangent(t);
    const spike = V().crossVectors(n, up).cross(n).normalize();
    const r = width(t);
    const a = p.clone().addScaledVector(spike, 0.72 * r);
    const tip = a
      .clone()
      .addScaledVector(spike, 0.59 * r)
      .addScaledVector(n, r * 0.74);
    strand(
      root,
      m.bone,
      [
        a,
        a
          .clone()
          .lerp(tip, 0.5)
          .addScaledVector(spike, 0.11 * r),
        tip,
      ],
      (v) => r * 0.254 * (1 - v) ** 0.88,
      0.42,
      { axis: [0, 0, 1], sides: 7, segments: 9 },
    );
  }
  return (t, turn = 0, dance = 0) => {
    root.rotation.y = 0.117 * sin(t * 1.42) - 0.13 * turn - 0.167 * dance;
    root.rotation.z = 0.043 * sin(t * 1.56 + 0.8) + 0.057 * dance;
  };
}
