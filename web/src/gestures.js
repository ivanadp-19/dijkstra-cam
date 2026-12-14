// Each gesture controls the same joints. Begin a new gesture from the current
// posture so a second tap never snaps the head or a paw back to sleep.
export const actions = {
  five: "Choca esos cinco",
  pet: "Caricias",
  play: "Pelota",
  knead: "Amasar",
  music: "Bailar",
  groom: "Asearse",
  yawn: "Bostezar",
  stretch: "Estirarse",
  wink: "Guiñar",
  nose: "Nariz",
  listen: "Escuchar",
  dream: "Soñar",
  tail: "Cola",
  look: "Curiosear",
  sleep: "Dormir",
};
const lengths = {
  five: 4.6,
  pet: 5,
  play: 7,
  knead: 6.4,
  music: 6,
  groom: 5.7,
  yawn: 5.65,
  stretch: 5.8,
  wink: 3.85,
  nose: 3.65,
  listen: 4,
  dream: 5,
  tail: 4,
  look: 6,
  sleep: 8,
};
const idle = ["look", "yawn", "stretch", "groom", "knead", "listen", "dream", "tail", "wink"];
const stillTime = {
  five: 1.55,
  nose: 1.56,
  wink: 1.57,
  dream: 1,
  listen: 1.14,
  groom: 2.03,
  yawn: 2.34,
  tail: 2.16,
};
const ease = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const pulse = (x, c, w) => Math.exp(-(((x - c) / w) ** 2));

export function director() {
  let action = "sleep",
    start = -5.4,
    last = 0,
    bag = [],
    previous;
  let gazeX = 0,
    gazeY = 0,
    until = 0,
    from = {};
  const pose = {};
  function play(name, t) {
    if (!Object.hasOwn(lengths, name)) return;
    from = { ...pose };
    action = name;
    start = t;
  }
  function next(t) {
    if (action !== "sleep") {
      play("sleep", t);
      start -= Math.random() * 3.4;
      return;
    }
    if (!bag.length) bag = idle.slice();
    let index = Math.floor(Math.random() * bag.length);
    if (bag[index] === previous) index = (index + 1) % bag.length;
    previous = bag.splice(index, 1)[0];
    play(previous, t);
  }
  function sample(t, still = false) {
    if (!still && t - start >= lengths[action]) next(t);
    const end = lengths[action],
      s = still ? (stillTime[action] ?? end * 0.48) : Math.max(0, t - start);
    const is = (name) => Number(action === name);
    const window = (a, b, c, d) => ease((s - a) / (b - a)) * ease((d - s) / (d - c));
    const beat = Math.sin(s * 6.38);
    const awake = 1 - is("sleep") - is("dream");
    const slow = is("yawn") + is("stretch") + is("look");
    const rise = still ? 1 : Math.max(from.up || 0, ease(s / (0.88 + 0.41 * slow)));
    const up = awake * rise * ease((end - s) / (1.08 + 0.38 * slow));
    const lick = is("groom") * window(0.72, 1.57, 3.76, 4.64);
    const wash = lick * (0.5 + 0.5 * Math.cos((s - 2.04) * 5.3));
    const purr = is("pet") * up,
      dance = is("music") * up,
      chase = is("play") * up;
    const reach = is("five") * window(0.43, 1.36, 2.9, 3.79);
    const squint = is("yawn") * window(0.68, 1.32, 3.42, 4.16);
    const yawn = is("yawn") * window(1.08, 2.23, 2.51, 3.61);
    const nose = is("nose") * pulse(s, 1.56, 0.312);
    const stretch = is("stretch") * window(0.62, 1.89, 3.02, 4.41);
    const knead = is("knead") * window(0.587, 1.224, 4.636, 5.534);
    const press = Math.sin((s - 1.123) * 5.44);
    const dream = is("dream") * (pulse(s, 1, 0.14) + pulse(s, 1.4, 0.14) + pulse(s, 3, 0.25));
    const swish = is("tail") * up,
      attentive = is("listen") * up,
      curious = is("look") * up;
    const tracking = t < until && !still;
    const x = tracking ? gazeX : Math.sin(2.55 * s);
    const y = tracking ? gazeY : Math.cos(2.25 * s);
    const glance = tracking ? gazeX : Math.sin(1.69 * s) * Math.cos(0.527 * s);
    const blink = pulse(s, 2.186, 0.096) + pulse(s, 4.128, 0.137);
    const target = {
      up: up * (1 - 0.489 * stretch - 0.232 * swish),
      eyes: Math.max(0, up * (1 - blink - squint - purr - nose - 0.872 * lick - 0.393 * knead - stretch)),
      wink: is("wink") * window(0.796, 1.164, 1.902, 2.37),
      yaw:
        curious * 0.482 * glance +
        chase * (0.436 * x - 0.296) -
        0.673 * swish -
        0.427 * lick -
        0.188 * reach +
        0.268 * attentive * Math.sin(s * 2.57),
      pitch:
        0.276 * lick +
        0.09 * wash +
        0.424 * chase -
        0.333 * yawn -
        0.07 * squint -
        0.197 * purr -
        0.177 * curious * y +
        0.095 * dance * beat,
      roll:
        0.19 * dance * beat +
        0.193 * purr * Math.sin(3.36 * s) +
        0.28 * attentive * Math.sin(2 * s) +
        0.166 * is("wink") * up +
        0.046 * reach -
        0.094 * yawn,
      nod:
        0.086 * dance * Math.cos(6.38 * s) -
        0.176 * lick -
        0.062 * wash -
        0.112 * knead -
        0.055 * knead * press -
        0.054 * yawn +
        0.082 * purr +
        0.092 * nose,
      gazeX:
        curious * glance +
        chase * (x * 0.9 - 0.483) -
        0.562 * reach -
        0.476 * swish +
        0.168 * up * Math.sin(3.22 * s),
      gazeY: curious * y - 0.825 * chase - 0.428 * knead - 0.536 * swish,
      twitch:
        (0.205 + attentive * 0.463) * (pulse(s, 0.73, 0.142) + pulse(s, 1.14, 0.147)) +
        0.218 * dream +
        0.18 * yawn,
      tail:
        0.068 * up +
        (0.337 * swish + 0.092 * dance + 0.083 * purr) * (0.54 + 0.46 * Math.sin(4.158 * s)) +
        0.115 * dream,
      mouth: yawn,
      tongue: Math.max(nose, wash),
      reach,
      wave: reach * Math.sin((s - 1.36) * 4.693),
      stretch,
      lick,
      dream,
      left: knead * ease(0.5 + 0.52 * press),
      right: knead * ease(0.5 - 0.52 * press),
      ball: chase,
      ballX: x * chase,
      ballY: chase * (tracking ? (y + 1) * 0.5 : Math.abs(Math.sin(5.1 * s))),
      love: purr,
      dance,
      sniff: nose,
    };
    const mix = still ? 1 : ease(s / 0.484);
    const dt = Math.max(0, t - last);
    for (const key in target) {
      const weight = still ? 1 : 1 - Math.exp(-dt * (key === "eyes" ? 32 : 17));
      const goal = (from[key] || 0) * (1 - mix) + target[key] * mix;
      pose[key] = (pose[key] || 0) * (1 - weight) + goal * weight;
    }
    // Drive the contact from the ball's *smoothed* location, including when
    // dragging, so the paw closes the last few centimetres at the right time.
    pose.bat = pose.ball * pulse(pose.ballX, 0, 0.338);
    last = t;
    return pose;
  }
  return {
    play,
    sample,
    track(x, y, t) {
      gazeX = Math.max(-1, Math.min(1, x));
      gazeY = Math.max(-1, Math.min(1, y));
      until = t + 1.42;
    },
  };
}
