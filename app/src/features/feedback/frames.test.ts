import assert from "node:assert/strict";
import { test } from "node:test";

import type { Mark, Reference } from "../../connection/api.gen.ts";
import {
  carriedOver,
  frameIn,
  hasNotes,
  numbersFrom,
  numbersLabel,
  placeWithout,
  withAdded,
  withChanged,
  withMark,
  withoutMark,
} from "./frames.ts";

const FPS = 30;

const mark = (note = ""): Mark => ({
  shape: "box",
  points: [
    [0.1, 0.1],
    [0.2, 0.2],
  ],
  note,
});

const moment = (start: number, sequence = "main"): Reference => ({
  kind: "moment",
  id: null,
  sequence,
  start,
  end: null,
  label: `${start} s`,
  marks: [],
  revision: null,
});

test("marks on several frames are kept in the order the frames were marked", () => {
  const one = withMark([], moment(5), mark("a"), FPS);
  const two = withMark(one.frames, moment(2), mark("b"), FPS);
  // Less than half a frame away, so the same picture.
  const three = withMark(two.frames, moment(5.01), mark("c"), FPS);
  const other = withMark(three.frames, moment(5, "group"), mark("d"), FPS);

  assert.deepEqual(
    [one, two, three, other].map(({ place }) => place),
    [
      { frame: 0, mark: 0 },
      { frame: 1, mark: 0 },
      { frame: 0, mark: 1 },
      { frame: 2, mark: 0 },
    ],
  );
  assert.deepEqual(
    other.frames.map(({ marks }) => marks.map(({ note }) => note)),
    [["a", "c"], ["b"], ["d"]],
  );
  assert.deepEqual(numbersFrom(other.frames), [1, 3, 4]);
  assert.equal(frameIn(other.frames, "main", 2, FPS), 1);
  assert.equal(frameIn(other.frames, "main", 2.04, FPS), -1);
  assert.equal(frameIn(other.frames, "group", 2, FPS), -1);
});

test("a frame goes with its last mark, and those after it move up", () => {
  const { frames } = withMark(
    withMark([], moment(5), mark("a"), FPS).frames,
    moment(2),
    mark("b"),
    FPS,
  );
  const changed = withChanged(frames, { frame: 1, mark: 0 }, (each) => ({
    ...each,
    note: "c",
  }));

  const left = withoutMark(changed, { frame: 0, mark: 0 });

  assert.deepEqual(
    left.map(({ start, marks }) => [start, marks[0].note]),
    [[2, "c"]],
  );
  assert.deepEqual(numbersFrom(left), [1]);
  assert.equal(frames[1].marks[0].note, "b");
});

test("a mark is found again once another is gone", () => {
  let frames = withMark([], moment(5), mark("a"), FPS).frames;
  frames = withMark(frames, moment(2), mark("b"), FPS).frames;
  frames = withMark(frames, moment(2), mark("c"), FPS).frames;
  const [a, b, c] = [
    { frame: 0, mark: 0 },
    { frame: 1, mark: 0 },
    { frame: 1, mark: 1 },
  ];

  // The first frame goes with its one mark, and the second keeps the other of its two.
  assert.deepEqual(placeWithout(c, a, frames), { frame: 0, mark: 1 });
  assert.deepEqual(placeWithout(c, b, frames), { frame: 1, mark: 0 });
  assert.deepEqual(placeWithout(b, c, frames), b);
  assert.deepEqual(placeWithout(a, b, frames), a);
  assert.equal(placeWithout(b, b, frames), null);
});

test("a message has every marked frame once, as it is now, until it is marked no more", () => {
  const one = withMark([], moment(5), mark("a"), FPS).frames;
  const two = withMark(one, moment(2), mark("b"), FPS).frames;
  const own = withMark([], moment(5), mark("sent elsewhere"), FPS).frames;
  const notes = (frames: { marks: Mark[] }[]) =>
    frames.map(({ marks }) => marks.map(({ note }) => note).join());

  const message = withAdded(withAdded(own, one), two);
  const changed = withChanged(two, { frame: 0, mark: 0 }, () => mark("c"));
  const left = withoutMark(changed, { frame: 1, mark: 0 });

  assert.deepEqual(notes(message), ["sent elsewhere", "a", "b"]);
  assert.deepEqual(notes(carriedOver(message, two, changed)), [
    "sent elsewhere",
    "c",
    "b",
  ]);
  assert.deepEqual(
    notes(carriedOver(carriedOver(message, two, changed), changed, left)),
    ["sent elsewhere", "c"],
  );
  // One with none of what changed is the same one, so there is nothing to save.
  assert.equal(carriedOver(own, two, changed), own);
});

test("a mark says something once there is more than space in its note", () => {
  const { frames } = withMark([], moment(1), mark("  \n"), FPS);
  assert.equal(hasNotes(frames), false);
  assert.equal(
    hasNotes(withChanged(frames, { frame: 0, mark: 0 }, () => mark("Larger"))),
    true,
  );
});

test("several marks are named by their first and last number", () => {
  assert.equal(numbersLabel(3, 1), "3");
  assert.equal(numbersLabel(3, 2), "3-4");
});
