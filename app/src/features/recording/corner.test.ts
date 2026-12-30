import assert from "node:assert/strict";
import { test } from "node:test";

import { inCorner } from "./corner.ts";

test("a camera sits small in the corner, as far from both edges whatever the shapes", () => {
  const camera = { width: 1280, height: 720 };
  for (const canvas of [
    { width: 1920, height: 1080 },
    { width: 1080, height: 1920 },
    { width: 1000, height: 1000 },
  ]) {
    const { x, y, scale } = inCorner(camera, canvas);
    assert.ok(typeof x === "number" && typeof y === "number");
    assert.ok(typeof scale === "number" && scale < 0.5);
    const fitted = Math.min(canvas.width / 1280, canvas.height / 720) * scale;
    const right = canvas.width * (1 - x) - (1280 * fitted) / 2;
    const bottom = canvas.height * (1 - y) - (720 * fitted) / 2;

    assert.ok(right > 10);
    assert.ok(Math.abs(right - bottom) < 1);
  }
});
