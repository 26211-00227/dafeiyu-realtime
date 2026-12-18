import { node, rigid, V, pi, sin, cos, tau, cord, jewel, oval, mix } from './form.js';
export function loop(parent, m, center, rx, ry, tilt = 0, size = 0.066) {
  const points = Array.from({ length: 14 }, (_, i) => {
    const a = (tau * i) / 14;
    return [
      center[0] + rx * cos(a) * cos(tilt),
      center[1] + ry * sin(a),
      center[2] + rx * cos(a) * sin(tilt),
    ];
  });
  cord(parent, m, points, size, 22, 5, true);
}
export function knot(parent, m, position, size = 2.4) {
  const g = rigid(parent, '银丝花结', ...position);
  g.scale.setScalar(size);
  // A continuous over-under flower knot and a small silver wire wrapping it.
  function weave(t, shift = 0) {
    const r = 0.683 + 0.224 * sin(5 * t);
    return [
      r * cos(t * 2) + shift * cos(t * 2),
      r * sin(t * 2) + shift * sin(t * 2),
      0.12 * cos(5 * t) + 0.082,
    ];
  }
  for (const a of [-1, 1]) {
    const pts = Array.from({ length: 78 }, (_, i) => weave((i * tau) / 78, 0.066 * a));
    cord(g, m.dark, pts, 0.083, 110, 6, true);
    cord(
      g,
      m.pearl,
      pts.map(([x, y, z]) => [x, y, z + 0.039]),
      0.072,
      110,
      6,
      true,
    );
  }
  for (let k = 0; k < 5; k++) {
    const a = (k * tau) / 5 - 0.31;
    const p = oval(g, m.silver, [cos(a) * 0.285, sin(a) * 0.285, 0.154], [0.24, 0.112, 0.105], [0, 0, a], 10);
  }
  jewel(g, m.jewel, [0, 0, 0.26], [0.184, 0.212, 0.145]);
  return g;
}
export function blossom(parent, m, p, s) {
  const g = rigid(parent, '晶花', ...p);
  g.scale.setScalar(s);
  for (let i = 0; i < 6; i++) {
    const a = (tau * i) / 6;
    const k = rigid(g);
    k.rotation.z = a;
    oval(k, m.silver, [0.47, 0, 0.19], [0.51, 0.25, 0.145], [0, -0.28, 0], 12);
    oval(k, m.pearl, [0.44, 0, 0.32], [0.33, 0.041, 0.039], [0, -0.2, 0], 8);
  }
  oval(g, m.old, [0, 0, 0.37], [0.216, 0.216, 0.18]);
  return g;
}
export function pendant(parent, m, p, size = 0.9, length = 4) {
  const chain = node(parent, '垂饰', ...p);
  const n = Math.ceil(length / 0.68);
  for (let i = 0; i < n; i++)
    loop(chain, m.edge, [0, (-i * length) / n, 0], 0.14, 0.38, i % 2 ? 0.19 : 1.24, 0.056);
  oval(chain, m.old, [0, -length + 0.22, 0], [0.18, 0.24, 0.18]);
  jewel(chain, m.jewel, [0, -length - size * 0.66, 0], [size * 0.47, size, size * 0.47]);
  const pts = [
    [0, -length + 0.16, 0],
    [size * 0.56, -length - size * 0.64, 0],
    [0, -length - size * 1.75, 0],
    [-size * 0.56, -length - size * 0.64, 0],
  ];
  cord(chain, m.pearl, pts, 0.076, 18, 5, true);
  oval(chain, m.pearl, [0, -length - size * 1.98, 0], [0.19, 0.21, 0.19]);
  return chain;
}
