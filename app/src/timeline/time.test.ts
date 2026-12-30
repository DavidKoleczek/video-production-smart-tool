import assert from "node:assert/strict";
import { test } from "node:test";

import { parseTime, timecode, timeOf } from "./time.ts";

test("a timecode counts the frames of the whole rate an NTSC rate is just under", () => {
  assert.equal(timecode(timeOf(24, 23.976), 23.976), "0:01:00");
  assert.equal(timecode(timeOf(59, 59.94), 59.94), "0:00:59");
  assert.equal(timecode(timeOf(1800, 29.97), 29.97), "1:00:00");
  assert.equal(timecode(60, 24), "1:00:00");
  assert.equal(timecode(3600.5, 30), "1:00:00:15");
});

test("a second is a second in a rate it has no whole number of frames in", () => {
  assert.equal(timecode(60, 12.5), "1:00:00");
  assert.equal(timecode(3600, 7.5), "1:00:00:00");
  // The first second has 13 frames, and the next 12.
  assert.equal(timecode(timeOf(12, 12.5), 12.5), "0:00:12");
  assert.equal(timecode(timeOf(13, 12.5), 12.5), "0:01:00");
});

test("a timecode typed back is the frame it was written for", () => {
  for (const fps of [1, 7.3, 12, 12.5, 23.976, 24, 29.97, 59.94, 120, 240]) {
    for (let frame = 0; frame < fps * 130; frame += 1) {
      const time = timeOf(frame, fps);
      assert.equal(parseTime(timecode(time, fps), fps), time, `${fps}`);
    }
  }
});
