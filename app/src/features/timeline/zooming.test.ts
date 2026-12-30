import assert from "node:assert/strict";
import { test } from "node:test";

import {
  fitScale,
  heldFrom,
  PAGE_MARGIN,
  pageTo,
  scaleLimits,
  scaleOf,
  sliderOf,
  wheelFactor,
  zoomedAt,
} from "./zooming.ts";

const extent = { width: 1000, length: 100, fps: 30 };

test("everything fits with room after the end", () => {
  assert.ok(fitScale(extent) * extent.length < extent.width);
  assert.ok(fitScale(extent) * extent.length > extent.width * 0.9);
  assert.ok(fitScale({ ...extent, length: 0 }) > 0);
});

test("the moment under the pointer stays there", () => {
  const before = { scale: 50, from: 20 };
  for (const factor of [1.25, 0.8]) {
    const after = zoomedAt(before, 400, factor, extent);
    assert.ok(
      Math.abs(after.from + 400 / after.scale - (20 + 400 / 50)) < 1e-9,
    );
  }
});

test("zooming stops at 20 pixels a frame, and out at all of it", () => {
  const { least, most } = scaleLimits(extent);
  assert.equal(zoomedAt({ scale: 500, from: 0 }, 0, 99, extent).scale, most);
  assert.equal(most, 600);
  const out = zoomedAt({ scale: 50, from: 20 }, 400, 0.001, extent);
  assert.deepEqual(out, { scale: least, from: 0 });
});

test("a short video zooms out to a minute", () => {
  assert.equal(scaleLimits({ ...extent, length: 5 }).least, 1000 / 60);
});

test("the view never goes before the start, nor past the end at its middle", () => {
  assert.equal(heldFrom(-5, 50, extent), 0);
  assert.equal(heldFrom(500, 50, extent), 90);
});

test("the slider goes over every scale and back", () => {
  const { least, most } = scaleLimits(extent);
  assert.equal(sliderOf(least, extent), 0);
  assert.equal(sliderOf(most, extent), 1);
  assert.ok(Math.abs(scaleOf(sliderOf(77, extent), extent) - 77) < 1e-9);
});

test("a page turns only once the playhead is about to leave", () => {
  const window = { scale: 100, from: 10 };
  assert.equal(pageTo(15, window, 1000), null);
  assert.equal(pageTo(19.8, window, 1000), null);
  assert.equal(pageTo(19.8, window, 1000, PAGE_MARGIN), 19.3);
  assert.equal(pageTo(9, window, 1000), 8.5);
  assert.equal(pageTo(0.1, window, 1000), 0);
});

test("a notch zooms by a quarter and a pinch by what it moved", () => {
  assert.ok(Math.abs(wheelFactor(-100) - 1.25) < 1e-9);
  assert.ok(Math.abs(wheelFactor(100) - 0.8) < 1e-9);
  assert.ok(wheelFactor(-4) > 1.03 && wheelFactor(-4) < 1.05);
});
