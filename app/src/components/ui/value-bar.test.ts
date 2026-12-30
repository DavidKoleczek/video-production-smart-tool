import assert from "node:assert/strict";
import { test } from "node:test";

import { barGeometry } from "./value-bar.ts";

test("unipolar ranges fill from the left edge without an origin tick", () => {
  assert.deepEqual(barGeometry(0, 0, 100), {
    left: 0,
    width: 0,
    originAt: null,
    edgeAt: 0,
    side: "none",
  });
  assert.deepEqual(barGeometry(65, 0, 100), {
    left: 0,
    width: 65,
    originAt: null,
    edgeAt: 65,
    side: "right",
  });
  assert.deepEqual(barGeometry(150, 0, 100), {
    left: 0,
    width: 100,
    originAt: null,
    edgeAt: 100,
    side: "right",
  });
});

test("ranges crossing zero default to a bipolar fill anchored at zero", () => {
  assert.deepEqual(barGeometry(0, -100, 100), {
    left: 50,
    width: 0,
    originAt: 50,
    edgeAt: 50,
    side: "none",
  });
  assert.deepEqual(barGeometry(40, -100, 100), {
    left: 50,
    width: 20,
    originAt: 50,
    edgeAt: 70,
    side: "right",
  });
  assert.deepEqual(barGeometry(-30, -100, 100), {
    left: 35,
    width: 15,
    originAt: 50,
    edgeAt: 35,
    side: "left",
  });
});

test("asymmetric bipolar ranges place the origin tick proportionally", () => {
  const atZero = barGeometry(0, -40, 10);
  assert.equal(atZero.originAt, 80);
  assert.equal(atZero.width, 0);
  assert.equal(atZero.side, "none");

  const boosted = barGeometry(5, -40, 10);
  assert.equal(boosted.left, 80);
  assert.equal(boosted.width, 10);
  assert.equal(boosted.side, "right");

  const cut = barGeometry(-20, -40, 10);
  assert.equal(cut.left, 40);
  assert.equal(cut.width, 40);
  assert.equal(cut.side, "left");
});

test("explicit origin anchors a positive range around that value", () => {
  assert.deepEqual(barGeometry(150, 0, 200, 100), {
    left: 50,
    width: 25,
    originAt: 50,
    edgeAt: 75,
    side: "right",
  });
  assert.deepEqual(barGeometry(50, 0, 200, 100), {
    left: 25,
    width: 25,
    originAt: 50,
    edgeAt: 25,
    side: "left",
  });
});
