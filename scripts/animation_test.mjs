import { bodyPose, armPose, timing } from '../studio/baili/motion.js';
import { hinge } from '../studio/baili/limbs.js';
import { V } from '../studio/baili/form.js';
import assert from 'node:assert/strict';
import { gestures } from '../web/assets/actions.js';
assert.deepEqual(Object.keys(timing).sort(), [...Object.keys(gestures), 'close'].sort());
let worst = [0, 0, 0];
for (const [id, t] of Object.entries(timing)) {
  for (const s of [-1, 1]) {
    let prev;
    for (let i = 0; i <= Math.ceil(t * 60); i++) {
      const u = i / 60,
        p = armPose(s, u, bodyPose(u, id, u));
      const origin = V(s * 15.96, 138.71, -0.79);
      const [e, w] = hinge(origin, p.wrist, p.pole, 26.36, 24.33);
      const q = p.rotation;
      assert.ok(Math.abs(q.length() - 1) < 1e-4);
      assert.ok(
        Math.abs(e.distanceTo(origin) - 26.36) < 1e-4 && Math.abs(w.distanceTo(e) - 24.33) < 1e-4,
        'bone length',
      );
      if (prev) {
        const [e0, w0, q0] = prev;
        const delta = [e.distanceTo(e0), w.distanceTo(w0), (q.angleTo(q0) * 180) / Math.PI];
        delta.forEach((value, i) => {
          worst[i] = Math.max(value, worst[i]);
        });
        for (const [j, lim] of [3.8, 3.7, 12].entries())
          assert.ok(delta[j] < lim, [id, u, s, delta.join(',')].join(' '));
      }
      prev = [e, w, q];
    }
  }
}
console.log(
  'PASS at 60 Hz. Peak elbow, wrist displacement (cm), palm rotation (degrees)',
  worst.map((x) => x.toFixed(2)),
);
