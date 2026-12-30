import assert from "node:assert/strict";
import { test } from "node:test";

import { levelsOf, tilesOf } from "./waves.ts";

// Eight a second, so every time here is exact.
const peaks = { rate: 8, peaks: [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7] };

test("a pixel is as loud as the loudest under it", () => {
  const levels = (source: number, perPixel: number, loop: number | null) =>
    [...levelsOf(peaks, { source, perPixel, loop }, 4)].map(
      (level) => Math.round(level * 10) / 10,
    );
  assert.deepEqual(levels(0, 0.25, null), [0.1, 0.3, 0.5, 0.7]);
  assert.deepEqual(levels(0.5, 0.25, null), [0.5, 0.7, 0, 0]);
  assert.deepEqual(levels(0.5, 0.25, 1), [0.5, 0.7, 0.1, 0.3]);
  assert.deepEqual(levels(0, 0.0625, null), [0, 0, 0.1, 0.1]);
});

test("frames stay with the picture as the start is trimmed", () => {
  const perPixel = 0.01;
  const before = tilesOf({ source: 1, perPixel, loop: null }, 50, 0, 200);
  const after = tilesOf({ source: 1.3, perPixel, loop: null }, 50, 0, 170);
  const kept = before.filter(({ source }) => source >= 1.5);
  assert.ok(kept.length >= 3);
  for (const tile of kept) {
    const same = after.find(({ source }) => source === tile.source);
    assert.ok(same && Math.abs(same.x - (tile.x - 30)) < 1e-9);
  }
  assert.ok(before[0].x <= 0 && before[0].x > -50);
});
