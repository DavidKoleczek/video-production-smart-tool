import assert from "node:assert/strict";
import { test } from "node:test";

import { ownSize, sizesOf } from "./sizes.ts";

test("a video's own size is among those it can be exported in, once", () => {
  const labels = (width: number, height: number) =>
    sizesOf({ width, height }).map(({ label }) => label);

  assert.deepEqual(labels(1920, 1080), ["720p", "1080p", "1440p", "4K"]);
  assert.deepEqual(labels(1080, 1920), labels(1920, 1080));
  assert.deepEqual(labels(800, 800), ["720p", "800p", "1080p", "1440p", "4K"]);
  assert.equal(ownSize({ width: 1080, height: 1920 }), 1080);
});
