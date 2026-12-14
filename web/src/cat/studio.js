import * as T from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { group, mesh, random, sin, TAU } from "./surface.js";

function texture(w, h, paint) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  paint(ctx, w, h);
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

function gradient(g, stops) {
  for (const [pos, c] of stops) g.addColorStop(pos, c);
  return g;
}

// Defocused city lights, painted once. The cat remains the only sharp subject.
function city(ctx, w, h) {
  const rand = random(172);
  ctx.fillStyle = gradient(ctx.createLinearGradient(0, 0, 0, h), [
    [0, "#161a33"],
    [0.28, "#393250"],
    [0.57, "#aa5f51"],
    [0.84, "#f1a260"],
    [1, "#e6af83"],
  ]);
  ctx.fillRect(0, 0, w, h);
  function glow(x, y, r, color, alpha) {
    ctx.globalAlpha = alpha;
    ctx.fillStyle = gradient(ctx.createRadialGradient(x, y, 0, x, y, r), [
      [0, color],
      [1, color + "00"],
    ]);
    ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
    ctx.globalAlpha = 1;
  }
  glow(0.84 * w, 0.51 * h, 0.428 * w, "#ff9c61", 0.72);
  glow(0.178 * w, 0.108 * h, 0.32 * w, "#4f6299", 0.48);
  // The skyline is deliberately a soft silhouette, with a few staggered roofs.
  for (let i = 0; i < 26; i++) {
    const x = (w * i) / 25 - 12,
      y = h * (0.31 + rand() * 0.308);
    const width = 24 + rand() * 64;
    ctx.globalAlpha = 0.42 + rand() * 0.32;
    ctx.fillStyle = rand() < 0.48 ? "#29243e" : "#352938";
    ctx.fillRect(x, y, width, h - y);
    if (rand() < 0.4) ctx.fillRect(x + 0.17 * width, y - 0.06 * h, width * 0.64, 0.07 * h);
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#20223a";
  for (const x of [0.318, 0.936]) ctx.fillRect(x * w, 0, 0.017 * w, h);
  ctx.fillStyle = "#29293f";
  ctx.fillRect(0, 0.543 * h, w, 13);
  ctx.globalCompositeOperation = "lighter";
  const colors = ["#ffaf50", "#ffd48b", "#ffc688", "#ff7956", "#809fec"];
  for (let i = 0; i < 136; i++) {
    const x = w * rand(),
      y = h * (0.211 + 0.591 * rand());
    const color = colors[Math.floor(rand() * colors.length)];
    const r = 2 + rand() ** 2 * 13;
    glow(x, y, r * 2.6, color, 0.14);
    ctx.globalAlpha = (0.08 + rand() * 0.46) * Math.min(1, (y / h) * 2);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  ctx.filter = "blur(5px)";
  ctx.drawImage(ctx.canvas, -10, -10, w + 20, h + 20);
  ctx.filter = "none";
  ctx.fillStyle = gradient(
    ctx.createRadialGradient(w * 0.5, h * 0.48, 0.14 * w, w * 0.5, h * 0.48, 0.64 * w),
    [
      [0, "#15102500"],
      [1, "#0d0b2185"],
    ],
  );
  ctx.fillRect(0, 0, w, h);
}

function tuner(ctx, w, h) {
  ctx.fillStyle = gradient(ctx.createLinearGradient(0, 0, 0, h), [
    [0, "#100d14"],
    [0.38, "#402221"],
    [0.79, "#261618"],
    [1, "#0a0910"],
  ]);
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = gradient(ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w * 0.61), [
    [0, "#cd69286b"],
    [1, "#f1983800"],
  ]);
  ctx.fillRect(0, 0, w, h);
  ctx.shadowColor = "#ff7b1e";
  ctx.shadowBlur = 7;
  ctx.fillStyle = "#ffd490";
  ctx.font = "bold 18px monospace";
  ctx.textAlign = "center";
  for (let i = 0; i <= 60; i++) {
    const x = 44 + (i * (w - 88)) / 60;
    const top = i % 6 === 0 ? 48 : i % 3 === 0 ? 59 : 67;
    ctx.fillRect(x - 1, top, 2, 83 - top);
    if (i % 6 === 0) ctx.fillText(String(88 + i / 3), x, 38);
  }
  ctx.fillRect(39, 88, w - 78, 2);
  ctx.fillStyle = "#dc8752";
  for (let i = 0; i <= 40; i++) ctx.fillRect(47 + (i * (w - 94)) / 40, 100, 2, i % 5 ? 6 : 13);
  ctx.shadowBlur = 0;
  ctx.fillStyle = gradient(ctx.createLinearGradient(0, 0, w * 0.32, h), [
    [0, "#fff4d52d"],
    [0.52, "#fff6dd04"],
    [0.53, "#fff6dd10"],
    [1, "#fff6dd00"],
  ]);
  ctx.fillRect(0, 0, w, h);
}

function brushed(ctx, w, h) {
  const grad = ctx.createConicGradient(0.6, w / 2, h / 2);
  ctx.fillStyle = gradient(grad, [
    [0, "#343038"],
    [0.073, "#827170"],
    [0.125, "#474046"],
    [0.28, "#29252e"],
    [0.445, "#6c6468"],
    [0.48, "#b3a097"],
    [0.567, "#5c5252"],
    [0.66, "#322e3a"],
    [0.77, "#646475"],
    [0.832, "#8c7d78"],
    [0.897, "#594a48"],
    [1, "#343038"],
  ]);
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "#140e1c3d";
  for (let r = 3; r < w / 2; r += 2) {
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, r, 0, TAU);
    ctx.stroke();
  }
  ctx.strokeStyle = "#f7d6ac";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(0.25 * w, 0.205 * h);
  ctx.lineTo(0.192 * w, 0.14 * h);
  ctx.stroke();
}

// Analytic contact shadows track the head, paws and tip of the tail. No
// shadow map pass or per-frame texture upload is needed on phones.
function lid(radio) {
  const uniforms = {
    ball: { value: new T.Vector2() },
    head: { value: new T.Vector3() },
    paw: { value: new T.Vector3() },
    other: { value: new T.Vector3() },
    tail: { value: new T.Vector3() },
  };
  const material = new T.ShaderMaterial({
    uniforms,
    vertexShader: `
      varying vec3 p;
      void main(){
        p=(modelMatrix * vec4(position,1.)).xyz;
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
    fragmentShader: `
      varying vec3 p;
      uniform vec2 ball;
      uniform vec3 head,paw,other,tail;
      float shadow(vec2 center, vec2 radius){
        vec2 v=(p.xz-center)/radius;
        return exp(-dot(v,v));
      }
      float foot(vec3 pos){
        float lift=max(0., pos.y-.2);
        return shadow(pos.xz, vec2(.454,.56)+.32*lift)*.85/(1.+3.*lift);
      }
      void main(){
        vec3 metal=mix(vec3(.205,.19,.235),vec3(.375,.265,.222),smoothstep(-4.,4.,p.x));
        vec2 slot=abs(fract(p.xz*vec2(14.,1.92)+.5)-.5);
        float cut=(1.-smoothstep(.044,.328,slot.x))*(1.-smoothstep(.29,.39,slot.y));
        float vents=1.-smoothstep(1.66,1.69,abs(p.z));
        metal*=1.-.491*cut*vents*(1.-smoothstep(3.14,3.17,abs(p.x)));
        float light=1.-.831*shadow(vec2(-.866,.04),vec2(2.8,1.456));
        light*=1.-.81*shadow(vec2(-1.57,.24),vec2(1.822,1.169));
        light*=1.-.87*shadow(vec2(-2.669,1.22),vec2(.98,.57));
        light*=1.-.82*shadow(vec2(-1.879,1.693),vec2(1.026,.41));
        light*=1.-.59*shadow(vec2(.634,.467),vec2(1.447,.893));
        light*=1.-shadow(head.xz,vec2(1.13,1.01))*.83/max(1.,head.y);
        light*=1.-shadow(tail.xz,vec2(.644,.376))*.42;
        light*=1.-foot(paw);
        light*=1.-foot(other);
        light*=1.-.864*ball.y*shadow(vec2(ball.x,1.681),vec2(.33,.32));
        gl_FragColor=vec4(metal*(.128+.872*light),1.);
      }`,
  });
  const top = mesh(radio, new T.PlaneGeometry(7.89, 3.723), material, 0, 0.002, 0);
  top.rotation.x = -Math.PI / 2;
  return uniforms;
}

export function studio(scene) {
  scene.background = texture(960, 600, city);
  const radio = group(scene, 0, 0, 0, "music");
  const shadows = lid(radio);
  const box = (color, x, y, z, w, h, d, bevel = 0.032) =>
    mesh(radio, new RoundedBoxGeometry(w, h, d, 2, bevel), color, x, y, z);
  const black = new T.MeshStandardMaterial({ color: 0x211f2a, roughness: 0.48 });
  const copper = new T.MeshStandardMaterial({ color: 0xa57050, roughness: 0.412, metalness: 0.275 });
  box(0x39303a, 0, -0.82, 0, 8, 1.64, 3.8, 0.073);
  box(black, 0, -0.84, 1.91, 7.94, 1.55, 0.086);
  box(copper, 0, -0.082, 1.927, 7.91, 0.025, 0.092);
  box(0x100d14, 0, -0.702, 1.964, 4.31, 0.897, 0.086);
  box(0x885d47, 0, -0.702, 2.004, 4.16, 0.783, 0.028);
  const face = new T.MeshBasicMaterial({ map: texture(768, 134, tuner) });
  mesh(radio, new T.PlaneGeometry(4.123, 0.733), face, 0, -0.702, 2.024);
  const needle = box(new T.MeshBasicMaterial({ color: 0xff692e }), 0.504, -0.699, 2.033, 0.026, 0.665, 0.008);
  const cap = new T.MeshBasicMaterial({ map: texture(256, 256, brushed) });
  for (const s of [-1, 1]) {
    const x = s * 3.065;
    for (const [r, d, z, mat] of [
      [0.623, 0.038, 1.961, 0x100f16],
      [0.578, 0.044, 1.995, copper],
      [0.544, 0.239, 2.121, 0x282531],
    ]) {
      const knob = mesh(radio, new T.CylinderGeometry(r, r, d, 54), mat, x, -0.721, z);
      knob.rotation.x = Math.PI / 2;
    }
    mesh(radio, new T.CircleGeometry(0.501, 64), cap, x, -0.721, 2.245);
    box(0x553435, s * 4.016, -0.8, 0, 0.138, 1.657, 3.93, 0.047);
  }
  return (t, p, { paw, farFoot, head, tail }) => {
    shadows.ball.value.set(0.927 + 1.333 * p.ballX, p.ball);
    shadows.head.value.copy(head);
    shadows.paw.value.copy(paw);
    shadows.other.value.copy(farFoot);
    shadows.tail.value.copy(tail);
    needle.position.x = 0.504 + 1.06 * p.dance * sin(t * 3.5);
  };
}
