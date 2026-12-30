import assert from "node:assert/strict";
import { test } from "node:test";

import { Schema } from "@tiptap/pm/model";

import { diffDocuments, diffTexts, piecesOf, type Range } from "./textDiff.ts";

const cut = (text: string, ranges: Range[]) =>
  ranges.map(({ from, to }) => text.slice(from, to));

test("texts differ in whole words", () => {
  const before = "I was twelve. Nobody believed it.";
  const after = "I was eleven. Hardly anybody believed it.";
  const diff = diffTexts(before, after);
  assert.deepEqual(cut(before, diff.before), ["twelve", "Nobody"]);
  assert.deepEqual(cut(after, diff.after), ["eleven", "Hardly anybody"]);
});

test("a text that only one has is all of the difference", () => {
  assert.deepEqual(diffTexts("", "New."), {
    before: [],
    after: [{ from: 0, to: 4 }],
  });
  assert.deepEqual(diffTexts("Same.", "Same."), { before: [], after: [] });
});

test("text that only became bold is a difference", () => {
  const schema = new Schema({
    nodes: {
      doc: { content: "paragraph+" },
      paragraph: { content: "text*" },
      text: {},
    },
    marks: { bold: {} },
  });
  const line = (...marks: string[]) =>
    schema.node("doc", null, [
      schema.node("paragraph", null, [
        schema.text("Hold "),
        schema.text(
          "wide",
          marks.map((mark) => schema.mark(mark)),
        ),
      ]),
    ]);
  assert.deepEqual(diffDocuments(line(), line("bold")).after, [
    { from: 6, to: 10 },
  ]);
  assert.deepEqual(diffDocuments(line(), line()).after, []);
});

test("a text is cut where the ranges over it start and end", () => {
  const ranges = [
    { from: 2, to: 5 },
    { from: 9, to: 20 },
  ];
  assert.deepEqual(piecesOf("abcdefgh", 3, ranges), [
    { text: "ab", isChanged: true },
    { text: "cdef", isChanged: false },
    { text: "gh", isChanged: true },
  ]);
  assert.deepEqual(piecesOf("abc", 30, ranges), [
    { text: "abc", isChanged: false },
  ]);
});
