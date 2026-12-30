import assert from "node:assert/strict";
import { test } from "node:test";

import type { Sounding } from "../timeline/sound.ts";
import { Library } from "./library.ts";
import { partOf } from "./sounds.ts";

const sounding = (speed: number) =>
  ({
    asset: "assets/voice.wav",
    source: 3,
    start: 10,
    end: 14,
    speed,
    loop: false,
  }) as Sounding;

test("a video that plays faster takes the same part of a file, read faster", () => {
  const { from, to, speed } = partOf(new Library(), sounding(2), 1.5);
  assert.deepEqual({ from, to, speed }, { from: 3, to: 11, speed: 3 });
});

test("a slow clip in a video that plays fast is read as it was recorded", () => {
  const { to, speed } = partOf(new Library(), sounding(0.5), 2);
  assert.equal(to, 5);
  assert.equal(speed, 1);
});
