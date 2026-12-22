import test from "node:test";
import assert from "node:assert/strict";
import { keepFramed } from "../../src/lib/keep-framed.ts";

/** Enough of a map to move, resize and be dragged, firing events in MapLibre's order. */
function fakeMap() {
  const box = { clientWidth: 400, clientHeight: 300 };
  const on = {};
  let moving = false;
  const fire = (type) => (on[type] ?? []).forEach((f) => f({}));
  const stop = () => {
    if (!moving) return;
    moving = false;
    fire("moveend");
  };
  return {
    on: (type, f) => void (on[type] ??= []).push(f),
    isMoving: () => moving,
    getContainer: () => box,
    fit(duration) {
      stop();
      moving = true;
      fire("movestart");
      if (!duration) stop();
    },
    arrive: stop,
    drag() {
      stop();
      moving = true;
      fire("movestart");
      stop();
    },
    resize(w, h) {
      Object.assign(box, { clientWidth: w, clientHeight: h });
      const alone = !moving;
      if (alone) {
        moving = true;
        fire("movestart");
      }
      fire("resize");
      if (alone) stop();
    },
  };
}

function setUp() {
  const map = fakeMap();
  const calls = [];
  const fit = (name) => (duration) => {
    calls.push(`${name} ${duration}`);
    map.fit(duration);
  };
  return { map, calls, fit, framed: keepFramed(map) };
}

test("the opening view is framed again after every resize", () => {
  const { map, calls, fit, framed } = setUp();
  framed.hold(fit("home"));
  assert.deepEqual(calls, []);
  map.resize(800, 300);
  map.resize(300, 800);
  assert.deepEqual(calls, ["home 0", "home 0"]);
});

test("once the visitor moves the map, a resize leaves it alone", () => {
  const { map, calls, fit, framed } = setUp();
  framed.hold(fit("home"));
  map.resize(800, 300);
  map.drag();
  map.resize(300, 800);
  assert.deepEqual(calls, ["home 0"]);
});

test("our own animations don't count as the visitor's, even when one interrupts another", () => {
  const { map, calls, fit, framed } = setUp();
  framed.frame(fit("a"), 900);
  framed.frame(fit("b"), 900);
  map.arrive();
  map.resize(500, 500);
  assert.deepEqual(calls, ["a 900", "b 900", "b 0"]);
});

test("grabbing the map mid-flight counts as moving it", () => {
  const { map, calls, fit, framed } = setUp();
  framed.frame(fit("a"), 900);
  map.drag();
  map.resize(500, 500);
  assert.deepEqual(calls, ["a 900"]);
});

test("going somewhere else lets go", () => {
  const { map, calls, fit, framed } = setUp();
  framed.hold(fit("home"));
  framed.release();
  map.resize(500, 500);
  assert.deepEqual(calls, []);
});
