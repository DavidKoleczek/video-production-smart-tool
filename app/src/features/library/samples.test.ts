import assert from "node:assert/strict";
import { test } from "node:test";

import type { Component } from "../../connection/api.gen.ts";
import { evaluate } from "../../timeline/evaluate.ts";
import { lengthOfReel, reelOf, SHAPE, sheetOf } from "./samples.ts";

function component(
  ref: string,
  kind: Component["kind"],
  duration: number | null = null,
): Component {
  return {
    format: 1,
    kind,
    medium: "picture",
    title: ref,
    description: "",
    category: null,
    runtime: "module",
    entry: "index.js",
    duration,
    params: [],
    ref,
    directory: "",
    problem: null,
  };
}

const TITLE = component("builtin/title", "generator", 6);
const WIPE = component("builtin/wipe", "transition", 1);

test("each component is on the sheet where its tile is, at a moment of its own", () => {
  const height = 900;
  const sheet = sheetOf(
    [TITLE, WIPE],
    [
      { ref: "builtin/title", x: 8, y: 100, width: 120 },
      { ref: "builtin/wipe", x: 136, y: 100, width: 120 },
    ],
    height,
  );
  const width = height * SHAPE;
  const { layout } = sheet.sequences.main.clips["builtin-wipe"];
  const [x, y, scale] = [layout.x, layout.y, layout.scale] as number[];
  assert.ok(Math.abs(x * width - (scale * width) / 2 - 136) < 1e-6);
  assert.ok(Math.abs(y * height - (scale * height) / 2 - 100) < 1e-6);

  const { rows } = evaluate(sheet, "main", 0, 0);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].layers[0].nested?.time, 3);
  assert.notEqual(rows[1].layers[0].nested?.rows[0].turn, null);
});

test("a tile that is not there is left out", () => {
  const sheet = sheetOf([TITLE, WIPE], [], 900);
  assert.deepEqual(sheet.sequences.main.clips, {});
});

test("a transition's reel shows both sides around it", () => {
  const reel = reelOf(WIPE);
  const length = lengthOfReel(reel);
  const at = (time: number) =>
    evaluate(reel, "main", time, 0).rows[0].layers.map(({ id }) => id);
  assert.deepEqual(at(0), ["from"]);
  assert.deepEqual(at(length / 2), ["from", "to"]);
  assert.deepEqual(at(length - 0.1), ["to"]);
});
