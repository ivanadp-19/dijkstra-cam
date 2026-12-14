import * as T from "three";

export const { smoothstep: smooth, lerp, clamp } = T.MathUtils;
export const { sin, cos, exp, sqrt, PI } = Math;
export const TAU = 2 * PI;
export const cream = [1, 0.984, 0.955];
export const bell = (x) => exp(-x * x);
export const tint = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
export const tone = (rgb, k) => [rgb[0] * k, rgb[1] * k, rgb[2] * k];

export function random(seed) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

export function group(parent, x = 0, y = 0, z = 0, action) {
  const child = new T.Group();
  child.position.set(x, y, z);
  if (action) child.userData.action = action;
  parent.add(child);
  return child;
}

export function mesh(parent, geometry, material, x = 0, y = 0, z = 0) {
  if (!material.isMaterial) material = new T.MeshStandardMaterial({ color: material });
  const child = new T.Mesh(geometry, material);
  child.position.set(x, y, z);
  parent.add(child);
  return child;
}

export function oval(parent, material, x, y, z, w, h, d) {
  const obj = mesh(parent, new T.SphereGeometry(1, 24, 14), material, x, y, z);
  obj.scale.set(w, h, d);
  return obj;
}

// A profile through the sculpt's successive sections, with rounded shoulders.
export function profile(sections, t) {
  const f = clamp(t, 0, 1) * (sections.length - 1);
  const i = Math.min(Math.floor(f), sections.length - 2);
  const u = f - i;
  const a = sections[Math.max(0, i - 1)],
    b = sections[i];
  const c = sections[i + 1],
    d = sections[Math.min(i + 2, sections.length - 1)];
  return b.map(
    (v, j) =>
      v +
      0.5 * u * (c[j] - a[j] + u * (2 * a[j] - 5 * v + 4 * c[j] - d[j] + u * (3 * (v - c[j]) + d[j] - a[j]))),
  );
}

// Rows run from the beginning to the end of the surface, columns around it.
// Each sample is [x, y, z, red, green, blue], with display-referred pigments.
export function surface(columns, rows, sample, closed = true) {
  const stride = closed ? columns : columns + 1;
  const count = stride * (rows + 1);
  const positions = new T.BufferAttribute(new Float32Array(3 * count), 3);
  const colors = new T.BufferAttribute(new Float32Array(3 * count), 3);
  const indices = [];
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i < stride; i++) {
      const k = j * stride + i;
      const [x, y, z, r = 1, g = 1, b = 1] = sample(i / columns, j / rows);
      positions.setXYZ(k, x, y, z);
      colors.setXYZ(k, r, g, b);
      if (j < rows && i < columns) {
        const next = j * stride + ((i + 1) % stride);
        indices.push(k, next, k + stride, next, next + stride, k + stride);
      }
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", positions);
  geo.setAttribute("pigment", colors);
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// Tapered whiskers, seams and short curves. They must not intercept a tap.
export function line(parent, material, points, radius, tip = radius, segments = 18) {
  const path = new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p)));
  const geo = new T.TubeGeometry(path, segments, radius, 6, false);
  if (tip !== radius) {
    const p = geo.attributes.position;
    const v = new T.Vector3();
    for (let j = 0; j <= segments; j++) {
      const center = path.getPointAt(j / segments);
      for (let i = 0; i <= 6; i++) {
        const k = j * 7 + i;
        v.fromBufferAttribute(p, k).lerp(center, ((1 - tip / radius) * j) / segments);
        p.setXYZ(k, v.x, v.y, v.z);
      }
    }
  }
  const obj = mesh(parent, geo, material);
  obj.raycast = () => {};
  return obj;
}

// Static details with one material (whiskers, freckles, ear tufts and pads)
// can share a draw call without changing the surrounding articulated groups.
export function batch(parent, material) {
  const parts = parent.children.filter((child) => child.material === material);
  if (parts.length < 2) return;
  const positions = [],
    normals = [],
    indices = [];
  for (const part of parts) {
    part.updateMatrix();
    const geometry = part.geometry.applyMatrix4(part.matrix);
    const { position, normal } = geometry.attributes;
    const start = positions.length / 3;
    positions.push(...position.array);
    normals.push(...normal.array);
    for (const i of geometry.index.array) indices.push(start + i);
    parent.remove(part);
    geometry.dispose();
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new T.Float32BufferAttribute(normals, 3));
  geometry.setIndex(indices);
  const combined = mesh(parent, geometry, material);
  combined.raycast = () => {};
}
