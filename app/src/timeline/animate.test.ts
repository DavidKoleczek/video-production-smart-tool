import assert from "node:assert/strict";
import { test } from "node:test";

import {
  eased,
  isAnimated,
  keyBefore,
  numberAt,
  valueAt,
  withEase,
  withKey,
  withoutKey,
} from "./animate.ts";
import { exactRate, frameAt, parseTime, timecode, timeOf } from "./time.ts";

test("halves go up, as Python's side of the rule does", () => {
  assert.equal(frameAt(2.5 / 30, 30), 3);
  assert.equal(frameAt(0.5 / 30, 30), 1);
});

test("a frame's start is that frame at every rate", () => {
  for (const fps of [23.976, 24, 25, 29.97, 30, 50, 59.94, 60]) {
    for (const frame of [0, 1, 7, 1001, 107_892]) {
      assert.equal(
        frameAt(timeOf(frame, fps), fps),
        frame,
        `${frame} at ${fps}`,
      );
    }
  }
  assert.equal(exactRate(29.97), 30_000 / 1001);
});

test("a timecode reads back as the time it was written for", () => {
  assert.equal(timecode(4.4, 30), "0:04:12");
  assert.equal(timecode(3661, 25), "1:01:01:00");
  assert.equal(parseTime("0:04:12", 30), 4.4);
  assert.equal(parseTime("4.5 s", 30), 4.5);
  assert.equal(parseTime("soon", 30), null);
});

test("a value holds before its first key and after its last", () => {
  const value = withKey(withKey(0, 1, 10, "linear"), 3, 20, "linear");
  assert.equal(numberAt(value, 0), 10);
  assert.equal(numberAt(value, 2), 15);
  assert.equal(numberAt(value, 9), 20);
});

test("hold keeps a value until the next key, and colors mix", () => {
  const held = {
    $keys: [
      { t: 0, v: 1, ease: "hold" as const },
      { t: 1, v: 2, ease: "linear" as const },
    ],
  };
  assert.equal(valueAt(held, 0.99), 1);
  assert.equal(valueAt(held, 1), 2);
  const color = withKey(
    withKey("#000000", 0, "#000000", "linear"),
    1,
    "#ffffff",
    "linear",
  );
  assert.equal(valueAt(color, 0.5), "#808080ff");
});

test("an ease is of the key that a moment comes after", () => {
  const value = withKey(withKey(0, 1, 10, "linear"), 3, 20, "linear");
  assert.equal(keyBefore(value, 0.5), undefined);
  assert.equal(keyBefore(value, 1)?.t, 1);
  assert.equal(keyBefore(value, 2.9)?.t, 1);
  const held = withEase(value, 2, "hold");
  assert.ok(isAnimated(held));
  assert.deepEqual(
    held.$keys.map((key) => key.ease),
    ["hold", "linear"],
  );
  assert.equal(valueAt(held, 2.9), 10);
  assert.equal(withEase(5, 2, "hold"), 5);
});

test("taking the last key away leaves the value it had", () => {
  assert.equal(withoutKey(withKey(5, 1, 8), 1), 8);
});

test("the named eases start and end where they should", () => {
  for (const ease of ["linear", "in", "out", "in-out"] as const) {
    assert.equal(eased(ease, 0), 0);
    assert.equal(eased(ease, 1), 1);
  }
  assert.ok(eased("out", 0.5) > 0.6 && eased("in", 0.5) < 0.4);
});
