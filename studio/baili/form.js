// Model space is centimetres. +Z faces the viewer, +Y is up.
// All silhouette pieces are closed solids or two-sided fabric surfaces.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
// Smaller meshes retain the same joints and UV coordinates. When rendering
// in software, most rings are only one or two pixels wide on screen.
export let economical = false;
export const setDetail = (light) => {
  economical = !!light;
};
export const V = (...xyz) => new T.Vector3(...xyz),
  pi = Math.PI,
  tau = pi * 2,
  sin = Math.sin,
  cos = Math.cos;
export const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
export const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const mix = (a, b, t) => a + (b - a) * t;
export const gauss = (x, w) => Math.exp((-x * x) / (w * w));
export const vector = (a) => (Array.isArray(a) ? V(...a) : a);
export const node = (parent, name = '', x = 0, y = 0, z = 0) => {
  const o = new T.Group();
  o.name = name;
  o.position.set(x, y, z);
  parent?.add(o);
  return o;
};
export function profile(rows, y) {
  let i = 0;
  while (i < rows.length - 2 && y > rows[i + 1][0]) i++;
  const a = rows[i],
    b = rows[i + 1],
    p = rows[i - 1] || a,
    q = rows[i + 2] || b;
  const d = b[0] - a[0],
    t = clamp((y - a[0]) / d),
    u = t * t;
  const out = [];
  for (let k = 1; k < Math.max(a.length, b.length); k++) {
    const A = (d * ((b[k] ?? 0) - (p[k] ?? 0))) / (b[0] - p[0]),
      B = (d * ((q[k] ?? 0) - (a[k] ?? 0))) / (q[0] - a[0]);
    out.push(
      (1 - u * (3 - 2 * t)) * (a[k] ?? 0) +
        u * (3 - 2 * t) * (b[k] ?? 0) +
        t * (1 - t) * (A * (1 - t) - B * t),
    );
  }
  return out;
}
export function surface(parent, material, g) {
  const mesh = new T.Mesh(g, material);
  parent.add(mesh);
  return mesh;
}
export function grid(cols, rows, sample, flip = false, closed = false, fixed = false) {
  if (economical && !fixed) {
    const c = cols,
      r = rows,
      fn = sample;
    cols = c < 10 ? c : Math.max(6, Math.ceil(c * 0.51));
    rows = r < 7 ? r : Math.max(5, Math.ceil(r * 0.49));
    sample = (u, v) => fn(u, v, Math.round(u * c), Math.round(v * r));
  }
  const pos = [],
    uv = [],
    indices = [];
  for (let j = 0; j <= rows; j++) {
    const v = j / rows;
    for (let i = 0; i <= cols; i++) {
      const u = i / cols;
      const p = sample(u, v, i, j);
      if (Array.isArray(p)) {
        pos.push(p[0], p[1], p[2]);
        uv.push(p[3] ?? u, p[4] ?? v);
      } else {
        pos.push(p.x, p.y, p.z);
        uv.push(u, v);
      }
      if (i && j) {
        const c = j * (cols + 1) + i,
          a = c - cols - 2,
          b = a + 1,
          d = c - 1;
        if (flip) indices.push(a, c, b, a, d, c);
        else indices.push(a, b, c, a, c, d);
      }
    }
  }
  const g = new T.BufferGeometry();
  g.setIndex(indices);
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  if (closed) {
    const n = g.getAttribute('normal');
    for (let j = 0; j <= rows; j++) {
      const i = j * (cols + 1),
        e = i + cols;
      const dir = V().fromBufferAttribute(n, i).add(V().fromBufferAttribute(n, e)).normalize();
      for (const k of [i, e]) n.setXYZ(k, dir.x, dir.y, dir.z);
    }
  }
  return g;
}
export function oval(parent, mat, p, size, rotation = [0, 0, 0], res = 16) {
  if (economical) res = Math.max(6, Math.round(res * 0.51));
  const g = new T.SphereGeometry(1, res, Math.max(4, ((res * 2) / 3) | 0));
  g.scale(...size);
  g.applyMatrix4(new T.Matrix4().makeRotationFromEuler(new T.Euler(...rotation)));
  g.translate(...p);
  return surface(parent, mat, g);
}
export function path(points, closed = false) {
  return new T.CatmullRomCurve3(points.map(vector), closed, 'centripetal');
}
export function cord(parent, m, points, r = 0.08, steps = 20, segments = 6, closed = false) {
  if (economical) {
    steps = Math.max(5, Math.ceil(steps * 0.43));
    segments = Math.max(3, Math.ceil(segments * 0.51));
  }
  return surface(parent, m, new T.TubeGeometry(path(points, closed), steps, r, segments, closed));
}
// Transport the width axis along a curved lock or a limb without rolling it
// when it passes vertical. Twisting is specified relative to this rest frame.
export function strand(parent, mat, points, width, depth = 1, opts = {}) {
  let { segments = 24, sides = 10, axis = [1, 0, 0], twist = () => 0, mod = () => 1 } = opts;
  if (economical) {
    segments = Math.max(5, Math.round(segments * 0.52));
    sides = Math.max(4, Math.round(sides * 0.64));
  }
  const curve = path(points),
    frames = [];
  let w = vector(axis).clone(),
    prev;
  for (let j = 0; j <= segments; j++) {
    const v = j / segments,
      p = curve.getPoint(v),
      n = curve.getTangent(v).normalize();
    if (prev) w.applyQuaternion(new T.Quaternion().setFromUnitVectors(prev, n));
    w.addScaledVector(n, -n.dot(w));
    if (w.lengthSq() < 0.00001) w = V(0, 0, 1).cross(n);
    if (w.lengthSq() < 0.00001) w = V(0, 1, 0).cross(n);
    w.normalize();
    prev = n;
    const a = w.clone().applyAxisAngle(n, twist(v)),
      b = n.clone().cross(a);
    const size = typeof width === 'function' ? width(v) : width,
      ratio = typeof depth === 'function' ? depth(v) : depth;
    frames.push([p, a.multiplyScalar(size), b.multiplyScalar(size * ratio)]);
  }
  const geo = grid(
    sides,
    segments,
    (u, v, i, j) => {
      const [p, a, b] = frames[j],
        theta = (u + 0.25) * tau,
        f = mod(u, v);
      return p
        .clone()
        .addScaledVector(a, cos(theta) * f)
        .addScaledVector(b, sin(theta) * f);
    },
    false,
    true,
    true,
  );
  return surface(parent, mat, geo);
}
export function loft(parent, mat, rows, cols = 36, levels = 32, offset = () => [0, 0, 0]) {
  const geo = grid(
    cols,
    levels,
    (u, v) => {
      const y = mix(rows[0][0], rows.at(-1)[0], v),
        [rx, rz, z = 0, x = 0] = profile(rows, y),
        a = (u - 0.5) * tau;
      const delta = offset(a, y, v, rx, rz);
      return [x + sin(a) * rx + delta[0], y + delta[1], z + cos(a) * rz + delta[2]];
    },
    false,
    true,
  );
  return surface(parent, mat, geo);
}
export function jewel(parent, m, p, scale, rot = 0) {
  const g = new T.OctahedronGeometry(1, 0);
  g.scale(...scale);
  g.rotateZ(rot);
  g.translate(...p);
  return surface(parent, m, g);
}
// Batch only siblings which share the same rigid joint and shader.
export function batch(parent) {
  const byMat = new Map();
  for (const o of [...parent.children]) {
    if (o.isGroup) {
      batch(o);
      if (o.userData.rigid) {
        o.updateMatrix();
        for (const part of [...o.children]) {
          part.applyMatrix4(o.matrix);
          parent.add(part);
        }
        o.removeFromParent();
      }
    }
  }
  for (const o of [...parent.children]) {
    if (!o.isMesh || o.userData.dynamic || o.material.transparent) continue;
    const mat = o.material;
    if (!byMat.has(mat)) byMat.set(mat, []);
    byMat.get(mat).push(o);
  }
  for (const [mat, children] of byMat) {
    if (children.length < 2) continue;
    const source = children.map((o) => {
      o.updateMatrix();
      let g = o.geometry;
      if (!g.index) g.setIndex(Array.from({ length: g.getAttribute('position').count }, (_, i) => i));
      g.applyMatrix4(o.matrix);
      return g;
    });
    const g = mergeGeometries(source);
    if (!g) throw Error('网格属性不一致');
    for (const o of children) {
      o.removeFromParent();
      o.geometry.dispose();
    }
    surface(parent, mat, g);
  }
}

// Keep sculpted pieces in the same anatomical rest coordinates as the drawing.
export function pivot(parent, name, x = 0, y = 0, z = 0) {
  const joint = node(parent, name, x, y, z);
  const model = node(joint, '', -x, -y, -z);
  return { joint, model };
}
export function rigid(parent, name, ...pos) {
  const group = node(parent, name, ...pos);
  group.userData.rigid = true;
  return group;
}
