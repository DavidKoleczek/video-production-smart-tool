import assert from "node:assert/strict";
import { test } from "node:test";

import type { Clip, Sequence } from "../../connection/api.gen.ts";
import { blankClip } from "../../timeline/edits.ts";
import { snap, targetsOf } from "./snapping.ts";

const clip = (start: number, duration: number): Clip => ({
  ...blankClip("video", start, duration),
  content: { type: "sequence", sequence: "other", source_in: 0 },
});

const sequence: Sequence = {
  name: null,
  tracks: [],
  clips: { a: clip(0, 2), b: clip(5, 2) },
  transitions: {},
  markers: {
    beat: { start: 9, duration: 0, label: "", color: null },
    scene: { start: 10, duration: 5, label: "", color: null },
  },
};

const around = {
  playhead: 3,
  range: { from: null, to: 8 },
  cues: [6.5],
};

test("everything is a target but what is dragged", () => {
  const at = (without: string[]) =>
    targetsOf(sequence, around, new Set(without))
      .map((target) => target.at)
      .toSorted((a, b) => a - b);
  assert.deepEqual(at([]), [0, 0, 2, 3, 5, 6.5, 7, 8, 9, 10, 15]);
  assert.deepEqual(at(["b", "scene"]), [0, 0, 2, 3, 6.5, 8, 9]);
});

test("the edge that is nearest decides", () => {
  const targets = targetsOf(sequence, around, new Set(["a"]));
  assert.deepEqual(snap([2.8, 4.95], targets, 0.3), { by: 5 - 4.95, at: 5 });
  assert.equal(snap([4, 6], targets, 0.3), null);
});

test("of two as near, the playhead comes before an edge", () => {
  const targets = targetsOf(sequence, { ...around, playhead: 5 });
  assert.equal(targets.filter(({ at }) => at === 5).length, 2);
  assert.deepEqual(
    snap(
      [4],
      [
        { at: 3.9, rank: 2 },
        { at: 4.1, rank: 0 },
      ],
      1,
    )?.at,
    4.1,
  );
});
