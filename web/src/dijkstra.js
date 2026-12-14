import { createLimbs } from "./cat/limbs.js";
import { createBody } from "./cat/body.js";
import { coatMaterial } from "./cat/coat.js";
import { createFace } from "./cat/face.js";
import { director } from "./gestures.js";
import * as T from "three";
import { studio } from "./cat/studio.js";
import { group, mesh, oval } from "./cat/surface.js";

function effects(scene) {
  const ball = group(scene);
  ball.userData.action = "play";
  oval(ball, 0xeb5733, 0, 0, 0, 0.266, 0.266, 0.266);
  for (const angle of [-0.8, -0.4, 0, 0.4, 0.8]) {
    const strand = mesh(ball, new T.TorusGeometry(0.265, 0.012, 6, 32), 0xffbd73, 0, 0, 0);
    strand.rotation.y = angle;
  }
  const marks = ["♥", "♥", "♥", "♪", "♫", "♪"].map((symbol, i) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext("2d");
    ctx.textAlign = "center";
    ctx.font = "bold 104px Georgia, serif";
    ctx.fillStyle = i < 3 ? "#ff817f" : "#ffce69";
    ctx.fillText(symbol, 64, 98);
    const map = new T.CanvasTexture(canvas);
    map.colorSpace = T.SRGBColorSpace;
    const sprite = new T.Sprite(new T.SpriteMaterial({ map, depthWrite: false }));
    sprite.raycast = () => {};
    scene.add(sprite);
    return sprite;
  });
  return (t, p) => {
    ball.visible = p.ball > 0.02;
    ball.scale.setScalar(p.ball);
    ball.position.set(0.927 + 1.333 * p.ballX, 0.275 + 0.125 * p.ballY, 1.681);
    ball.rotation.z = -p.ballX * 4.955;
    marks.forEach((obj, i) => {
      const f = (t * 0.63 + i / 3) % 1;
      const size = (i < 3 ? p.love : p.dance) * 0.47 * Math.sin(f * Math.PI);
      obj.visible = size > 0.01;
      obj.scale.setScalar(size);
      obj.position.set(-0.5 - (i % 3) * 0.65 + 0.16 * Math.sin(f * 7), 2.1 + f * 1.46, 0.48);
    });
  };
}

export function model(scene) {
  const cat = group(scene);
  const coat = coatMaterial();
  const body = createBody(cat, coat);
  cat.userData.action = "pet";
  const legs = createLimbs(cat, coat);
  const face = createFace(cat, coat);
  const animateEffects = effects(scene);
  return (t, p) => {
    body(t, p);
    face(t, p);
    const feet = legs(t, p);
    animateEffects(t, p);
    return { ...feet, head: coat.uniforms.headCenter.value, tail: coat.uniforms.tailTip.value };
  };
}

export function mount(canvas, angle = 0) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true });
  const scene = new T.Scene();
  let portrait = false;
  const camera = new T.OrthographicCamera(-4.35, 4.35, 2.72, -2.72, 0.1, 40);
  const center = new T.Vector3();
  function aim(head) {
    if (portrait) center.set(head.x, head.y + 0.154, head.z);
    else center.set(0, 1, 0);
    camera.position.set(14 * Math.sin(angle), 3.7, 14 * Math.cos(angle)).add(center);
    camera.lookAt(center);
  }
  scene.add(new T.HemisphereLight(0xfff6ed, 0xe7b8be, 1.65));
  const key = new T.DirectionalLight(0xfff2de, 2.05);
  key.position.set(-4, 7, 4);
  scene.add(key);
  const rim = new T.DirectionalLight(0xffbb76, 2.6);
  rim.position.set(2, 4, -5);
  scene.add(rim);
  const lightStage = studio(scene);
  const pose = model(scene);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let visible = true;
  const clock = director();
  const epoch = performance.now();
  const seconds = () => (performance.now() - epoch) / 1000;
  let last = -Infinity,
    frame,
    timer;
  function draw(now) {
    cancelAnimationFrame(frame);
    if (visible && !reduced.matches) frame = requestAnimationFrame(draw);
    if (now - last < 32) return;
    last = now;
    const t = (now - epoch) / 1000;
    const motion = clock.sample(t, reduced.matches);
    const time = reduced.matches ? 0 : t;
    const points = pose(time, motion);
    lightStage(time, motion, points);
    aim(points.head);
    renderer.render(scene, camera);
  }
  let ballUntil = 0;
  function play(name) {
    ballUntil = name === "play" ? seconds() + 7 : 0;
    clock.play(name, seconds());
    clearTimeout(timer);
    if (reduced.matches) timer = setTimeout(playRest, 2200);
    refresh();
  }
  function playRest() {
    clearTimeout(timer);
    clock.play("sleep", seconds());
    refresh();
  }
  const ray = new T.Raycaster(),
    pointer = new T.Vector2();
  function point(event) {
    const rect = canvas.getBoundingClientRect();
    pointer.set(
      (2 * (event.clientX - rect.left)) / rect.width - 1,
      1 - (2 * (event.clientY - rect.top)) / rect.height,
    );
    // Map dragging to the safe rolling area on the amplifier, not the
    // entire width of the screen. Keep page scrolling available on touch.
    if (seconds() < ballUntil) clock.track((pointer.x * 4.35 - 0.927) / 1.333, pointer.y, seconds());
    else clock.track(pointer.x, pointer.y, seconds());
  }
  function touch(event) {
    point(event);
    ray.setFromCamera(pointer, camera);
    const hit = ray.intersectObjects(scene.children).find((item) => {
      for (let o = item.object; o; o = o.parent) if (!o.visible) return false;
      return true;
    });
    for (let o = hit?.object; o; o = o.parent) {
      if (o.userData.action === "play" && seconds() < ballUntil) return;
      if (o.userData.action) return play(o.userData.action);
    }
    play("look");
  }
  let stroke = 0,
    previousX = 0,
    previousY = 0;
  function move(event) {
    point(event);
    if (event.buttons === 1 && !reduced.matches && seconds() > ballUntil) {
      stroke += Math.hypot(event.clientX - previousX, event.clientY - previousY);
      if (stroke > 22) {
        play("pet");
        stroke = -Infinity;
      }
      previousX = event.clientX;
      previousY = event.clientY;
    }
  }
  function down(event) {
    if (!event.isPrimary || event.button !== 0) return;
    stroke = 0;
    previousX = event.clientX;
    previousY = event.clientY;
    touch(event);
  }
  canvas.addEventListener("pointerdown", down);
  canvas.addEventListener("pointermove", move);
  function refresh() {
    last = -Infinity;
    draw(performance.now());
  }
  const resize = new ResizeObserver(() => {
    const w = Math.min(1600, Math.round(canvas.clientWidth * Math.min(devicePixelRatio, 2)));
    if (!w) return;
    renderer.setSize(w, Math.round(w / 1.6), false);
    refresh();
  });
  const visibility = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) refresh();
    else cancelAnimationFrame(frame);
  });
  visibility.observe(canvas);
  resize.observe(canvas);
  reduced.addEventListener("change", playRest);
  return {
    rotate(radians, close = false) {
      angle = radians;
      portrait = close;
      camera.zoom = portrait ? 1.742 : 1;
      camera.updateProjectionMatrix();
      refresh();
    },
    play,
    dispose() {
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointermove", move);
      visibility.disconnect();
      resize.disconnect();
      reduced.removeEventListener("change", playRest);
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      const resources = new Set([scene.background]);
      scene.traverse((obj) => {
        if (obj.geometry) resources.add(obj.geometry);
        if (obj.material?.map) resources.add(obj.material.map);
        if (obj.material) resources.add(obj.material);
      });
      resources.forEach((obj) => obj.dispose());
      renderer.dispose();
    },
  };
}
