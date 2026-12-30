import assert from "node:assert/strict";
import { test } from "node:test";

import type { Clip, VideoDocument } from "../../connection/api.gen.ts";
import { blankClip } from "../../timeline/edits.ts";
import { usedParts } from "./tree.ts";
import { usesOf } from "./uses.ts";

const shot: Clip = {
  ...blankClip("video", 0, 2),
  content: {
    type: "media",
    asset: "assets/city.mp4",
    source_in: 1,
    speed: 2,
    loop: false,
    step: null,
  },
};
const drawn: Clip = {
  ...blankClip("video", 2, 4),
  content: {
    type: "generated",
    component: "builtin/exposure",
    params: {
      drawings: [
        "assets/one.png",
        { file: "assets/two.png" },
        "assets/one.png",
      ],
      title: "Not a file",
    },
    source_in: 0,
    length: null,
    seed: 0,
    step: null,
  },
};
const document: VideoDocument = {
  format: 1,
  title: "",
  canvas: { width: 1920, height: 1080, background: "#000000" },
  fps: 30,
  main: "main",
  sequences: {
    main: {
      name: null,
      tracks: [],
      clips: { shot, drawn },
      transitions: {},
      markers: {},
    },
  },
  meta: {},
};

test("a clip uses the part of a file that it plays, at its speed", () => {
  assert.deepEqual(usesOf(document).get("assets/city.mp4"), [
    { sequence: "main", clip: "shot", from: 1, to: 5 },
  ]);
});

test("a file set on a component is used once by its clip, and as a whole", () => {
  const uses = usesOf(document);
  assert.deepEqual([...uses.keys()].toSorted(), [
    "assets/city.mp4",
    "assets/one.png",
    "assets/two.png",
  ]);
  const one = uses.get("assets/one.png") ?? [];
  assert.equal(one.length, 1);
  assert.deepEqual(usedParts(one, 12), [[0, 1]]);
});
