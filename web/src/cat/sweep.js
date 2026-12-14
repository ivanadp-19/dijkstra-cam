import * as T from "three";
import { clamp, cos, sin, surface, TAU } from "./surface.js";
import { fur } from "./coat.js";

// Bend the skin and the hairs with the same moving frame. A parallel-transport
// frame keeps the wrist from flipping at the top of a wave. Updating the actual
// surface (rather than just its shader) keeps raycasts on the moving paw.
const STEPS = 24;

function bind(geo, length) {
  const { position, normal } = geo.attributes;
  const rest = position.array.slice(),
    restNormal = normal.array.slice();
  const first = new Uint8Array(position.count),
    weights = new Float32Array(position.count);
  for (let k = 0; k < position.count; k++) {
    const f = clamp(rest[3 * k + 2] / length, 0, 1) * STEPS;
    first[k] = Math.min(STEPS - 1, Math.floor(f));
    weights[k] = f - first[k];
  }
  position.setUsage(T.DynamicDrawUsage);
  normal.setUsage(T.DynamicDrawUsage);
  return (frames) => {
    const a = position.array,
      n = normal.array;
    for (let k = 0; k < first.length; k++) {
      const i = k * 3,
        j = first[k],
        f = weights[k];
      const m = frames[j].elements,
        b = frames[j + 1].elements;
      const x = rest[i],
        y = rest[i + 1];
      const nx = restNormal[i],
        ny = restNormal[i + 1],
        nz = restNormal[i + 2];
      for (let d = 0; d < 3; d++) {
        const u = m[d] + (b[d] - m[d]) * f;
        const v = m[d + 4] + (b[d + 4] - m[d + 4]) * f;
        const w = m[d + 8] + (b[d + 8] - m[d + 8]) * f;
        a[i + d] = m[d + 12] + (b[d + 12] - m[d + 12]) * f + x * u + y * v;
        n[i + d] = nx * u + ny * v + nz * w;
      }
    }
    position.needsUpdate = normal.needsUpdate = true;
  };
}

export function sweep(parent, coat, { length, radius, color, density, hair, action, seed }) {
  const geo = surface(26, 48, (u, v) => {
    const angle = TAU * u,
      r = radius(v);
    return [cos(angle) * r, sin(angle) * r, v * length, ...color(v, angle)];
  });
  const skin = fur(parent, geo, coat, density, () => [0, 0, 1, hair], seed);
  skin.userData.action = action;
  const [locks] = skin.children;
  const bend = bind(geo, length),
    comb = bind(locks.geometry, length);
  const frames = Array.from({ length: STEPS + 1 }, () => new T.Matrix4());
  const path = new T.CatmullRomCurve3([], false, "catmullrom", 0.45);
  const center = new T.Vector3(),
    axis = new T.Vector3();
  const across = new T.Vector3(),
    up = new T.Vector3();
  const previous = new T.Vector3(),
    turn = new T.Quaternion();
  // Give this small bounded rig a conservative bound instead of traversing
  // the full hair buffer for culling after each movement.
  geo.boundingSphere = new T.Sphere(new T.Vector3(), 5);
  locks.frustumCulled = false;
  return (points) => {
    path.points = points;
    for (let k = 0; k <= STEPS; k++) {
      path.getPoint(k / STEPS, center);
      path.getTangent(k / STEPS, axis);
      if (k === 0) across.set(0, 1, 0).cross(axis).normalize();
      else across.applyQuaternion(turn.setFromUnitVectors(previous, axis));
      up.crossVectors(axis, across);
      frames[k].makeBasis(across, up, axis).setPosition(center);
      previous.copy(axis);
    }
    bend(frames);
    comb(frames);
  };
}
