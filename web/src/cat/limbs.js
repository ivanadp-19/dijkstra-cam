import * as T from "three";
import {
  batch,
  bell,
  cos,
  cream,
  group,
  mesh,
  oval,
  sin,
  smooth,
  sqrt,
  surface,
  TAU,
  tone,
} from "./surface.js";
import { fur } from "./coat.js";
import { sweep } from "./sweep.js";

const digits = [-1.5, -0.5, 0.5, 1.5].map((k) => [0.137 * k, 0.295 - 0.051 * k * k]);

// Trace a smooth union of the palm and four toes. The grooves remain part
// of the same skin from both sides, even when the pads turn towards the lens.
function pawSurface(u, v) {
  const phi = (v - 0.5) * Math.PI;
  const a = cos(u * TAU) * cos(phi),
    b = sin(u * TAU) * cos(phi),
    c = sin(phi);
  let lo = 0,
    hi = 0.562;
  for (let i = 0; i < 13; i++) {
    const r = (lo + hi) / 2;
    const x = r * a,
      y = r * b,
      z = r * c;
    let d = sqrt((x / 0.278) ** 2 + (y / 0.205) ** 2 + ((z + 0.03) / 0.309) ** 2) - 1;
    for (const [tx, tz] of digits) {
      const f = sqrt(((x - tx) / 0.113) ** 2 + ((y + 0.031) / 0.15) ** 2 + ((z - tz) / 0.17) ** 2) - 1;
      const overlap = Math.max(0.275 - Math.abs(f - d), 0);
      d = Math.min(d, f) - (overlap * overlap) / 1.1;
    }
    if (d > 0) hi = r;
    else lo = r;
  }
  return [a * lo, b * lo, c * lo, ...tone(cream, 0.978 + 0.026 * smooth(c, 0.2, 0.91))];
}

function paw(cat, coat) {
  const shape = surface(56, 34, pawSurface);
  const foot = group(cat, 0, 0, 0, "five");
  fur(foot, shape, coat, 1030, ({ y }) => [0, -0.215, 1, y < -0.117 ? 0.008 : 0.034]);
  const pad = new T.MeshStandardMaterial({ color: 0xec9f98, roughness: 0.49 });
  const center = surface(36, 18, (u, v) => {
    const a = u * TAU,
      b = (v - 0.5) * Math.PI;
    const r = cos(b) * (0.127 + 0.021 * cos(3 * a));
    return [sin(a) * r, -0.184 + 0.045 * sin(b), -0.044 + cos(a) * r];
  });
  mesh(foot, center, pad);
  for (const [x, z] of digits) {
    const bean = oval(foot, pad, x, -0.154, z + 0.018, 0.061, 0.034, 0.077);
    bean.rotation.y = x * 1.14;
    bean.rotation.x = 0.27;
  }
  batch(foot, pad);
  return foot;
}

// Solve a two-link arm towards the carpus. The elbow is guided down and back.
// When the paw reaches forward the shoulder blade can slide along the ribcage,
// but neither the forearm nor the upper arm changes length.
export function solveElbow(shoulder, wrist, elbow, axis, guide) {
  const upper = 0.78,
    lower = 1.077;
  axis.subVectors(wrist, shoulder);
  let distance = axis.length();
  axis.normalize();
  const span = upper + lower - 0.026;
  if (distance > span) {
    shoulder.addScaledVector(axis, distance - span);
    distance = span;
  }
  const along = (upper * upper - lower * lower + distance * distance) / (2 * distance);
  const height = sqrt(Math.max(0, upper * upper - along * along));
  guide.set(-0.997, -0.993, 0.655);
  guide.addScaledVector(axis, -guide.dot(axis)).normalize();
  return elbow.copy(shoulder).addScaledVector(axis, along).addScaledVector(guide, height);
}

function leg(cat, coat, foot, size, kind) {
  foot.scale.setScalar(size);
  const front = kind === "near",
    hip = kind === "hind";
  const material = front ? coat.clone() : coat;
  if (front) {
    material.uniforms = coat.uniforms;
    material.defines = { FORELEG: 1 };
  }
  const bend = sweep(cat, material, {
    length: 1.92,
    density: 850,
    hair: 0.067,
    action: "five",
    seed: front ? 313 : 159,
    radius: (t) =>
      size *
      (0.187 +
        (front ? 0.224 : hip ? 0.296 : 0.16) * (1 - smooth(t, 0.114, hip ? 0.502 : 0.674)) +
        0.012 * bell((t - 0.764) / 0.12)) *
      sqrt(smooth(t, 0, 0.178)) *
      (1 - 0.71 * smooth(t, 0.893, 1)),
    color: (t) => tone(cream, 0.94 + 0.06 * smooth(t, 0.04, 0.56)),
  });
  const wrist = new T.Vector3(),
    shoulder = new T.Vector3(),
    joint = new T.Vector3();
  const axis = new T.Vector3(),
    guide = new T.Vector3();
  const points = Array.from({ length: 9 }, () => new T.Vector3());
  const last = new T.Vector3(Infinity, Infinity, Infinity);
  const lastRoot = new T.Vector3(),
    lastWrist = new T.Vector3();
  return (root, elbow, x, y, z, pitch, yaw, roll, spread = 0) => {
    shoulder.set(...root);
    foot.position.set(x, y, z);
    foot.rotation.set(pitch, yaw, roll, "YXZ");
    foot.scale.x = size * (1 + 0.086 * spread);
    wrist
      .set(0, 0.065 * spread, -0.226 * size)
      .applyQuaternion(foot.quaternion)
      .add(foot.position);
    if (
      last.distanceToSquared(foot.position) < 1e-7 &&
      lastWrist.distanceToSquared(wrist) < 1e-7 &&
      lastRoot.distanceToSquared(shoulder) < 1e-7
    )
      return foot.position;
    last.copy(foot.position);
    lastRoot.copy(shoulder);
    lastWrist.copy(wrist);
    if (front) {
      solveElbow(shoulder, wrist, joint, axis, guide);
      coat.uniforms.elbow.value.copy(joint);
    } else joint.set(...elbow);
    // Round the elbow with a short quadratic fillet. Keep the wrist tangent to
    // the paw so that the toes stay connected even while presenting the pads.
    points[0].copy(shoulder);
    points[1].lerpVectors(shoulder, joint, 0.337);
    points[2].lerpVectors(shoulder, joint, 0.644);
    points[3].lerpVectors(points[2], wrist, 0.157).lerp(joint, 0.54);
    points[4].lerpVectors(joint, wrist, 0.253);
    points[5].lerpVectors(joint, wrist, 0.554);
    points[6].lerpVectors(joint, wrist, 0.83);
    points[7].lerpVectors(points[6], foot.position, 0.42).lerp(wrist, 0.455);
    points[8].copy(foot.position);
    bend(points);
    return foot.position;
  };
}

function tail(cat, coat) {
  const bend = sweep(cat, coat, {
    length: 3.27,
    density: 1300,
    hair: 0.113,
    action: "tail",
    seed: 680,
    radius: (t) =>
      (0.201 + 0.021 * bell((t - 0.39) / 0.32) - 0.05 * smooth(t, 0.68, 0.94)) *
      sqrt(1 - smooth(t, 0.933, 1)),
    color: (t, a) => {
      const rings = 0.081 * sin(t * 39 + 0.418 * sin(3 * a)) + 0.026 * sin(t * 74 + sin(6 * a));
      return tone([0.301, 0.284, 0.281], 0.975 + rings - 0.202 * smooth(t, 0.84, 1));
    },
  });
  const points = Array.from({ length: 8 }, () => new T.Vector3());
  points[0].set(-2.889, 1.13, -0.099);
  points[1].set(-3.287, 0.859, 0.209);
  points[2].set(-3.421, 0.56, 0.853);
  return (t, p) => {
    const tip = 0.116 * sin(t * 1.59) + p.tail * 1.51;
    points[3].set(-3.148, 0.365, 1.426);
    points[4].set(-2.795, 0.518 + 0.076 * p.tail, 1.699);
    points[5].set(-2.418, 0.582 + 0.19 * tip, 1.865);
    points[6].set(-1.996, 0.563 + 0.49 * tip, 1.865 + 0.057 * cos(t * 1.6));
    points[7].set(-1.569 - 0.223 * tip, 0.665 + tip, 1.765 + 0.091 * cos(t * 1.6));
    bend(points);
    coat.uniforms.tailTip.value.copy(points[7]);
  };
}

export function createLimbs(cat, coat) {
  const pawModel = paw(cat, coat);
  function copyPaw() {
    const copy = pawModel.clone();
    cat.add(copy);
    copy.traverse((obj) => {
      if (obj.geometry && !obj.geometry.index) obj.raycast = () => {};
    });
    return copy;
  }
  const near = leg(cat, coat, pawModel, 1, "near"),
    far = leg(cat, coat, copyPaw(), 0.955, "far");
  const hind = leg(cat, coat, copyPaw(), 0.963, "hind"),
    rear = leg(cat, coat, copyPaw(), 0.892, "rear");
  const swish = tail(cat, coat);
  return (t, p) => {
    const { up, reach, wave, stretch, lick, bat } = p;
    const kick = p.dream + 0.14 * stretch;
    // A folded hind leg runs back from the stifle to the hock before the
    // foot comes forwards. Stagger the two ankles rather than stacking them.
    rear([-2.156, 0.58, 0.577], [-2.661, 0.256, 1.232], -1.896, 0.195, 1.858, 0.028, 0.531, 0.032);
    hind(
      [-1.529, 1.012, 1.027],
      [-2.209, 0.367, 1.565],
      -1.183 + 0.137 * kick,
      0.238 + 0.103 * kick,
      1.587,
      -0.079 - 0.349 * kick,
      0.976,
      0.272,
    );
    swish(t, p);
    const farFoot = far(
      [0.861, 0.813 + 0.184 * up, 0.074],
      [1.295 + 0.317 * stretch, 0.243, 0.465],
      2.063 + 0.392 * up + 0.466 * stretch,
      0.192 + 0.218 * p.right,
      0.744 + 0.303 * up + 0.293 * stretch + 0.297 * p.right,
      -0.17 * p.right,
      1.02 - 0.131 * stretch,
      -0.073,
      p.left,
    );
    const paw = near(
      [
        0.47 + 0.236 * stretch - 0.046 * reach,
        1.112 + 0.049 * up - 0.094 * stretch - 0.066 * reach,
        0.755 + 0.021 * reach + 0.072 * p.ball,
      ],
      null,
      1.079 -
        0.727 * reach +
        0.138 * wave +
        0.007 * lick +
        0.478 * stretch -
        0.105 * p.ball +
        0.216 * p.ballX,
      0.203 +
        1.627 * reach +
        0.081 * wave +
        0.573 * lick +
        0.221 * p.left +
        0.814 * p.ball -
        0.288 * bat +
        0.123 * p.ballY -
        0.163 * stretch,
      1.935 -
        0.053 * reach -
        0.267 * lick +
        0.341 * stretch -
        0.336 * (p.left + p.right) -
        0.139 * p.ball -
        0.127 * bat,
      0.107 - 1.57 * reach - 0.736 * lick - 0.261 * p.left + 0.342 * stretch - 0.201 * p.ball + 0.225 * bat,
      0.574 - 0.404 * reach + 0.003 * lick + 0.086 * stretch + 0.131 * wave - 0.36 * p.ball,
      0.034 + 0.141 * wave,
      reach + p.right + bat,
    );
    coat.uniforms.forepaw.value.copy(paw);
    return { paw, farFoot };
  };
}
