import assert from "node:assert/strict";
import { test } from "node:test";

import type { Clip, Sequence, Track } from "../connection/api.gen.ts";
import { numberAt } from "./animate.ts";
import {
  addTransition,
  blankClip,
  clipsOn,
  copyClipsBy,
  detachSound,
  duplicateClips,
  moveClips,
  moveTrack,
  nestClips,
  placeClips,
  removeClips,
  removeTrack,
  replaceFile,
  rollCut,
  setSpeed,
  slipClip,
  splitAt,
  splitClip,
  tracksOf,
  tracksToPlayThrough,
  trimClip,
  updateMarker,
  type Rules,
} from "./edits.ts";
import { endOf, frameAt } from "./time.ts";

const FPS = 30;
const rules: Rules = {
  fps: FPS,
  sourceLength: (clip) => (clip.content.type === "media" ? 20 : null),
};

function track(id: string, kind: Track["kind"]): Track {
  return {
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
  };
}

function media(on: string, start: number, duration: number, from = 5): Clip {
  return {
    ...blankClip(on, start, duration),
    content: {
      type: "media",
      asset: "assets/a.mp4",
      source_in: from,
      speed: 1,
      loop: false,
      step: null,
    },
  };
}

function title(on: string, start: number, duration: number): Clip {
  return {
    ...blankClip(on, start, duration),
    content: {
      type: "generated",
      component: "builtin/title",
      params: {},
      source_in: 0,
      length: null,
      seed: 0,
      step: null,
    },
  };
}

/** Three shots in a row, a title over the second, and music under it all. */
function film(): Sequence {
  return {
    name: null,
    tracks: [
      track("video", "visual"),
      track("overlay", "visual"),
      track("music", "audio"),
    ],
    clips: {
      a: media("video", 0, 4),
      b: media("video", 4, 3),
      c: media("video", 7, 5),
      name: title("overlay", 5, 1.5),
      bed: media("music", 0, 12, 0),
    },
    transitions: {},
    markers: { drop: { start: 7, duration: 0, label: "Drop", color: null } },
  };
}

const span = (sequence: Sequence, id: string) => [
  sequence.clips[id].start,
  endOf(sequence.clips[id]),
];

/** What every edit must leave true: no two clips of a track share a frame. */
function assertApart(sequence: Sequence) {
  for (const { id } of sequence.tracks) {
    const clips = clipsOn(sequence, id);
    clips.slice(1).forEach(([name, clip], index) => {
      assert.ok(
        frameAt(endOf(clips[index][1]), FPS) <= frameAt(clip.start, FPS),
        `${name} overlaps ${clips[index][0]} on ${id}`,
      );
    });
  }
}

test("a clip moved onto another goes to a track above instead", () => {
  const moved = moveClips(
    film(),
    ["name"],
    { seconds: -1, tracks: -1, kind: "visual" },
    rules,
  );
  assert.equal(moved.clips.name.track, "overlay");
  assert.deepEqual(span(moved, "name"), [4, 5.5]);
  assert.deepEqual(moved.clips.a, film().clips.a);
  assertApart(moved);
});

test("with no track free a new one is made on top", () => {
  const moved = moveClips(
    film(),
    ["b"],
    { seconds: 1, tracks: 1, kind: "visual" },
    rules,
  );
  assert.deepEqual(
    tracksOf(moved, "visual").map(({ id }) => id),
    ["video", "overlay", "video-3"],
  );
  assert.equal(moved.clips.b.track, "video-3");
  assert.equal(moved.tracks.at(-1)?.id, "music");
  assertApart(moved);
});

test("nothing moves before the start, and clips keep their distance", () => {
  const moved = moveClips(
    film(),
    ["b", "name"],
    { seconds: -9, tracks: 0, kind: "visual" },
    rules,
  );
  assert.equal(moved.clips.name.start - moved.clips.b.start, 1);
  assert.equal(moved.clips.b.start, 0);
  assertApart(moved);
});

test("inserting cuts what plays there and moves the rest on every track", () => {
  const { sequence, ids } = placeClips(
    film(),
    [{ id: "new", kind: "visual", clip: media("video", 5, 2) }],
    rules,
    true,
  );
  assert.deepEqual(ids, ["new"]);
  assert.deepEqual(span(sequence, "b"), [4, 5]);
  assert.deepEqual(span(sequence, "new"), [5, 7]);
  assert.deepEqual(span(sequence, "b-2"), [7, 9]);
  assert.deepEqual(span(sequence, "c"), [9, 14]);
  assert.deepEqual(span(sequence, "name"), [7, 8.5]);
  assert.equal(sequence.markers.drop.start, 9);
  assert.deepEqual(span(sequence, "bed"), [0, 12]);
  assertApart(sequence);
});

test("a trim stops at the neighbor, the source's ends, and one frame", () => {
  assert.deepEqual(span(trimClip(film(), "b", "start", 2, rules), "b"), [4, 7]);
  assert.deepEqual(span(trimClip(film(), "c", "end", 99, rules), "c"), [7, 22]);
  const least = trimClip(film(), "b", "end", 0, rules).clips.b;
  assert.equal(frameAt(least.duration, FPS), 1);
});

test("a trimmed start keeps the picture where it was", () => {
  const sequence = film();
  sequence.clips.b.layout.scale = {
    $keys: [
      { t: 0, v: 1, ease: "linear" },
      { t: 2, v: 2, ease: "linear" },
    ],
  };
  const before = numberAt(sequence.clips.b.layout.scale, 1.5);
  const { b } = trimClip(sequence, "b", "start", 5, rules).clips;
  assert.equal(b.content.source_in, 6);
  assert.equal(numberAt(b.layout.scale, 0.5), before);
});

test("a ripple trim closes up at either edge, and opens again", () => {
  for (const [edge, to] of [
    ["end", 6],
    ["start", 5],
  ] as const) {
    const shorter = trimClip(film(), "b", edge, to, rules, true);
    assert.deepEqual(span(shorter, "b"), [4, 6]);
    assert.deepEqual(span(shorter, "c"), [6, 11]);
    assertApart(shorter);
  }
  const longer = trimClip(film(), "a", "end", 6, rules, true);
  assert.deepEqual(span(longer, "a"), [0, 6]);
  assert.deepEqual(span(longer, "b"), [6, 9]);
  assert.deepEqual(span(longer, "name"), [7, 8.5]);
  assertApart(longer);
});

test("a split draws what the whole did, titles too", () => {
  const { sequence, ids } = splitClip(film(), "name", 5.5, rules);
  const [right] = ids;
  assert.deepEqual(span(sequence, "name"), [5, 5.5]);
  assert.deepEqual(span(sequence, right), [5.5, 6.5]);
  const { content } = sequence.clips[right];
  assert.equal(content.source_in, 0.5);
  assert.equal(content.type === "generated" && content.length, 1.5);
});

test("an effect goes on over a split, and starts over at a trimmed start", () => {
  const sequence = film();
  sequence.clips.b.effects = [
    {
      id: "push",
      component: "builtin/push-in",
      params: {},
      source_in: 0,
      length: null,
      enabled: true,
    },
  ];
  const split = splitClip(sequence, "b", 5, rules);
  const of = (id: string) => split.sequence.clips[id].effects[0];
  assert.deepEqual([of("b").source_in, of("b").length], [0, 3]);
  assert.deepEqual([of("b-2").source_in, of("b-2").length], [1, 3]);
  const [trimmed] = trimClip(sequence, "b", "start", 5, rules).clips.b.effects;
  assert.deepEqual([trimmed.source_in, trimmed.length], [0, null]);
});

test("a split hands the transition after it to the right part", () => {
  const joined = addTransition(
    film(),
    { left: "b", right: "c" },
    "builtin/dissolve",
    1,
    rules,
  ).sequence;
  const split = splitAt(joined, ["b"], 5, rules).sequence;
  assert.equal(Object.values(split.transitions)[0].left, "b-2");
});

test("splitting with nothing chosen cuts every unlocked track", () => {
  const sequence = film();
  sequence.tracks[2].locked = true;
  const { ids } = splitAt(sequence, [], 6, rules);
  assert.deepEqual(ids.toSorted(), ["b-2", "name-2"]);
});

test("a ripple delete closes the gap, a plain one leaves it", () => {
  assert.deepEqual(span(removeClips(film(), ["a"], rules), "b"), [4, 7]);
  const rippled = removeClips(film(), ["a"], rules, true);
  assert.deepEqual(span(rippled, "b"), [0, 3]);
  assert.deepEqual(span(rippled, "name"), [1, 2.5]);
  assert.equal(rippled.markers.drop.start, 3);
  assertApart(rippled);
});

test("a ripple never pushes a clip on another track into the one before", () => {
  const sequence = film();
  sequence.clips.early = title("overlay", 1, 3);
  const rippled = removeClips(sequence, ["a"], rules, true);
  assert.deepEqual(span(rippled, "early"), [1, 4]);
  assert.deepEqual(span(rippled, "name"), [4, 5.5]);
  assertApart(rippled);
});

test("a roll moves the cut and nothing else", () => {
  const rolled = rollCut(film(), "a", "b", 5, rules);
  assert.deepEqual(span(rolled, "a"), [0, 5]);
  assert.deepEqual(span(rolled, "b"), [5, 7]);
  assert.equal(rolled.clips.b.content.source_in, 6);
});

test("a slip stays inside the source", () => {
  assert.equal(slipClip(film(), "b", 2, rules).clips.b.content.source_in, 7);
  assert.equal(slipClip(film(), "b", -99, rules).clips.b.content.source_in, 0);
  assert.equal(slipClip(film(), "b", 99, rules).clips.b.content.source_in, 17);
});

test("a faster clip is shorter, a slower one stops at the next", () => {
  assert.deepEqual(span(setSpeed(film(), "b", 2, rules), "b"), [4, 5.5]);
  assert.deepEqual(span(setSpeed(film(), "b", 0.5, rules), "b"), [4, 7]);
});

test("a transition goes when its clips come apart", () => {
  const joined = addTransition(
    film(),
    { left: "a", right: "b" },
    "builtin/dissolve",
    1,
    rules,
  ).sequence;
  assert.equal(Object.keys(joined.transitions).length, 1);
  const apart = trimClip(joined, "a", "end", 3, rules);
  assert.deepEqual(apart.transitions, {});
  const together = moveClips(
    joined,
    ["a", "b", "c"],
    { seconds: 2, tracks: 0, kind: "visual" },
    rules,
  );
  assert.equal(Object.keys(together.transitions).length, 1);
});

test("a copy goes after what it copies, with its transitions", () => {
  const joined = addTransition(
    film(),
    { left: "a", right: "b" },
    "builtin/dissolve",
    1,
    rules,
  ).sequence;
  const { sequence, ids } = duplicateClips(joined, ["a", "b"], rules);
  assert.equal(ids.length, 2);
  assert.equal(sequence.clips[ids[0]].start, 7);
  assert.equal(Object.keys(sequence.transitions).length, 2);
  assertApart(sequence);
});

test("detached sound plays from a free audio track, and the video is silent", () => {
  const { sequence, ids } = detachSound(film(), "a", rules);
  assert.equal(sequence.clips.a.sound.muted, true);
  assert.equal(sequence.clips[ids[0]].sound.muted, false);
  assert.equal(sequence.clips[ids[0]].track, "audio-2");
});

test("nested clips keep their timing inside one clip", () => {
  const document = {
    format: 1 as const,
    title: "Film",
    canvas: { width: 1920, height: 1080, background: "#000000" },
    fps: FPS,
    main: "main",
    sequences: { main: film() },
    meta: {},
  };
  const nested = nestClips(document, "main", ["b", "name"], "Middle", rules);
  assert.equal(nested.clip, "middle");
  const { main, middle } = nested.document.sequences;
  assert.deepEqual(span(main, "middle"), [4, 7]);
  assert.deepEqual(span(middle, "name"), [1, 2.5]);
  assert.deepEqual(Object.keys(main.clips).toSorted(), [
    "a",
    "bed",
    "c",
    "middle",
  ]);
  assertApart(main);
});

test("tracks move among their own kind, and take their clips when they go", () => {
  const moved = moveTrack(film(), "overlay", 0);
  assert.deepEqual(
    moved.tracks.map(({ id }) => id),
    ["overlay", "video", "music"],
  );
  assert.deepEqual(Object.keys(removeTrack(film(), "video", rules).clips), [
    "name",
    "bed",
  ]);
});

test("a track plays through any audio track but those that come to it, and through none that is gone", () => {
  const sequence = film();
  const [music] = sequence.tracks.filter(({ kind }) => kind === "audio");
  const hits = { ...track("hits", "audio"), into: music.id };
  const siren = { ...track("siren", "audio"), into: "hits" };
  const tracks = [...sequence.tracks, hits, siren];
  const open = (id: string) =>
    tracksToPlayThrough(tracks, id).map((each) => each.id);
  assert.deepEqual(open("siren"), [music.id, "hits"]);
  assert.deepEqual(open("hits"), [music.id]);
  assert.deepEqual(open(music.id), []);

  const left = removeTrack({ ...sequence, tracks }, "hits", rules);
  assert.equal(left.tracks.find(({ id }) => id === "siren")?.into, null);
});

test("a locked track is left alone", () => {
  const sequence = film();
  sequence.tracks[0].locked = true;
  assert.equal(trimClip(sequence, "b", "end", 5, rules), sequence);
  assert.deepEqual(removeClips(sequence, ["b"], rules).clips, sequence.clips);
});

test("copies land by the rule of a move, with what is between them", () => {
  const { sequence } = addTransition(
    film(),
    { left: "a", right: "b" },
    "builtin/dissolve",
    0.5,
    rules,
  );
  const { sequence: copied, ids } = copyClipsBy(
    sequence,
    ["a", "b"],
    { seconds: 12, tracks: 0, kind: "visual" },
    rules,
  );
  assert.deepEqual(ids, ["a-2", "b-2"]);
  assert.deepEqual(span(copied, "a-2"), [12, 16]);
  assert.deepEqual(copied.clips.a, sequence.clips.a);
  assert.deepEqual(
    Object.values(copied.transitions).map(({ left, right }) => [left, right]),
    [
      ["a", "b"],
      ["a-2", "b-2"],
    ],
  );
  assertApart(copied);

  const over = copyClipsBy(
    sequence,
    ["a"],
    { seconds: 1, tracks: 0, kind: "visual" },
    rules,
  );
  assert.equal(over.sequence.clips["a-2"].track, "overlay");
  assertApart(over.sequence);
});

test("a marker changes alone, and one that is gone changes nothing", () => {
  const before = film();
  const after = updateMarker(before, "drop", { label: "Beat" });
  assert.deepEqual(after.markers.drop, {
    ...before.markers.drop,
    label: "Beat",
  });
  assert.equal(updateMarker(before, "none", { label: "Beat" }), before);
});

test("another file plays from the same place, and a short one shortens its clip", () => {
  const before = film();
  const long = replaceFile(before, ["a"], "assets/b.mp4", 30, rules).clips.a;
  assert.equal(long.duration, 4);
  assert.equal(long.content.source_in, 5);
  const short = replaceFile(before, ["a"], "assets/b.mp4", 3.01, rules).clips.a;
  assert.equal(short.content.source_in, 0);
  assert.equal(short.duration, 3);
  const still = replaceFile(before, ["a"], "assets/b.png", null, rules).clips.a;
  assert.equal(still.duration, 4);
});
