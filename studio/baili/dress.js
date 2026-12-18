import {
  V,
  node,
  rigid,
  surface,
  grid,
  loft,
  oval,
  strand,
  profile,
  cord,
  jewel,
  pi,
  tau,
  clamp,
  mix,
  smooth,
  gauss,
  cos,
  sin,
} from './form.js';
import { knot, pendant, blossom } from './jewels.js';

// The bodice and its filigree share a profile, so the inlaid detail stays on
// the surface as the spine, shoulders and hips move independently.
const bodice = [
  [100.1, 13.65, 10.34, 0.01],
  [104.5, 11.83, 9.76, 0.01],
  [109, 10.84, 8.96, 0.22],
  [113, 10.91, 9.16, 0.37],
  [118, 12.28, 9.99, 0.57],
  [122, 13.14, 10.57, 0.58],
  [126.5, 14.14, 11.23, 0.64],
  [130, 14.29, 11.04, 0.71],
  [134, 13.48, 10.28, 0.34],
  [137.4, 11, 9.51, -0.03],
  [140, 8.17, 8.09, -0.42],
  [143, 5.69, 6.25, -0.88],
  [144.59, 5.04, 5.29, -1.05],
  [146.6, 4.84, 5.01, -1.05],
];
function brocade(a, y, extra = 0.08) {
  const [rx, rz, z] = profile(bodice, y);
  const c = cos(a),
    s = sin(a),
    x = rx * s;
  const fit = (2.31 * gauss(Math.abs(x) - 5.28, 5.91) + 0.51) * gauss(y - 128.66, 5.64) * Math.max(0, c);
  const pleat = (0.105 * sin(14 * a + y * 0.27) + 0.07 * sin(21 * a - y * 0.99)) * gauss(y - 111, 8.2);
  return [s * (rx + extra + pleat), y, c * (rz + extra + pleat) + z + fit];
}
const span = (n, a, b, fn) => Array.from({ length: n + 1 }, (_, i) => fn(mix(a, b, i / n), i / n));
function band(parent, mat, project, range, width, steps = 64) {
  const pts = span(steps, ...range, project);
  cord(parent, mat, pts, width, steps, 5);
}
function sparkle(parent, m, p, w, h = w * 1.4) {
  for (const [a, b] of [
    [w, h],
    [w * 0.68, h * 0.67],
  ]) {
    const pts = [
      [0, b, 0],
      [a * 0.36, b * 0.35, 0.09],
      [a, 0, 0],
      [a * 0.36, -b * 0.35, 0.02],
      [0, -b, 0],
      [-a * 0.36, -b * 0.35, 0.02],
      [-a, 0, 0],
      [-a * 0.36, b * 0.35, 0.02],
    ];
    cord(
      parent,
      m.edge,
      pts.map(([x, y, z]) => [p[0] + x, p[1] + y, p[2] + z]),
      0.086,
      30,
      5,
      true,
    );
  }
  jewel(parent, m.jewel, [p[0], p[1], p[2] + 0.15], [w * 0.41, h * 0.415, w * 0.27]);
}
export function torso(root, m) {
  loft(
    root,
    m.skin,
    [
      [126, 11.18, 8.56, -0.67],
      [133.6, 13.05, 8.24, -0.77],
      [136.23, 16.2, 7.49, -0.68],
      [139, 18.53, 6.63, -0.9],
      [140.74, 17.54, 5.62, -0.71],
      [142.21, 13.57, 4.98, -0.66],
      [143.17, 8.66, 4.55, -1],
      [145.36, 4.54, 4.36, -1.17],
      [148.3, 4.02, 4.17, -1.03],
      [152, 4.77, 5.42, -1.23],
      [155, 5.38, 5.64, -1.53],
    ],
    48,
    29,
  );
  surface(
    root,
    m.fabric,
    grid(68, 65, (u, v) => brocade((u - 0.5) * tau, mix(100.1, 146.6, v), 0), false, true),
  );
  // Satin mandarin collar with a double-edged scallop.
  surface(
    root,
    m.lav,
    grid(
      64,
      8,
      (u, v) => {
        const a = (u - 0.5) * tau;
        const y = mix(141.9 - 2.46 * cos(a) - 1.2 * gauss(a, 0.28), 146.6 - 0.81 * gauss(a, 0.29), v);
        return brocade(a, y, 0.24);
      },
      false,
      true,
    ),
  );
  for (const [y, r, mat] of [
    [146.54, 0.15, m.edge],
    [146.14, 0.086, m.pearl],
    [141.87, 0.19, m.edge],
    [142.31, 0.1, m.pearl],
  ]) {
    band(
      root,
      mat,
      (a) => brocade(a, y - (y > 144 ? 0.8 * gauss(a, 0.29) : 2.46 * cos(a) + 1.2 * gauss(a, 0.28)), 0.325),
      [-pi, pi],
      r,
    );
  }
  for (const s of [-1, 1]) {
    // Contrasting ivory side panels, tapering into the embroidered waist.
    const inner = (y) => 0.62 + 0.18 * sin((y - 101) * 0.14) - 0.29 * gauss(y - 136.5, 4.48);
    surface(
      root,
      m.white,
      grid(16, 43, (u, v) => {
        const y = 100.3 + 39 * v,
          a = inner(y);
        return brocade(s * mix(a, 1.87 - 0.14 * sin(v * pi), u), y, 0.055);
      }),
    );
    for (const n of [0, 1])
      band(
        root,
        n ? m.edge : m.pearl,
        (y) => brocade(s * (inner(y) + n * 0.045), y, 0.143),
        [100.4, 139.5],
        n ? 0.074 : 0.13,
        49,
      );
    for (let i = 0; i < 5; i++) {
      const y = 105.4 + i * 3.11,
        center = inner(y) - 0.012;
      band(
        root,
        m.silver,
        (q, t) =>
          brocade(s * (center + 0.057 * (0.94 + 0.58 * cos(q * 2)) * sin(q)), y + 1.53 * cos(q), 0.188),
        [0, tau],
        0.11,
        24,
      );
      const [x, cy, z] = brocade(s * center, y, 0.29);
      oval(root, m.pearl, [x, cy, z], [0.24, 0.29, 0.22], [0, 0, 0.61 * s], 9);
    }
    // Hairline piping up to the bare shoulders.
    for (let j = 0; j < 2; j++) {
      band(
        root,
        j ? m.pearl : m.edge,
        (a, t) => brocade(a * s, 136.2 - 2.93 * t + 2.59 * cos(1.4 * a) + 0.42 * j, 0.24),
        [0.08, 1.37],
        j ? 0.087 : 0.11,
      );
    }
    for (let k = 0; k < 3; k++) {
      const y = 132.88 - 3.78 * k;
      band(
        root,
        m.edge,
        (a, t) => brocade(s * (0.027 + 0.145 * sin(t * pi)), a, 0.12),
        [y - 1.65, y + 1.62],
        0.071,
        22,
      );
      const p = brocade(s * 0.142, y, 0.2);
      oval(root, m.pearl, p, [0.18, 0.29, 0.16], [0, 0, s * -0.44], 9);
    }
  }
  blossom(root, m, brocade(0, 141.7, 0.39), 1.45);
  for (const [y, w] of [
    [137.55, 1.58],
    [133.7, 0.58],
    [129.46, 0.46],
    [125.29, 0.57],
    [120.51, 1.62],
    [116.86, 0.6],
  ]) {
    sparkle(root, m, brocade(0, y, 0.26), w);
  }
  band(root, m.edge, (y) => brocade(0, y, 0.108), [114.27, 139], 0.08, 34);
  for (let k = 0; k < 4; k++)
    oval(
      root,
      m.pearl,
      brocade(0, 113.33 - 0.87 * k, 0.13),
      [0.22 - k * 0.02, 0.22 - k * 0.02, 0.22 - k * 0.02],
      [0, 0, 0],
      9,
    );
}

const panelShape = [
  [0, 45, 36, -8.5],
  [8, 38.5, 31.58, -7.56],
  [21, 31.47, 25.5, -7.06],
  [43, 24.16, 19.62, -4.32],
  [60, 19.64, 15.62, -1.97],
  [76, 18.08, 13.67, -0.53],
  [87.6, 17.29, 12.14, -0.21],
  [92, 16.88, 11.85, -0.39],
  [97, 15.54, 11.39, -0.33],
  [104, 12.92, 10.03, 0.11],
  [109.97, 11.39, 9.34, 0.25],
];
function hem(a, layer) {
  const front = 0.5 + 0.5 * cos(a);
  return 1.21 + front ** 4 * 6.28 + layer * 1.33 + (0.66 * sin(14 * a) + 0.51 * sin(7 * a + 0.9));
}
function skirt(a, y, layer = 0) {
  const [w, d, z] = profile(panelShape, Math.max(0, y));
  const fall = 1 - smooth(0, 93, y);
  const wave = 2.04 * sin(a * 15 + y * 0.071) + 1.54 * cos(a * 9 - y * 0.048) + 0.77 * sin(a * 26 + 0.1 * y);
  const crease = (fall + 0.16 * gauss(y - 69, 12)) * wave;
  const ext = layer * (0.76 + fall * 1.42) - smooth(99, 109, y) * 0.56;
  return [(w + crease + ext) * sin(a), y, (d + crease + ext) * cos(a) + z];
}
function tassel(parent, m, pos, tilt, length) {
  const item = node(parent, '流苏', ...pos);
  item.rotation.z = tilt;
  const t = length / 10;
  cord(
    item,
    m.edge,
    [
      [0, 0, 0],
      [0, -3.6 * t, 0.2],
      [0, -6.4 * t, 0.42],
    ],
    0.112,
    12,
    6,
  );
  for (const [y, r] of [
    [1, 0.33],
    [1.6, 0.234],
    [2.23, 0.22],
    [5.69, 0.43],
  ])
    oval(item, m.pearl, [0, -y * t, y * 0.06], [r, 0.42, r], [0, 0, 0], 9);
  strand(
    item,
    m.lav,
    [
      [0, -5.9 * t, 0.42],
      [0, -7.2 * t, 0.54],
      [0, -length, 0.7],
    ],
    (v) => 0.3 + 0.55 * v,
    1,
    { sides: 12, segments: 8, mod: (u) => 1 + 0.068 * cos(5 * tau * u) },
  );
  for (let i = 0; i < 5; i++) {
    const x = 0.38 * i - 0.76;
    strand(
      item,
      m.pearl,
      [
        [0, -6 * t, 0.42],
        [x * 0.42, -7.4 * t, 0.91],
        [x, -length, 1.27 - Math.abs(x) * 0.63],
      ],
      0.055,
      1,
      { segments: 6, sides: 4 },
    );
  }
  return item;
}
export function train(root, m) {
  const hanging = [];
  // The peaked girdle covers the articulated seam at the waist.
  function point(a, v, plus = 0) {
    const y = mix(103.69 - 4.41 * gauss(a, 0.48), 109.86 + 2.43 * gauss(a, 0.6), v);
    const p = skirt(a, y, 1.6);
    return [p[0] + sin(a) * (0.16 + plus), y, p[2] + cos(a) * (0.16 + plus)];
  }
  surface(
    root,
    m.lav,
    grid(56, 9, (u, v) => point((u - 0.5) * tau, v), false, true),
  );
  for (const v of [0, 0.07, 0.92, 1])
    band(root, v === 0 || v === 1 ? m.edge : m.pearl, (a) => point(a, v, 0.09), [-pi, pi], 0.119, 68);
  sparkle(root, m, point(0, 0.5, 0.26), 1.87, 3.13);
  for (const s of [-1, 1]) {
    band(root, m.pearl, (t) => point(0.87 * t * s, 0.5 + 0.25 * sin(t * 2 * pi), 0.1), [0, 1], 0.13, 30);
  }
  const cut = (y, side) => -0.424 - 0.085 * sin(y * 0.042) + side * 0.303 * (1 - smooth(68, 92, y));
  // Full underlayer, beneath the split silk overdress.
  surface(
    root,
    m.shade,
    grid(118, 45, (u, v) => {
      const a = -0.42 + u * tau,
        y = mix(hem(a, 0), 107.13, v);
      const gap = (1 - smooth(57, 88, y)) * 0.371;
      return skirt(a + (1 - 2 * u) * gap, y, 0);
    }),
  );
  surface(
    root,
    m.satin,
    grid(146, 62, (u, v) => {
      let a = -0.43 + u * tau,
        y = mix(hem(a, 1), 109.96, v);
      a = cut(y, 1) + u * (tau + cut(y, -1) - cut(y, 1));
      return skirt(a, y, 1);
    }),
  );
  // A subtle folded border is constructed in the same UV space as the skirt.
  for (const [h, thickness, mat] of [
    [0.03, 0.83, m.shade],
    [1.15, 0.25, m.satin],
    [1.58, 0.43, m.shade],
    [2.26, 0.81, m.satin],
  ]) {
    surface(
      root,
      mat,
      grid(146, 2, (u, v) => {
        const a = cut(0, 1) + u * (tau + cut(0, -1) - cut(0, 1)),
          y = hem(a, 1) + h + v * thickness;
        return [...skirt(a, y, 1.154), u, (y - hem(a, 1)) / 107];
      }),
    );
  }
  // Cascading overskirt with scalloped edges, cut from the hips to the train.
  for (const s of [-1, 1]) {
    for (const layer of [0, 1]) {
      function flute(u, v) {
        const pleat = sin(10 * pi * u + 7 * v + 3 * layer);
        const top = 102.5 - 2.3 * layer - 5.5 * sin(u * pi);
        const end = 5.14 + layer * 11 + u ** 3 * 22.2 + 3.43 * sin(5 * u * pi) + 10 * (1 - u) ** 3;
        let y = mix(end, top, v);
        let a =
          s * (1.09 + 1.89 * u - 0.41 * (1 - v) + 0.14 * layer + 0.073 * sin(17 * v + 2 * layer) * (1 - u));
        const p = skirt(a, y, 1.07);
        const dr = (1 - v) ** 0.73 * (3.6 + 3.31 * pleat + 3.35 * layer + 3.45 * sin(13 * v + 7 * u));
        return [p[0] + sin(a) * dr, y, p[2] + cos(a) * dr, u, v];
      }
      surface(root, layer ? m.satin : m.shade, grid(43, 42, flute));
      surface(
        root,
        layer ? m.shade : m.satin,
        grid(44, 3, (u, v) => {
          const p = flute(u, v * 0.033);
          p[0] *= 1.004;
          p[2] *= 1.004;
          return p;
        }),
      );
      // White fluttering edge, including a curled free border on both sides.
      surface(
        root,
        layer ? m.shade : m.satin,
        grid(9, 50, (u, v) => {
          const [x, y, z] = flute(0, v),
            r = (1 - v) ** 0.7 * (3.8 + 1.71 * cos(22 * v)) + 0.3;
          return [
            x + s * r * (sin(u * 4.1 + 0.52) * 0.46 - u * 1.26),
            y + 2.86 * (1 - v) * u * sin(v * 24),
            z + r * (0.12 + u * 0.87 + sin(3.7 * u + v * 17) * 0.63),
            0,
            v,
          ];
        }),
      );
    }
    // Two mirrored waist clasps and draped jewellery.
    const [x, y, z] = skirt(0.875 * s, 96.7, 1.49);
    const clasp = knot(root, m, [x, y, z + 0.86], 3.66);
    clasp.rotation.y = 0.54 * s;
    for (let j = 0; j < 2; j++) {
      const point = (t) => {
        const a = s * (1 - t) * 0.86;
        const h = 96.8 - 6.49 * t - 2.32 * sin(pi * t) + 1.1 * j + 0.73 * sin(5 * t) * j;
        return skirt(a, h, 1.82);
      };
      band(root, j ? m.pearl : m.edge, point, [0, 1], j ? 0.106 : 0.145, 32);
      for (let i = 0; i < 8; i++)
        oval(root, m.pearl, point(0.129 * i + 0.083), [0.254, 0.243, 0.24], [0, 0, 0], 9);
    }
    for (const j of [0, 1]) {
      const pin = skirt(s * (0.83 - 0.27 * j), 95.47 - 2.51 * j, 2.14);
      const item = tassel(root, m, pin, (0.18 - 0.26 * j) * s, 13 - j * 3.21);
      hanging.push([item, item.rotation.z, s]);
    }
    const p = skirt(s * 0.535, 85, 1.46);
    sparkle(root, m, p, 1.81, 2.96);
    const strap = skirt(s * 0.712, 100.9, 1.37);
    blossom(root, m, strap, 1.85);
  }
  for (const y of [91, 89.53, 88.08]) {
    oval(root, m.pearl, skirt(0, y, 1.98), [0.34, 0.48, 0.33]);
  }
  sparkle(root, m, skirt(0, 86.1, 1.92), 1.22, 1.97);
  const c = tassel(root, m, skirt(0, 84.05, 1.96), 0.019, 10.66);
  hanging.push([c, 0, 1]);
  return (t, sway = 0) => {
    for (const [g, angle, s] of hanging)
      g.rotation.z = angle + 0.054 * sin(t * 2.11 + s * 3.4 + angle * 9) + sway * 0.117;
  };
}
