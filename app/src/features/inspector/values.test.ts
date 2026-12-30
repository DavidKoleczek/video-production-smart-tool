import assert from "node:assert/strict";
import { test } from "node:test";

import type { Parameter } from "../../connection/api.gen.ts";
import {
  colorsOf,
  fitsSideBySide,
  grouped,
  MIXED,
  parseColor,
  parseJson,
  rangeOf,
  shared,
  withParam,
} from "./values.ts";

const parameter = (rest: Partial<Parameter>): Parameter => ({
  id: "size",
  label: "Size",
  type: "number",
  default: 10,
  description: null,
  group: null,
  animatable: true,
  unit: null,
  min: null,
  max: null,
  soft_min: null,
  soft_max: null,
  step: null,
  multiline: false,
  choices: [],
  accepts: [],
  ...rest,
});

test("a value back at its default is left out, and one that changes over time never is", () => {
  const size = parameter({});
  assert.deepEqual(withParam({ other: 1 }, size, 12), { other: 1, size: 12 });
  assert.deepEqual(withParam({ other: 1, size: 12 }, size, 10), { other: 1 });
  const keys = { $keys: [{ t: 0, v: 10, ease: "linear" as const }] };
  assert.deepEqual(withParam({}, size, keys), { size: keys });
  const list = parameter({ id: "points", type: "json", default: [1, 2] });
  assert.deepEqual(withParam({ points: [3] }, list, [1, 2]), {});
});

test("values that differ are mixed", () => {
  assert.equal(shared([1, 1, 1]), 1);
  assert.equal(shared([1, 2]), MIXED);
  assert.deepEqual(
    shared([
      [0, 1],
      [0, 1],
    ]),
    [0, 1],
  );
});

test("headings keep their order, after what has none", () => {
  const groups = grouped([
    parameter({ id: "a", group: "Text" }),
    parameter({ id: "b" }),
    parameter({ id: "c", group: "Style" }),
    parameter({ id: "d", group: "Text" }),
  ]);
  assert.deepEqual(
    groups.map(({ group, members }) => [group, members.map(({ id }) => id)]),
    [
      [null, ["b"]],
      ["Text", ["a", "d"]],
      ["Style", ["c"]],
    ],
  );
});

test("a number's slider goes by its soft range, and its step by how wide that is", () => {
  const size = rangeOf(parameter({ min: 0, soft_max: 200 }));
  assert.deepEqual(size, {
    min: 0,
    max: Infinity,
    softMin: 0,
    softMax: 200,
    step: 1,
  });
  assert.equal(rangeOf(parameter({ min: 0, max: 1 })).step, 0.01);
  assert.equal(rangeOf(parameter({})).step, 1);
});

test("a color is read however it is typed, and refused when it is not one", () => {
  assert.equal(parseColor("FA0"), "#ffaa00");
  assert.equal(parseColor("#12161C80"), "#12161c80");
  assert.equal(parseColor("red"), null);
});

test("the colors of a video come with the most used first", () => {
  const clip = (color: string) => ({ content: { params: { color } } });
  const document = {
    canvas: { background: "#000000" },
    sequences: {
      main: { clips: { a: clip("#FF0000"), b: clip("#ff0000"), c: clip("x") } },
    },
  };
  assert.deepEqual(colorsOf(document as never), ["#ff0000", "#000000"]);
});

test("choices go side by side only while they are few and short", () => {
  const choices = (...labels: string[]) =>
    labels.map((label) => ({ value: label, label }));
  assert.ok(fitsSideBySide(choices("Left", "Center", "Right")));
  assert.ok(!fitsSideBySide(choices("a", "b", "c", "d", "e")));
  assert.ok(!fitsSideBySide(choices("Slide from the left", "Fade")));
});

test("what is not JSON yet says why", () => {
  assert.deepEqual(parseJson("[1, 2]"), { value: [1, 2] });
  assert.ok("problem" in parseJson("[1, "));
});
