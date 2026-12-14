import * as T from "three";
import {
  bell,
  cos,
  cream,
  group,
  lerp,
  mesh,
  oval,
  profile,
  sin,
  smooth,
  surface,
  TAU,
  tint,
  tone,
} from "./surface.js";
import { fur } from "./coat.js";

// Cross-sections along the spine: centre XYZ, height and depth radii.
// The last sections continue under the jaw, so the chest lifts with the neck.
const sections = [
  [-3.32, 0.88, 0.066, 0.012, 0.014],
  [-3.263, 0.91, 0.052, 0.409, 0.481],
  [-3.016, 0.964, 0.015, 0.783, 0.866],
  [-2.56, 0.965, 0, 0.986, 1.062],
  [-2.003, 1.007, -0.026, 1.044, 1.127],
  [-1.421, 1.043, -0.054, 1.097, 1.152],
  [-0.873, 1.021, -0.085, 1.057, 1.129],
  [-0.366, 0.94, -0.058, 0.936, 1.029],
  [0.076, 0.905, -0.016, 0.904, 1.02],
  [0.463, 0.862, 0.042, 0.903, 1.007],
  [0.83, 0.834, 0.09, 0.863, 0.943],
  [1.09, 0.831, 0.153, 0.788, 0.814],
  [1.328, 0.825, 0.22, 0.689, 0.714],
  [1.533, 0.832, 0.329, 0.537, 0.548],
  [1.713, 0.84, 0.408, 0.315, 0.344],
  [1.779, 0.878, 0.486, 0.011, 0.013],
];

// Angle is measured from the spine towards +Z (the flank seen in the video).
// Keep the back and the entire far side white, including when viewed from behind.
export function flank(x, angle) {
  if (angle <= 0 || angle >= Math.PI) return cream;
  const a = x + 1.54,
    b = angle - 0.825 - 0.133 * a;
  const edge = 0.047 * sin(x * 27 + angle * 18) + 0.044 * sin(x * 18 - angle * 21);
  const r = (a / 0.637) ** 2 + (b / 0.433) ** 2 + edge;
  if (r >= 1.146) return cream;
  const phase = angle * 24 - 6 * a + 1.3 * sin(a * 6 + angle * 2.1);
  const stripe = 1 + 0.119 * sin(phase) + 0.058 * sin(phase * 2.16) + 0.063 * sin(37 * a + angle * 31);
  const gray = tone([0.304, 0.289, 0.284], stripe + 0.23 * smooth(r, 0.56, 1.14));
  return tint(gray, cream, smooth(r, 0.811, 1.146));
}

function crossSection(u, v) {
  const a = TAU * u;
  const [x, y0, z0, h, d] = profile(sections, v);
  let y = y0 + h * cos(a);
  let z = z0 + d * sin(a);
  // Fold the thigh into the hip and give the near shoulder a rounded crest.
  const thigh = bell((x + 2.074 - 0.084 * y) / 0.726) * bell((y - 0.767) / 0.552);
  const shoulder = bell((x - 0.197 - 0.174 * y) / 0.411) * bell((y - 1.012) / 0.551);
  z += sin(a) * (0.359 * thigh + 0.117 * shoulder);
  y = Math.max(0.002, y + 0.047 * thigh);
  const groove = bell((x + 1.343 - 0.044 * y) / 0.203) * bell((y - 0.743) / 0.48);
  const occlusion = 1 - 0.144 * groove - 0.117 * smooth(x, 0.671, 1.456);
  return [x, y, z, ...tone(flank(x, a), occlusion)];
}

function torso(cat, material) {
  const geo = surface(108, 104, crossSection);
  const body = fur(cat, geo, material, 1060, ({ x, y, z }) => {
    const chest = smooth(x, -0.47, 1.2);
    const downward = lerp(0.46, 0.88, chest);
    return [
      -1 + 0.37 * chest,
      -downward - 0.23 * bell((x + 2.42) / 0.52),
      0.31 * z,
      0.099 - 0.018 * chest + 0.015 * bell((x + 1.91) / 0.86),
    ];
  });
  body.name = "Dijkstra • coat";
}

// Sample the same moving neck sections as the body. A free-standing torus
// leaves a gap under the chin when the cat sits up or rolls onto its cheek.
function collar(cat, material) {
  const strap = surface(88, 12, (u, v) => {
    const a = u * TAU;
    const at = 0.755 - 0.069 * cos(a) - 0.037 * sin(a) + 0.051 * (v - 0.5);
    const [x, y, z] = crossSection(u, at);
    const relief = 0.046 + 0.014 * sin(v * Math.PI);
    const rgb = tint(
      [0.146, 0.136, 0.167],
      [0.377, 0.31, 0.263],
      0.613 * bell((Math.min(v, 1 - v) - 0.091) / 0.046),
    );
    return [x, y + relief * cos(a), z + relief * sin(a), ...rgb];
  });
  mesh(cat, strap, material);
  const tag = group(cat, 0, 0, 0, "music");
  const leather = new T.MeshStandardMaterial({ color: 0x211e27, roughness: 0.62 });
  const brass = new T.MeshStandardMaterial({ color: 0xdbc1a1, roughness: 0.376, metalness: 0.295 });
  oval(tag, leather, -0.154, 0, 0, 0.176, 0.117, 0.044);
  oval(tag, brass, -0.251, 0, 0.038, 0.052, 0.052, 0.016);
  oval(tag, leather, 0, 0, 0, 0.218, 0.218, 0.066);
  mesh(tag, new T.TorusGeometry(0.154, 0.015, 8, 46), 0x413a3d, 0, 0, 0.05);
  oval(tag, 0xf3e9d7, 0, 0, 0.045, 0.148, 0.148, 0.037);
  return (t, p) => {
    tag.position.set(1.039 + 0.056 * p.up, 0.647 + 0.321 * p.up + 0.144 * p.nod, 1.066);
    tag.rotation.set(
      -0.155 + 0.057 * p.dance,
      0.248,
      -0.103 + 0.086 * p.dance * sin(t * 7) + 0.058 * p.reach,
    );
  };
}

export function createBody(cat, coat) {
  const material = coat.clone();
  material.defines = { TORSO: 1 };
  material.uniforms = { ...coat.uniforms, lift: { value: 0 }, inhale: { value: 0 } };
  torso(cat, material);
  const necklace = collar(cat, material);
  return (t, p) => {
    material.uniforms.lift.value = p.up + 0.51 * p.nod;
    material.uniforms.inhale.value = 0.034 * sin(t * 1.65) + 0.072 * p.stretch + 0.014 * p.love * sin(t * 12);
    necklace(t, p);
  };
}
