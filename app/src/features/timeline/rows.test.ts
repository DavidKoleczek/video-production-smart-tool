import assert from "node:assert/strict";
import { test } from "node:test";

import type { Clip, Sequence, Track } from "../../connection/api.gen.ts";
import { blankClip } from "../../timeline/edits.ts";
import {
  indexAt,
  isSameLayout,
  LEAST_HEIGHT,
  layoutOf,
  placeOf,
  rowAt,
  slotAt,
} from "./rows.ts";

const track = (id: string, kind: Track["kind"], height?: number): Track => ({
  id,
  kind,
  name: null,
  hidden: false,
  muted: false,
  solo: false,
  locked: false,
  gain_db: 0,
  duck: null,
  into: null,
  height: height ?? null,
  effects: [],
});

const shot: Clip = {
  ...blankClip("video", 0, 4),
  content: {
    type: "media",
    asset: "assets/a.mp4",
    source_in: 0,
    speed: 1,
    loop: false,
    step: null,
  },
};

const sequence: Sequence = {
  name: null,
  tracks: [
    track("video", "visual"),
    track("over", "visual"),
    track("titles", "visual", 50),
    track("voice", "audio"),
    track("music", "audio"),
  ],
  clips: { shot },
  transitions: {},
  markers: {},
};

const layout = layoutOf(sequence);
const middle = (id: string) => {
  const row = layout.rows.find((each) => each.track.id === id)!;
  return row.top + row.height / 2;
};

test("the topmost layer is the first row, and sound is under the pictures", () => {
  assert.deepEqual(
    layout.rows.map(({ track }) => track.id),
    ["titles", "over", "video", "voice", "music"],
  );
  assert.equal(layout.rows[3].top, layout.divider);
  assert.equal(rowAt(layout, middle("voice"))?.track.id, "voice");
  assert.equal(rowAt(layout, 1), null);
});

test("a row is as high as what is on it needs, until it is given a height", () => {
  assert.deepEqual(
    layout.rows.map(({ height }) => height),
    [50, LEAST_HEIGHT, 64, LEAST_HEIGHT, LEAST_HEIGHT],
  );
  assert.ok(
    isSameLayout(layout, layoutOf({ ...sequence, clips: { b: shot } })),
  );
  assert.ok(!isSameLayout(layout, layoutOf({ ...sequence, clips: {} })));
});

test("a height is the track of a kind there, or one more over the top and under the bottom", () => {
  assert.equal(indexAt(layout, "visual", middle("video")), 0);
  assert.equal(indexAt(layout, "visual", middle("titles")), 2);
  assert.equal(indexAt(layout, "visual", 3), 3);
  assert.equal(indexAt(layout, "visual", middle("music")), 0);
  assert.equal(indexAt(layout, "audio", middle("music")), 1);
  assert.equal(indexAt(layout, "audio", middle("titles")), 0);
  assert.equal(indexAt(layout, "audio", layout.height - 1), 2);
});

test("a clip on a track that is not there yet shows where its row will be", () => {
  assert.ok(placeOf(layout, "video-4", "visual").isNew);
  assert.ok(placeOf(layout, "video-4", "visual").top < layout.rows[0].top);
  assert.ok(placeOf(layout, "audio-3", "audio").top > middle("music"));
  assert.ok(!placeOf(layout, "video", "visual").isNew);
});

test("a header goes between the rows it is held over", () => {
  // Rows are from the top down, and tracks of pictures from the bottom up.
  assert.equal(slotAt(layout, "video", 0)?.index, 2);
  assert.equal(slotAt(layout, "titles", middle("video") + 1)?.index, 0);
  assert.equal(slotAt(layout, "over", middle("over") + 1)?.index, 1);
  assert.equal(slotAt(layout, "voice", 1e3)?.index, 1);
  assert.equal(slotAt(layout, "gone", 0), null);
});
