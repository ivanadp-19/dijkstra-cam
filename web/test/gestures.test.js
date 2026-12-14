import test from "node:test";
import assert from "node:assert/strict";
import { actions, director } from "../src/gestures.js";

test("all poses stay finite through interruptions and return to rest", () => {
  const d = director();
  let t = 0;
  for (const action of Object.keys(actions)) {
    d.play(action, t);
    for (let i = 0; i < 40; i++) {
      t += 1 / 30;
      const pose = d.sample(t);
      assert.ok(Object.values(pose).every(Number.isFinite), action);
      assert.ok(pose.up >= 0 && pose.up <= 1);
    }
  }
  d.play("sleep", t);
  assert.equal(d.sample(t + 1, true).up, 0);
});

test("reduced motion keeps the chosen gesture still", () => {
  for (const name of Object.keys(actions)) {
    const d = director();
    d.play(name, 0);
    const pose = { ...d.sample(0, true) };
    assert.deepEqual(d.sample(20, true), pose, name);
  }
});

test("the near paw rises for a high five and the ball follows the pointer", () => {
  const d = director();
  d.play("five", 0);
  assert.ok(d.sample(1.5).reach > .95);
  d.play("play", 2);
  d.track(-.8, .4, 3);
  assert.ok(d.sample(3.2).ballX < -.7);
  d.track(.8, .4, 3.3);
  assert.ok(d.sample(3.6).ballX > .7);
});
