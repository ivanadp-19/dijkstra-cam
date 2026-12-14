import * as T from "three";
import {
  batch,
  bell,
  clamp,
  cos,
  cream,
  group,
  lerp,
  line,
  mesh,
  oval,
  profile,
  sin,
  smooth,
  sqrt,
  surface,
  TAU,
  tint,
  tone,
} from "./surface.js";
import { fur } from "./coat.js";

const abs = Math.abs;

// One continuous forehead, nasal bridge, muzzle, cheek and chin surface.
// The same depth function seats the animated eyelids and whisker follicles.
function shape(y) {
  const r = sqrt(Math.max(0.00001, 1 - ((y - 0.045) / 0.897) ** 2));
  return [r * (1.028 + 0.025 * bell((y + 0.23) / 0.21) - 0.064 * smooth(-y, 0.29, 0.78)), r * 0.83];
}

function front(x, y) {
  const d = abs(x);
  const cheek = 0.063 * bell((d - 0.66) / 0.24) * bell((y + 0.18) / 0.205);
  const socket = 0.043 * bell((d - 0.434) / 0.235) * bell((y - 0.086) / 0.18);
  const bridge = 0.15 * bell(x / 0.174) * bell((y + 0.136) / 0.321);
  const muzzle = 0.289 * bell((d - 0.164) / 0.272) * bell((y + 0.365) / 0.252);
  const chin = 0.205 * bell(x / 0.362) * bell((y + 0.604) / 0.193);
  return cheek - socket + bridge + muzzle + chin;
}

function depth(x, y) {
  const [w, h] = shape(y);
  const c = sqrt(Math.max(0, 1 - (x / w) ** 2));
  return h * c + smooth(c, 0.02, 0.62) * front(x, y);
}

// Dijkstra's tabby markings sit around the roots of the ears. They taper
// into a fine part on the forehead, with white fur behind both patches.
export function crown(x, y, z) {
  const part = x + 0.029 - 0.055 * z + 0.009 * sin(14 * z) + 0.008 * sin(37 * z);
  const d = abs(part);
  const edge = 0.019 * sin(35 * x + 13 * z) + 0.012 * sin(69 * x - 9 * z);
  const brow =
    0.451 -
    0.184 * d -
    0.164 * smooth(d, 0.492, 0.946) +
    0.065 * bell(part / 0.273) -
    0.048 * x +
    0.031 * sin(9 * x);
  const nape = -0.361 - 0.081 * x + 0.199 * bell(part / 0.225) + 0.348 * smooth(d, 0.641, 1.055);
  const front = smooth(y - brow + edge, -0.039, 0.051);
  const back = smooth(z - nape + edge, -0.048, 0.046);
  const gap = 0.017 + 0.152 * smooth(z, 0.534, 0.872) + 0.091 * smooth(-z, 0.017, 0.29);
  const divide = smooth(d - gap, -0.027, 0.034);
  const frost = 0.43 + 0.52 * smooth(abs(z - 0.18), 0.13, 0.435);
  const amount = front * back * (1 - frost * (1 - divide));
  // Narrow charcoal streaks fan out from a warmer ash-grey ground.
  const curl = d + 0.111 * z + 0.038 * sin(6 * z - 4 * d) + 0.014 * sin(z * 13 + x * 5);
  const streak =
    bell((curl - 0.146) / 0.036) +
    0.88 * bell((curl - 0.37) / 0.033) +
    0.76 * bell((curl - 0.564) / 0.039) +
    0.6 * bell((curl - 0.758) / 0.034);
  const shade = 0.959 - 0.282 * streak + 0.053 * sin(29 * d + 17 * z) + 0.039 * cos(x * 56 - z * 7);
  const ash = tint([0.363, 0.342, 0.324], [0.471, 0.439, 0.393], smooth(y, 0.418, 0.978));
  return tint(cream, tone(ash, shade), amount);
}

function mask(x, y, z) {
  const d = abs(x);
  const blush = bell((d - 0.42) / 0.235) * bell((y - 0.09) / 0.183) * smooth(z, 0.34, 0.6);
  const lip = bell((d - 0.23) / 0.27) * bell((y + 0.38) / 0.163) * smooth(z, 0.8, 1);
  return tint(crown(x, y, z), [0.76, 0.568, 0.538], 0.19 * blush + 0.134 * lip);
}

const LIP_ANGLE = TAU / 18;
const lipY = (t) => -0.396 - 0.046 * sin(Math.min(1, abs(t)) * Math.PI * 0.836);

function headPoint(a, y) {
  const [width, height] = shape(y);
  const x = width * sin(a),
    z = height * cos(a) + smooth(cos(a), 0.02, 0.62) * front(x, y);
  return [x, y, z, ...mask(x, y, z)];
}

// Two matching rings meet at the lip line. The lower ring rolls down and
// back, taking the chin and its hair with it. The sides remain joined.
function jawOffset(x, y, z) {
  const chin = smooth(-y, 0.465, 0.857);
  const width = shape(y)[0] * sin(LIP_ANGLE) + 0.488 * chin;
  const lateral = Math.max(0, 1 - (x / width) ** 2) ** 0.563;
  const opening = lateral * smooth(z, -0.152, 0.377);
  // Counteract the upper lip's double curve at the bottom of the gape.
  const round = 0.041 * bell(x / 0.066) * (1 - chin);
  return [-(0.43 + round - 0.249 * chin) * opening, -(0.279 - 0.037 * chin) * opening];
}

function movableChin(geo) {
  const pos = geo.attributes.position;
  const rest = pos.array.slice();
  const delta = new Float32Array(rest.length);
  for (let j = 0; j < rest.length; j += 3) {
    const [dy, dz] = jawOffset(rest[j], rest[j + 1], rest[j + 2]);
    delta[j + 1] = dy;
    delta[j + 2] = dz;
  }
  return (amount) => {
    for (let j = 0; j < rest.length; j++) pos.array[j] = rest[j] + amount * delta[j];
    pos.needsUpdate = true;
  };
}

function skull(head, coat) {
  function comb({ x, y, z }) {
    const d = abs(x);
    const eyes = smooth(Math.hypot((d - 0.44) / 0.336, (y - 0.076) / 0.29), 0.86, 1.25);
    const mouth = smooth(d, 0.275, 0.488) * smooth(-y, 0.05, 0.34);
    const len = lerp(0.015, 0.073, smooth(d, 0.34, 0.88)) + 0.026 * smooth(y, 0.42, 0.93);
    const visible = z < 0.4 ? 1 : Math.min(eyes, Math.max(mouth, smooth(y, -0.45, 0.05)));
    const part = smooth(y, 0.21, 0.61);
    return [x * (1.3 - 0.71 * part), y * 0.83 - 0.143, -0.51 - 0.58 * part, len * visible];
  }
  const upper = surface(144, 68, (u, v) => {
    const a = (u - 0.5) * TAU;
    return headPoint(a, lerp(lipY(a / LIP_ANGLE), 0.942, sin((v * Math.PI) / 2)));
  });
  const lower = surface(144, 24, (u, v) => {
    const a = (u - 0.5) * TAU;
    return headPoint(a, lerp(-0.852, lipY(a / LIP_ANGLE), 1 - cos((v * Math.PI) / 2)));
  });
  // Match the two rings' normals at rest so the seam disappears on the cheeks.
  const n0 = upper.attributes.normal,
    n1 = lower.attributes.normal;
  const n = new T.Vector3(),
    m = new T.Vector3();
  for (let i = 0; i < 144; i++) {
    const j = n1.count - 144 + i;
    n.fromBufferAttribute(n0, i).add(m.fromBufferAttribute(n1, j)).normalize();
    n0.setXYZ(i, n.x, n.y, n.z);
    n1.setXYZ(j, n.x, n.y, n.z);
  }
  fur(head, upper, coat, 1930, comb);
  const chin = fur(head, lower, coat, 1410, comb);
  const deform = movableChin(lower),
    combChin = movableChin(chin.children[0].geometry);
  const throat = surface(
    16,
    12,
    (u, v) => {
      const t = 2 * u - 1;
      const [x, y, z] = headPoint(t * LIP_ANGLE, lipY(t));
      return [x, y, z, ...tint([0.157, 0.039, 0.085], [0.491, 0.19, 0.248], abs(t) * 0.28 + v ** 6 * 0.66)];
    },
    false,
  );
  const interior = new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide });
  const colors = throat.attributes.pigment;
  const color = new T.Color();
  for (let i = 0; i < colors.count; i++) {
    color.fromBufferAttribute(colors, i).convertSRGBToLinear();
    colors.setXYZ(i, color.r, color.g, color.b);
  }
  throat.setAttribute("color", colors);
  const cavity = mesh(head, throat, interior);
  const inside = throat.attributes.position;
  const teeth = group(head);
  for (const s of [-1, 1]) {
    const [x, y, z] = headPoint(s * LIP_ANGLE * 0.56, lipY(0.56));
    const fang = mesh(teeth, new T.ConeGeometry(0.029, 0.078, 12), 0xfff9ea, x, y - 0.024, z - 0.021);
    fang.rotation.set(0.34, 0, Math.PI);
  }
  const tongueGeo = surface(32, 26, (u, v) => {
    const a = TAU * u;
    const r = sqrt(Math.max(0, 1 - (v * 2 - 1) ** 2));
    const x = 0.184 * r * sin(a);
    const y =
      -0.495 + 0.116 * v + 0.061 * cos(a) * r - 0.016 * bell(x / 0.024) * r + 0.093 * bell((v - 0.79) / 0.22);
    const z = -0.339 + 0.441 * v;
    return [x, y, z, ...tint([0.608, 0.147, 0.212], [1, 0.499, 0.504], smooth(v, 0.13, 0.793))];
  });
  const tongue = mesh(head, tongueGeo, coat);
  let previous = -1;
  return (amount) => {
    if (abs(amount - previous) < 0.0002) return;
    previous = amount;
    deform(amount);
    combChin(amount);
    cavity.visible = amount > 0.008;
    tongue.visible = amount > 0.08;
    teeth.visible = amount > 0.134;
    teeth.scale.y = Math.min(1, amount * 2.85);
    teeth.position.y = -0.453 * (1 - teeth.scale.y);
    tongue.position.set(0, -0.423, 1.047 - 0.255 * amount);
    tongue.scale.set(0.944 + 0.056 * amount, amount, 0.74 + 0.26 * amount);
    if (!cavity.visible) return;
    for (let i = 0; i <= 16; i++) {
      const t = i / 8 - 1;
      const [x, y, z] = headPoint(t * LIP_ANGLE, lipY(t));
      const [dy, dz] = jawOffset(x, y, z);
      for (let j = 0; j <= 12; j++) {
        const v = j / 12;
        const recess = 0.244 * (1 - t * t) * sin(Math.PI * v);
        inside.setXYZ(j * 17 + i, x, y + amount * dy * v, z + amount * (dz * v - recess));
      }
    }
    inside.needsUpdate = true;
    throat.computeBoundingSphere();
  };
}

function ear(head, coat, s) {
  const base = group(head, s * 0.688, 0.482, -0.065, "listen");
  const sections = [
    [-0.25, -0.033, 0.515, 0.306],
    [0.022, 0, 0.456, 0.237],
    [0.256, 0.018, 0.357, 0.188],
    [0.47, 0.056, 0.265, 0.147],
    [0.661, 0.092, 0.17, 0.098],
    [0.76, 0.095, 0.104, 0.071],
    [0.799, 0.087, 0.056, 0.046],
    [0.81, 0.085, 0.003, 0.003],
  ];
  const earGeo = surface(64, 40, (u, v) => {
    const [y, offset, w, h] = profile(sections, v);
    const a = u * TAU;
    const inside = smooth(cos(a), 0.37, 0.87) * (1 - smooth(v, 0.65, 0.92));
    const x = offset * s + w * sin(a);
    const z = h * cos(a) - 0.187 * inside * (1 - v) + 0.05 * v;
    const light = smooth(y + 0.075 * s * sin(a) + 0.016 * cos(24 * x), 0.07, 0.485);
    const rim = tint([0.397, 0.373, 0.343], cream, light);
    const pink = tint([0.653, 0.38, 0.323], [1, 0.842, 0.761], smooth(v, 0.12, 0.59));
    const rgb = tint(
      rim,
      pink,
      smooth(cos(a), 0.48, 0.685) * smooth(v, 0.076, 0.23) * (1 - smooth(v, 0.697, 0.804)),
    );
    return [x, y, z, ...rgb];
  });
  fur(
    base,
    earGeo,
    coat,
    1620,
    ({ x, y, z }, n) => [-0.21 * x, 0.8, 0.16, n.z > 0.45 && y > 0.07 && abs(x) < 0.2 ? 0 : 0.053],
    s + 86,
  );
  const hair = new T.MeshBasicMaterial({ color: 0xffe5c8, transparent: true, opacity: 0.57 });
  for (let i = 0; i < 9; i++) {
    const k = i / 9;
    line(
      base,
      hair,
      [
        [-s * (0.27 - 0.12 * k), 0.08 + 0.29 * k, 0.148 - 0.049 * k],
        [-s * (0.17 - 0.11 * k), 0.155 + 0.3 * k, 0.178 - 0.068 * k],
        [s * (-0.045 + 0.062 * sin(i * 4)), 0.191 + 0.32 * k + 0.07 * cos(i * 4), 0.151 - 0.035 * k],
      ],
      0.0045,
      0.00045,
      7,
    );
  }
  batch(base, hair);
  return base;
}

// Iris coordinates stay fixed as the lids move. The catchlights and dark
// limbal ring are drawn in the same pass as the radial honey/olive fibres.
function eye(head, s) {
  const shader = new T.ShaderMaterial({
    uniforms: { gaze: { value: new T.Vector2() }, open: { value: 1 } },
    side: T.DoubleSide,
    vertexShader: `
      attribute vec2 iris;
      attribute vec2 lid;
      varying vec2 vIris, vLid;
      void main(){
        vIris=iris;
        vLid=lid;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: `
      uniform float open;
      uniform vec2 gaze;
      varying vec2 vIris, vLid;
      void main(){
        vec2 uv=vIris-gaze;
        float radius=length(uv);
        float a=atan(uv.y,uv.x);
        float fibre=sin(a*87.+sin(a*21.)*2.+radius*4.)*.033+sin(a*137.-radius*9.)*.024;
        vec3 hue=mix(vec3(.815,.612,.25),vec3(.557,.535,.292),smoothstep(.44,.89,radius));
        hue+=vec3(.142,.166,.10)*(-uv.y+.17)+fibre;
        hue=mix(hue,vec3(.137,.093,.081),smoothstep(.844,1.042,radius));
        float pupil=length(uv*vec2(1.92,1.23));
        vec3 dark=mix(vec3(.087,.063,.08),vec3(.177,.166,.211),smoothstep(.05,.6,uv.y));
        vec3 eye=mix(dark,hue,smoothstep(.967,1.026,pupil));
        eye*=1.-.36*smoothstep(.48,.95,vLid.y);
        vec2 reflection=(uv+vec2(.03,-.38))*vec2(.79,1.75);
        eye+=vec3(.092,.134,.19)*(1.-smoothstep(.29,.86,length(reflection)));
        float glint=1.-smoothstep(.117,.156,length(uv-vec2(-.222,.319)));
        glint+=.77*(1.-smoothstep(.049,.078,length(uv-vec2(-.02,.206))));
        glint+=.49*(1.-smoothstep(.03,.085,length(uv-vec2(.288,-.413))));
        eye=mix(eye,vec3(1.,1.,.977),glint);
        float edge=min(vLid.y*.97,(1.-vLid.y)*.59);
        float opening=smoothstep(.022,.069,edge*open*(1.-.51*abs(vLid.x)));
        vec3 liner=mix(vec3(.20,.126,.113),vec3(.101,.066,.076),smoothstep(-.75,.41,vLid.x));
        gl_FragColor=vec4(mix(liner,eye,opening),1.);
      }`,
  });
  const cols = 44,
    rows = 12;
  const geo = surface(cols, rows, () => [0, 0, 0], false);
  const pos = geo.attributes.position;
  const iris = new T.BufferAttribute(new Float32Array(pos.count * 2), 2);
  const lid = new T.BufferAttribute(new Float32Array(pos.count * 2), 2);
  geo.setAttribute("iris", iris);
  geo.setAttribute("lid", lid);
  const obj = mesh(head, geo, shader);
  obj.userData.action = "wink";
  let prev = -1;
  return (open, gazeX, gazeY) => {
    shader.uniforms.gaze.value.set(gazeX * 0.156 - s * 0.041, gazeY * 0.132);
    if (Math.abs(prev - open) < 0.0003) return;
    prev = open;
    shader.uniforms.open.value = open;
    for (let i = 0; i <= cols; i++) {
      const t = (i / cols) * 2 - 1;
      const x = s * (0.448 + 0.241 * t);
      const bulge = Math.pow(Math.max(0, 1 - t * t), 0.76);
      const mid = 0.064 + 0.039 * t - 0.071 * (1 - open) * bulge;
      const top = mid + (0.021 + 0.154 * open) * bulge;
      const bottom = mid - (0.016 + 0.123 * open) * bulge;
      for (let j = 0; j <= rows; j++) {
        const k = j * (cols + 1) + i,
          v = j / rows;
        const y = lerp(bottom, top, v);
        const z = depth(x, y) + 0.012 + bulge * (0.013 + 0.097 * open * (4 * v * (1 - v)));
        pos.setXYZ(k, x, y, z);
        iris.setXY(k, s * t * 1.198, (y - 0.078) / 0.2);
        lid.setXY(k, t, v);
      }
    }
    pos.needsUpdate = iris.needsUpdate = lid.needsUpdate = true;
    geo.computeBoundingSphere();
  };
}

function muzzle(head, coat) {
  const nose = group(head, 0, -0.239, depth(0, -0.239) + 0.011, "nose");
  const geo = surface(48, 24, (u, v) => {
    const [y, r, d] = profile(
      [
        [-0.109, 0.004, 0.005],
        [-0.087, 0.051, 0.041],
        [-0.022, 0.115, 0.057],
        [0.028, 0.144, 0.059],
        [0.065, 0.113, 0.039],
        [0.079, 0.048, 0.01],
        [0.079, 0.002, 0.002],
      ],
      v,
    );
    return [
      r * sin(u * TAU),
      y,
      d * cos(u * TAU) - 0.024 * sin(u * TAU) ** 2,
      ...tint([0.722, 0.351, 0.362], [1, 0.686, 0.666], smooth(v, 0.22, 0.81)),
    ];
  });
  mesh(nose, geo, coat);
  // A larger invisible touch target helps on small screens.
  const hit = new T.MeshBasicMaterial({ visible: false });
  oval(nose, hit, 0, 0, 0, 0.197, 0.157, 0.108);
  const mouthColor = 0x794046;
  line(
    head,
    mouthColor,
    [
      [0, -0.315, depth(0, -0.315) + 0.019],
      [0, -0.382, depth(0, -0.382) + 0.015],
      [0, -0.401, depth(0, -0.401) + 0.011],
    ],
    0.008,
    0.013,
  );
  const whiskerMat = new T.MeshBasicMaterial({ color: 0xfff2dd, transparent: true, opacity: 0.78 });
  const freckles = new T.MeshBasicMaterial({ color: 0x996c5a, transparent: true, opacity: 0.45 });
  for (const s of [-1, 1]) {
    line(
      nose,
      0x9a5351,
      [
        [s * 0.126, 0.018, 0.013],
        [s * 0.091, 0.002, 0.039],
        [s * 0.065, -0.034, 0.044],
      ],
      0.014,
      0.005,
      8,
    );
    const lip = [];
    for (let i = 0; i <= 15; i++) {
      const y = lipY(i / 15),
        x = shape(y)[0] * sin(((s * i) / 15) * LIP_ANGLE);
      lip.push([x, y, depth(x, y) + 0.012]);
    }
    line(head, mouthColor, lip, 0.015, 0.003);
    for (let j = 0; j < 5; j++) {
      const x = 0.25 + 0.042 * sin(j * 4),
        y = -0.239 - 0.04 * j;
      const z = depth(x, y) + 0.009;
      const end = 1.268 + 0.18 * cos(j * 3.22) + 0.078 * sin(j);
      const rise = 0.25 - 0.131 * j;
      line(
        head,
        whiskerMat,
        [
          [x * s, y, z],
          [0.619 * s, y + rise * 0.44, z + 0.044],
          [s * 0.993, y + rise * 0.816, z + 0.018],
          [end * s, y + rise - 0.043, z - 0.135],
        ],
        0.0063,
        0.0011,
      );
      for (let k = 0; k < 2; k++) {
        const px = x - 0.054 * k;
        oval(head, freckles, px * s, y, depth(px, y) + 0.01, 0.01, 0.009, 0.009);
      }
    }
    for (let j = 0; j < 2; j++) {
      const x = 0.466 + 0.09 * j;
      line(
        head,
        whiskerMat,
        [
          [s * x, 0.327, depth(x, 0.327)],
          [s * (x + 0.143), 0.541, 0.812],
          [s * (x + 0.369), 0.769 - 0.078 * j, 0.727],
        ],
        0.0051,
        0.0006,
        10,
      );
    }
  }
  batch(head, whiskerMat);
  batch(head, freckles);
  const tongue = oval(head, 0xfa898f, 0, 0, 0, 0.102, 0.13, 0.046);
  return (p) => {
    const out = p.tongue * (1 - p.mouth);
    const down = p.lick;
    tongue.visible = out > 0.046;
    tongue.position.set(0.026 * out, -0.419 + (0.09 - 0.26 * down) * out, 1.059 + 0.074 * out);
    tongue.scale.x = 0.082 + 0.022 * out;
    tongue.scale.y = (0.104 + 0.027 * down) * out;
    tongue.rotation.x = 0.12 - 0.439 * down;
  };
}

export function createFace(cat, coat) {
  const head = group(cat, 0, 0, 0, "pet");
  const jaw = skull(head, coat);
  const ears = [-1, 1].map((s) => ear(head, coat, s));
  const eyes = [-1, 1].map((s) => eye(head, s));
  const speak = muzzle(head, coat);
  return (t, p) => {
    const { up, lick } = p;
    head.position.set(
      2.017 - 0.223 * up - 0.186 * lick + 0.093 * p.ball + 0.067 * smooth(-p.yaw, 0.2, 0.72),
      0.962 + 0.918 * up + 0.011 * sin(t * 1.65) + p.nod,
      0.857 -
        0.257 * up +
        0.179 * lick +
        0.218 * p.sniff +
        0.317 * p.ball +
        0.258 * smooth(-p.yaw, 0.265, 0.673),
    );
    head.rotation.set(-0.245 + 0.045 * up + p.pitch, 0.094 + p.yaw, -0.731 + 0.764 * up + p.roll);
    coat.uniforms.headCenter.value.copy(head.position);
    eyes.forEach((renderEye, i) => {
      renderEye(clamp(p.eyes * (i ? 1 : 1 - p.wink), 0, 1), p.gazeX || 0, p.gazeY || 0);
      ears[i].rotation.z = (i ? -1 : 1) * (0.257 + p.twitch * (i ? 0.61 : 1) + 0.19 * p.love);
      ears[i].rotation.y = (i ? 1 : -1) * (0.24 + 0.18 * p.twitch);
    });
    jaw(p.mouth);
    speak(p);
  };
}
