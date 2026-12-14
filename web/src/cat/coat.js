import * as T from "three";
import { mesh, random, sin, cos } from "./surface.js";

// Soft frontal fill, a warm backlight on the flyaways, and contact shading.
// All hairs use the underlying skin normal, so the coat reads as one surface.
// Keeping lighting per vertex avoids a second render of the fur into a shadow map.
export function coatMaterial() {
  return new T.ShaderMaterial({
    side: T.DoubleSide,
    uniforms: {
      headCenter: { value: new T.Vector3() },
      elbow: { value: new T.Vector3() },
      tailTip: { value: new T.Vector3() },
      forepaw: { value: new T.Vector3() },
    },
    vertexShader: `
      attribute vec3 pigment;
      uniform vec3 headCenter;
      uniform vec3 forepaw, elbow, tailTip;
      #ifdef TORSO
        uniform float lift;
        uniform float inhale;
      #endif
      varying vec3 shade;
      void main() {
        vec3 world = (modelMatrix * vec4(position, 1.)).xyz;
        #ifdef TORSO
          float shoulder = smoothstep(-.78,1.82,world.x);
          float neck = smoothstep(.78,1.78,world.x);
          world.y += lift * shoulder * (.13 + .5 * smoothstep(.0,1.28,world.y) + .31*neck);
          world.y += inhale * smoothstep(.11,1.96,world.y)*(1.-shoulder);
          world.z += .41 * inhale * world.z;
        #endif
        vec3 n = normalize(mat3(modelMatrix) * normal);
        #ifdef FORELEG
          // Ease the upper arm's normal into the ribcage at the shoulder.
          float vy = (world.y - .948) / .971;
          float depth = .032+1.015*sqrt(max(0.,1.-vy*vy));
          float join = (1.-smoothstep(-.066,.326,world.z-depth))
                        * smoothstep(.378,.988,world.y) * (1.-smoothstep(.55,.97,world.x));
          n = normalize(mix(n,normalize(vec3(.046,vy,depth)),.867*join));
        #endif
        vec3 view = normalize(cameraPosition - world);
        float lit = smoothstep(-.65, .94, dot(n, normalize(vec3(-.58, .87, .59))));
        float sky = n.y * .5 + .5;
        float edge = pow(1. - clamp(dot(view, n), 0., 1.), 3.);
        float rim = max(0., dot(n, normalize(vec3(.84, .63, -.36))));
        vec3 light = vec3(.545, .507, .562) + sky * vec3(.14, .178, .211)
                    + lit * vec3(.263, .244, .18);
        light += rim * vec3(.15, .086, .014);
        float ao = .702 + .298 * smoothstep(-.04, .444, world.y);
        vec3 h = headCenter - world;
        vec3 p = forepaw - world;
        ao *= 1. - .32 * smoothstep(-.1, .73, dot(n,h)) * (1.-smoothstep(.8, 1.64, length(h)));
        ao *= 1. - .24 * smoothstep(.0, .3, dot(n,p)) * (1.-smoothstep(.25, .78, length(p)));
        // The chest and tummy sit behind the legs, tail and chin.
        vec3 body = (vec3(-.9, .96, .03) - world) / vec3(2.34, 1., 1.1);
        ao *= 1. - .28 * smoothstep(.0,.68,dot(n,body)) * (1.-smoothstep(.94,1.44,length(body)));
        #ifdef TORSO
          vec3 e = elbow - world;
          vec3 tip = tailTip - world;
          ao *= 1. - .23 * (1.-smoothstep(.233,.796,length(e))) * (1.-smoothstep(.49,1.07,world.y));
          ao *= 1. - .23 * (1.-smoothstep(.138,.618,length(tip)));
          ao *= 1. - .19 * (1.-smoothstep(.66, 1.21, length(h)));
        #endif
        #ifdef FORELEG
          ao = mix(ao,.982,join);
        #endif
        shade = pigment * light * ao;
        shade += edge * (vec3(.07,.078,.11) + rim * vec3(.38,.27,.11)) * ao;
        gl_Position = projectionMatrix * viewMatrix * vec4(world,1.);
      }`,
    fragmentShader: `
      varying vec3 shade;
      void main() {
        gl_FragColor = vec4(shade, 1.);
      }`,
  });
}

// Sample by triangle area, then comb each lock along the local tangent plane.
// A fixed seed keeps markings, highlights and loose hairs stable between frames.
export function fur(parent, geo, material, density, comb, seed = 91) {
  const skin = mesh(parent, geo, material);
  const { position, normal, pigment } = geo.attributes;
  const index = geo.index.array;
  const rand = random(seed);
  const a = new T.Vector3(),
    b = new T.Vector3(),
    c = new T.Vector3();
  const ab = new T.Vector3(),
    ac = new T.Vector3();
  const root = new T.Vector3(),
    n = new T.Vector3(),
    rgb = new T.Vector3();
  const direction = new T.Vector3(),
    side = new T.Vector3(),
    tmp = new T.Vector3();
  // Count roots up front to avoid growing three large JS arrays on mobile.
  const counts = new Uint16Array(index.length / 3);
  let capacity = 0;
  for (let i = 0; i < index.length; i += 3) {
    a.fromBufferAttribute(position, index[i]);
    b.fromBufferAttribute(position, index[i + 1]);
    c.fromBufferAttribute(position, index[i + 2]);
    const area = ab.subVectors(b, a).cross(ac.subVectors(c, a)).length() * 0.5;
    counts[i / 3] = Math.floor(area * density + rand());
    capacity += counts[i / 3] * 9;
  }
  const xyz = new Float32Array(capacity),
    normals = new Float32Array(capacity),
    colors = new Float32Array(capacity);
  let offset = 0;
  for (let i = 0; i < index.length; i += 3) {
    const ia = index[i],
      ib = index[i + 1],
      ic = index[i + 2];
    a.fromBufferAttribute(position, ia);
    b.fromBufferAttribute(position, ib);
    c.fromBufferAttribute(position, ic);
    const count = counts[i / 3];
    for (let j = 0; j < count; j++) {
      const u = Math.sqrt(rand()),
        v = rand();
      const wa = 1 - u,
        wb = u * (1 - v),
        wc = u * v;
      root.copy(a).multiplyScalar(wa).addScaledVector(b, wb).addScaledVector(c, wc);
      n.fromBufferAttribute(normal, ia)
        .multiplyScalar(wa)
        .addScaledVector(tmp.fromBufferAttribute(normal, ib), wb)
        .addScaledVector(tmp.fromBufferAttribute(normal, ic), wc)
        .normalize();
      const [dx, dy, dz, length] = comb(root, n);
      if (length <= 0) continue;
      rgb
        .fromBufferAttribute(pigment, ia)
        .multiplyScalar(wa)
        .addScaledVector(tmp.fromBufferAttribute(pigment, ib), wb)
        .addScaledVector(tmp.fromBufferAttribute(pigment, ic), wc);
      const stray = rand() < 0.035;
      const len = length * (0.59 + 0.68 * rand()) * (stray ? 1.43 : 1);
      const jitter = stray ? 0.69 : 0.28;
      direction.set(dx + jitter * (rand() - 0.5), dy + jitter * (rand() - 0.5), dz + jitter * (rand() - 0.5));
      direction.addScaledVector(n, -direction.dot(n)).normalize();
      side.crossVectors(n, direction).normalize();
      // A few fibres face across the flow to soften the silhouette at grazing angles.
      const turn = rand() * 1.95 - 0.975;
      side.multiplyScalar(cos(turn)).addScaledVector(n, sin(turn));
      const width = (0.004 + rand() * 0.009) * (stray ? 0.49 : 1);
      const lift = (0.16 + 0.44 * rand()) * len;
      const variation = 0.946 + 0.092 * rand();
      n.addScaledVector(side, 0.178 * (rand() - 0.5)).normalize();
      for (let k = -1; k <= 1; k++) {
        tmp.copy(root);
        if (k) tmp.addScaledVector(side, k * width).addScaledVector(n, 0.002);
        else tmp.addScaledVector(direction, len).addScaledVector(n, lift);
        tmp.toArray(xyz, offset);
        n.toArray(normals, offset);
        const f = variation * (k ? 0.974 : 1.066);
        colors[offset++] = rgb.x * f;
        colors[offset++] = rgb.y * f;
        colors[offset++] = rgb.z * f;
      }
    }
  }
  const hairs = new T.BufferGeometry();
  hairs.setAttribute("position", new T.BufferAttribute(xyz.subarray(0, offset), 3));
  hairs.setAttribute("normal", new T.BufferAttribute(normals.subarray(0, offset), 3));
  hairs.setAttribute("pigment", new T.BufferAttribute(colors.subarray(0, offset), 3));
  const tufts = mesh(skin, hairs, material);
  tufts.raycast = () => {};
  return skin;
}
