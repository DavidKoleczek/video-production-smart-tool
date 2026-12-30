import assert from "node:assert/strict";
import { test } from "node:test";

import type { Sequence, Track } from "../../connection/api.gen.ts";
import { blankClip, type Kind, type Rules } from "../../timeline/edits.ts";
import { arrive, type Arrival } from "./arriving.ts";

const rules: Rules = { fps: 30, sourceLength: () => 10 };

const track = (id: string, kind: Track["kind"]): Track => ({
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
  height: null,
  effects: [],
});

const arrival = (id: string, kind: Kind, duration: number): Arrival => ({
  id,
  kind,
  clip: {
    ...blankClip("", 0, duration),
    content: {
      type: "media",
      asset: `assets/${id}`,
      source_in: 0,
      speed: 1,
      loop: false,
      step: null,
    },
  },
});

const empty: Sequence = {
  name: null,
  tracks: [track("video", "visual"), track("voice", "audio")],
  clips: {},
  transitions: {},
  markers: {},
};

const places = ({ clips }: Sequence) =>
  Object.fromEntries(
    Object.entries(clips).map(([id, clip]) => [id, [clip.track, clip.start]]),
  );

test("things of a kind go one after the other, and kinds side by side", () => {
  const { sequence } = arrive(
    empty,
    [
      arrival("one", "visual", 2),
      arrival("said", "audio", 5),
      arrival("two", "visual", 3),
    ],
    { time: 1, tracks: { visual: "video", audio: "voice" } },
    rules,
  );
  assert.deepEqual(places(sequence), {
    one: ["video", 1],
    said: ["voice", 1],
    two: ["video", 3],
  });
});

test("over the top row they get one new track together", () => {
  const { sequence } = arrive(
    empty,
    [arrival("one", "visual", 2), arrival("two", "visual", 3)],
    { time: 0, tracks: { visual: null, audio: null } },
    rules,
  );
  assert.deepEqual(places(sequence), {
    one: ["video-2", 0],
    two: ["video-2", 2],
  });
  assert.deepEqual(
    sequence.tracks.map(({ id }) => id),
    ["video", "video-2", "voice"],
  );
});

test("nothing that is there is covered", () => {
  const first = arrive(
    empty,
    [arrival("one", "visual", 4)],
    { time: 0, tracks: { visual: "video", audio: null } },
    rules,
  ).sequence;
  const { sequence } = arrive(
    first,
    [arrival("one", "visual", 4)],
    { time: 2, tracks: { visual: "video", audio: null } },
    rules,
  );
  assert.deepEqual(places(sequence), {
    one: ["video", 0],
    "one-2": ["video-2", 2],
  });
});
