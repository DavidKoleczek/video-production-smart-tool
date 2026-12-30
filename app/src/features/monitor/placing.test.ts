import assert from "node:assert/strict";
import { test } from "node:test";

import type { Box } from "../../stage/protocol.ts";
import {
  boundsOf,
  clipUnder,
  cursorFor,
  linesOf,
  ratioOf,
  reachable,
  shiftedBox,
  shiftedPlace,
  snappedMove,
  STILL,
  turnOf,
} from "./placing.ts";

const canvas = { width: 1000, height: 500 };
const box = (
  x: number,
  y: number,
  width: number,
  height: number,
  rotation = 0,
): Box => ({ x, y, width, height, rotation });

test("the clip on top is the one a click takes, going by how it is turned", () => {
  const boxes = [
    { clip: "under", box: box(0, 0, 1000, 500) },
    { clip: "over", box: box(400, 200, 200, 20, 90) },
  ];
  assert.equal(clipUnder(boxes, { x: 500, y: 290 }), "over");
  assert.equal(clipUnder(boxes, { x: 590, y: 210 }), "under");
  assert.equal(clipUnder(boxes, { x: -5, y: 0 }), null);
});

test("a full picture scaled about its middle keeps its place", () => {
  const place = { x: 0.5, y: 0.5, scale: 1, rotation: 0 };
  assert.deepEqual(
    shiftedPlace(
      place,
      box(0, 0, 1000, 500),
      { ...STILL, ratio: 0.5, degrees: 30 },
      canvas,
    ),
    { x: 0.5, y: 0.5, scale: 0.5, rotation: 30 },
  );
});

test("words away from the clip's middle stay put as they grow", () => {
  const words = box(100, 400, 200, 50);
  const shift = { ...STILL, ratio: 2 };
  const place = shiftedPlace(
    { x: 0.5, y: 0.5, scale: 1, rotation: 0 },
    words,
    shift,
    canvas,
  );
  // The words' middle is 300 left of and 175 below the clip's, which is twice as far at twice the size.
  assert.deepEqual(place, { x: 0.8, y: 0.15, scale: 2, rotation: 0 });
  assert.deepEqual(shiftedBox(words, shift), box(0, 375, 400, 100));
});

test("a move snaps to the middle and to the edges, and says to which", () => {
  const lines = linesOf(canvas, 0, []);
  const start = boundsOf(box(100, 100, 200, 100));
  const middle = snappedMove(start, { x: 296, y: 20 }, lines, 6, null);
  assert.deepEqual(middle, {
    by: { x: 300, y: 20 },
    guides: { x: 500, y: null },
  });
  const edge = snappedMove(start, { x: -97, y: 0 }, lines, 6, null);
  assert.deepEqual(edge, { by: { x: -100, y: 0 }, guides: { x: 0, y: null } });
  const held = snappedMove(start, { x: 0, y: -98 }, lines, 6, "x");
  assert.deepEqual(held.guides, { x: null, y: null });
});

test("a corner pulled twice as far out makes it twice as large", () => {
  const center = { x: 500, y: 250 };
  assert.equal(ratioOf(center, { x: 600, y: 300 }, { x: 700, y: 350 }), 2);
  assert.equal(ratioOf(center, { x: 600, y: 300 }, { x: 300, y: 150 }), 0.01);
});

test("a turn goes the short way, stops at quarters, and takes even steps when held to them", () => {
  const center = { x: 0, y: 0 };
  const from = { x: -10, y: 1 };
  const to = { x: -10, y: -1 };
  const free = turnOf(center, from, to, 45, { step: null, reach: 2 });
  assert.ok(free > 0 && free < 15);
  assert.equal(
    turnOf(center, { x: 0, y: -10 }, { x: 10, y: -0.1 }, 0, {
      step: null,
      reach: 2,
    }),
    90,
  );
  assert.equal(
    turnOf(center, { x: 0, y: -10 }, { x: 4, y: -9 }, 2, {
      step: 15,
      reach: 2,
    }),
    28,
  );
});

test("a handle's cursor points the way it pulls", () => {
  const center = { x: 0, y: 0 };
  assert.equal(cursorFor(center, { x: -5, y: -5 }), "nwse-resize");
  assert.equal(cursorFor(center, { x: 5, y: -5 }), "nesw-resize");
  assert.equal(cursorFor(center, { x: 0, y: 5 }), "ns-resize");
});

test("a handle past the edge of the view is brought inside along its own line", () => {
  const area = { x: 0, y: 0, width: 100, height: 100 };
  const center = { x: 50, y: 50 };
  assert.deepEqual(reachable(center, { x: 150, y: 100 }, area), {
    x: 100,
    y: 75,
  });
  assert.deepEqual(reachable(center, { x: 20, y: 30 }, area), { x: 20, y: 30 });
  const away = { x: 200, y: 200 };
  assert.deepEqual(reachable({ x: 150, y: 50 }, away, area), away);
});
