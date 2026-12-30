import assert from "node:assert/strict";
import { test } from "node:test";

import { cropped, fitted, placed } from "./geometry.ts";

const CANVAS = { width: 1920, height: 1080 };
const PLAIN = { x: 960, y: 540, scale: 1, rotation: 0, opacity: 1 };

test("a contained picture is centered, and a covering one fills the canvas", () => {
  const picture = { width: 640, height: 480 };
  assert.deepEqual(fitted(picture, CANVAS, "contain"), {
    x: 240,
    y: 0,
    width: 1440,
    height: 1080,
  });
  assert.deepEqual(fitted(picture, CANVAS, "cover"), {
    x: 0,
    y: 0,
    width: 1920,
    height: 1080,
  });
});

test("a crop takes fractions off the picture, not off the canvas", () => {
  assert.deepEqual(
    cropped({ x: 240, y: 0, width: 1440, height: 1080 }, [0.5, 0, 0, 0.25]),
    { x: 600, y: 540, width: 1080, height: 540 },
  );
});

test("a box is where the layout puts it", () => {
  const rect = { x: 960, y: 0, width: 960, height: 1080 };
  assert.deepEqual(placed(rect, PLAIN, CANVAS), { ...rect, rotation: 0 });
  assert.deepEqual(placed(rect, { ...PLAIN, x: 0, scale: 0.5 }, CANVAS), {
    x: 0,
    y: 270,
    width: 480,
    height: 540,
    rotation: 0,
  });
  // A quarter turn clockwise takes what is right of the center to below it.
  const turned = placed(rect, { ...PLAIN, rotation: 90 }, CANVAS);
  assert.equal(Math.round(turned.x + turned.width / 2), 960);
  assert.equal(Math.round(turned.y + turned.height / 2), 1020);
});
