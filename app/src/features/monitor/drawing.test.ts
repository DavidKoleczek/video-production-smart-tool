import assert from "node:assert/strict";
import { test } from "node:test";

import {
  drawnOn,
  markBounds,
  markFrom,
  markPath,
  movedMark,
  notePlace,
  noteSpot,
  numberPlace,
} from "./drawing.ts";

test("a drag keeps its two ends, inside the frame, and a sketch the points between", () => {
  assert.deepEqual(drawnOn("box", [[0.1, 0.1]], [1.4, -0.2]), [
    [0.1, 0.1],
    [1, 0],
  ]);
  const sketch = drawnOn("sketch", [[0.1, 0.1]], [0.2, 0.2]);
  assert.equal(sketch.length, 2);
  assert.equal(drawnOn("sketch", sketch, [0.2005, 0.2]), sketch);
});

test("a click puts a round circle around the spot, whatever the tool", () => {
  const mark = markFrom("arrow", [[0.5, 0.5]], 2);
  assert.equal(mark.shape, "circle");
  const { left, right, top, bottom } = markBounds(mark);
  assert.ok(Math.abs((right - left) * 2 - (bottom - top)) < 1e-9);
  assert.equal(
    markFrom(
      "arrow",
      [
        [0.1, 0.1],
        [0.5, 0.5],
      ],
      2,
    ).shape,
    "arrow",
  );
});

test("a box is the same whichever corner it was drawn from", () => {
  const from = markPath(
    {
      shape: "box",
      points: [
        [0.5, 0.5],
        [0.1, 0.2],
      ],
    },
    100,
    100,
  );
  assert.equal(from, "M10,20h40v30h-40z");
});

test("a mark that is moved keeps its shape and stays on the frame", () => {
  const arrow = markFrom(
    "arrow",
    [
      [0.1, 0.5],
      [0.4, 0.2],
    ],
    2,
  );
  assert.deepEqual(movedMark(arrow, [0.2, 0.1]).points, [
    [0.3, 0.6],
    [0.6, 0.3],
  ]);
  assert.deepEqual(movedMark(arrow, [5, -5]).points, [
    [0.7, 0.3],
    [1, 0],
  ]);
});

test("a mark's number is off the mark, and on the frame", () => {
  const badge = { across: 20, down: 20 };
  const place = (
    shape: "box" | "arrow",
    from: [number, number],
    to: [number, number],
  ) => numberPlace({ shape, points: [from, to] }, 400, 200, badge);

  assert.deepEqual(place("box", [0.5, 0.5], [0.75, 0.8]), [197, 77]);
  assert.deepEqual(place("box", [0.5, 0.05], [0.75, 0.8]), [197, 10]);
  // It points right and down, so its number is to the left of its tail and above it.
  const [x, y] = place("arrow", [0.5, 0.5], [0.75, 0.9]);
  assert.ok(x + 20 <= 200 && y + 20 <= 100, `${x}, ${y}`);
  assert.deepEqual(place("arrow", [0, 0], [0.5, 0.5]), [0, 0]);
});

test("notes are one under the other, whatever is drawn between them", () => {
  const marks = (["note", "box", "note"] as const).map((shape) => ({ shape }));
  const [first, , second] = marks.map((_, index) => noteSpot(marks, index));
  assert.equal(first[0], second[0]);
  assert.ok(second[1] - first[1] >= 20 && second[1] - first[1] < 40);
});

test("an open note is beside its mark, and all of it in the view", () => {
  const size = { width: 800, height: 450 };
  const mark = (left: number, top: number, right: number, bottom: number) => ({
    left,
    top,
    right,
    bottom,
  });

  const under = notePlace(mark(100, 50, 200, 100), size);
  assert.deepEqual([under.left, under.top], [100, 108]);
  const over = notePlace(mark(700, 300, 780, 440), size);
  assert.deepEqual([over.left, over.top, over.bottom], [528, undefined, 178]);
  const beside = notePlace(mark(100, 20, 200, 440), size);
  assert.deepEqual([beside.left, beside.top], [208, 20]);
  assert.equal(notePlace(mark(500, 20, 700, 440), size).left, 228);

  // Nowhere around it, scrolled out of the view, and in a view smaller than a note usually is.
  for (const [place, view] of [
    [notePlace(mark(5, 5, 795, 445), size), size],
    [notePlace(mark(100, -300, 200, -200), size), size],
    [notePlace(mark(100, 900, 200, 950), size), size],
    [
      notePlace(mark(20, 20, 80, 60), { width: 240, height: 100 }),
      { width: 240, height: 100 },
    ],
  ] as const) {
    const top =
      place.top ?? view.height - (place.bottom ?? 0) - place.maxHeight;
    assert.ok(place.left >= 0 && place.left + place.width <= view.width);
    assert.ok(top >= 0 && top + place.maxHeight <= view.height);
    assert.ok(place.maxHeight >= Math.min(100, view.height - 16));
  }
});
