import assert from "node:assert/strict";
import { test } from "node:test";

import { spacingAt, ticksBetween } from "./ticks.ts";

const labels = (from: number, to: number, scale: number, fps = 30) =>
  ticksBetween(from, to, spacingAt(scale, fps), fps).flatMap(
    ({ label }) => label ?? [],
  );

test("labels are at least 80 pixels apart at every zoom", () => {
  for (const fps of [1, 12, 12.5, 23.976, 24, 25, 29.97, 30, 60, 120, 240]) {
    for (let scale = 0.5; scale < fps * 20; scale *= 1.3) {
      const { label, tick } = spacingAt(scale, fps);
      assert.ok((label * scale) / fps >= 79.8, `${fps} at ${scale}`);
      assert.ok(Math.abs(label / tick - Math.round(label / tick)) < 1e-6);
      assert.ok((tick * scale) / fps >= 7.9 || tick === label);
    }
  }
});

test("labels are seconds, and frames once those have room", () => {
  assert.deepEqual(labels(0, 10, 20), ["0:00", "0:05", "0:10"]);
  assert.deepEqual(labels(3590, 3660, 2), ["1:00:00", "1:01:00"]);
  assert.deepEqual(labels(0, 0.5, 300).slice(0, 2), ["0:00:00", "0:00:10"]);
  assert.deepEqual(labels(0, 1, 200, 24).slice(0, 3), [
    "0:00:00",
    "0:00:12",
    "0:01:00",
  ]);
});

test("seconds are labelled where they are in a rate no second is whole in", () => {
  const second = ticksBetween(0, 61, spacingAt(20, 12.5), 12.5).find(
    ({ label }) => label === "1:00",
  );
  assert.equal(second?.time, 60);
  assert.deepEqual(labels(0.88, 1.04, 2000, 12.5), [
    "0:00:11",
    "0:00:12",
    "0:01:00",
  ]);
});

test("a label is at the frame it names in a fractional rate", () => {
  const at = ticksBetween(0, 61, spacingAt(20, 29.97), 29.97).find(
    ({ label }) => label === "1:00",
  );
  assert.ok(Math.abs((at?.time ?? 0) - 60.06) < 1e-6);
});
