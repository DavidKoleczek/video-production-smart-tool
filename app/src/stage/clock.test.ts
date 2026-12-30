import assert from "node:assert/strict";
import { test } from "node:test";

import { Clock } from "./clock.ts";

test("clock falls back to the page clock if the audio context stops running", async () => {
  const fakeContext = {
    currentTime: 10,
    state: "running" as AudioContextState,
    getOutputTimestamp() {
      return {
        contextTime: this.currentTime,
        performanceTime: performance.now(),
      };
    },
  };
  const clock = new Clock(fakeContext as unknown as AudioContext, 2, 1);

  fakeContext.currentTime = 10.2;
  assert.ok(clock.time > 2.1);

  // Audio device stalls or suspends mid-playback.
  const before = clock.time;
  fakeContext.state = "suspended";
  assert.equal(clock.time, before);

  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.ok(clock.time > before + 0.02);
});
