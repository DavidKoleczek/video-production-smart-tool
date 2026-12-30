import assert from "node:assert/strict";
import { test } from "node:test";

import type { Clip, VideoDocument } from "../../connection/api.gen.ts";
import { blankClip } from "../../timeline/edits.ts";
import { alignedTime, changesBetween } from "./review.ts";

function clip(track: string, start: number, duration: number): Clip {
  return {
    ...blankClip(track, start, duration),
    content: {
      type: "media",
      asset: "assets/city.mp4",
      source_in: 0,
      speed: 1,
      loop: false,
      step: null,
    },
  };
}

function video(
  clips: Record<string, Clip>,
  nested: Record<string, Record<string, Clip>> = {},
): VideoDocument {
  const sequence = (of: Record<string, Clip>) => ({
    name: null,
    tracks: ["v1", "v2"].map((id) => ({
      id,
      kind: "visual" as const,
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
    })),
    clips: of,
    transitions: {},
    markers: {},
  });
  return {
    format: 1,
    title: "A video",
    canvas: { width: 1920, height: 1080, background: "#000000" },
    fps: 30,
    main: "main",
    sequences: {
      main: sequence(clips),
      ...Object.fromEntries(
        Object.entries(nested).map(([id, of]) => [id, sequence(of)]),
      ),
    },
    meta: {},
  };
}

const KNOWN = { assets: new Map(), components: new Map() };

test("changes in nested sequences come after those of the main one, and what is about the video once", () => {
  const before = video(
    { a: clip("v1", 0, 4) },
    { intro: { b: clip("v1", 0, 2) } },
  );
  const after = {
    ...video({ a: clip("v1", 0, 3) }, { intro: { b: clip("v1", 1, 2) } }),
    title: "Another title",
  };
  assert.deepEqual(
    changesBetween(before, after, KNOWN).map(({ sequence, what, id }) => [
      sequence,
      what,
      id,
    ]),
    [
      ["main", "clip", "a"],
      ["main", "video", "video"],
      ["intro", "clip", "b"],
    ],
  );
});

test("a sequence only one of the two has is not gone through", () => {
  const before = video({});
  const after = video({}, { intro: { b: clip("v1", 0, 2) } });
  assert.deepEqual(changesBetween(before, after, KNOWN), []);
});

test("clips that only moved along are one change, beside what moved them", () => {
  const before = video({
    a: clip("v1", 0, 4),
    b: clip("v1", 4, 2),
    c: clip("v1", 6, 2),
  });
  const after = video({
    a: clip("v1", 0, 3),
    b: clip("v1", 3, 2),
    c: clip("v1", 5, 2),
  });
  assert.deepEqual(
    changesBetween(before, after, KNOWN).map(({ name, detail, ids }) => [
      name,
      detail,
      ids,
    ]),
    [
      ["city", "1 s shorter", ["a"]],
      ["2 clips", "1 s earlier", ["b", "c"]],
    ],
  );
});

test("the same picture is found where its clip went", () => {
  const from = video({
    a: clip("v1", 0, 4),
    title: clip("v2", 4, 2),
    b: clip("v1", 4, 4),
  });
  const to = video({
    a: clip("v1", 0, 2),
    title: clip("v2", 0, 2),
    b: clip("v1", 2, 4),
  });
  assert.equal(alignedTime(from, to, "main", 1), 1);
  assert.equal(alignedTime(from, to, "main", 5), 3);
  // Cut out of the other one, so there is no such picture to go to.
  assert.equal(alignedTime(from, to, "main", 3), 3);
  assert.equal(alignedTime(from, to, "gone", 5), 5);
});

test("scenes that moved along with their clips are not told one by one", () => {
  const withScene = (document: VideoDocument, start: number, label: string) => {
    document.sequences.main.markers.scene = {
      start,
      duration: 2,
      label,
      color: null,
    };
    return document;
  };
  const known = { assets: new Map(), components: new Map() };
  const before = withScene(video({ a: clip("v1", 4, 2) }), 4, "Harbor");
  const along = withScene(video({ a: clip("v1", 3, 2) }), 3, "Harbor");
  assert.deepEqual(
    changesBetween(before, along, known).map(({ id }) => id),
    ["a"],
  );
  const alone = withScene(video({ a: clip("v1", 4, 2) }), 3, "Harbor");
  assert.deepEqual(
    changesBetween(before, alone, known).map(({ what, detail }) => [
      what,
      detail,
    ]),
    [["marker", "1 s earlier"]],
  );
});
