import assert from "node:assert/strict";
import { test } from "node:test";

import { isSame, merge } from "./merge.ts";

type Doc = {
  title: string;
  clips: Record<string, { start: number; name: string }>;
  effects: { id: string; amount: number }[];
};

const base: Doc = {
  title: "Film",
  clips: { a: { start: 0, name: "A" }, b: { start: 4, name: "B" } },
  effects: [
    { id: "blur", amount: 1 },
    { id: "grain", amount: 2 },
  ],
};

test("changes to different fields and clips are both kept", () => {
  const ours = {
    ...base,
    clips: { ...base.clips, a: { start: 1, name: "A" } },
    effects: [{ id: "blur", amount: 5 }, base.effects[1]],
  };
  const theirs = {
    ...base,
    clips: { a: { start: 0, name: "Opening" }, c: { start: 9, name: "C" } },
    effects: [...base.effects, { id: "glow", amount: 3 }],
  };
  assert.deepEqual(merge(base, ours, theirs), {
    title: "Film",
    clips: { a: { start: 1, name: "Opening" }, c: { start: 9, name: "C" } },
    effects: [
      { id: "blur", amount: 5 },
      { id: "grain", amount: 2 },
      { id: "glow", amount: 3 },
    ],
  });
});

test("where both changed the same thing, ours stands", () => {
  const change = (title: string) => ({ ...base, title });
  assert.equal(merge(base, change("Ours"), change("Theirs")).title, "Ours");
});

test("undoing an older change keeps the newer ones", () => {
  const first = { ...base, title: "Trailer" };
  const second = { ...first, clips: { a: base.clips.a } };
  assert.deepEqual(merge(first, base, second), {
    ...base,
    clips: { a: base.clips.a },
  });
});

test("the order of fields makes no difference", () => {
  assert.ok(isSame({ a: 1, b: [2] }, { b: [2], a: 1 }));
  assert.ok(!isSame({ a: 1 }, { a: 1, b: undefined }));
});

test("a list keeps the order either of them gave it", () => {
  const effects = (...ids: string[]) => ids.map((id) => ({ id, amount: 1 }));
  const before = effects("blur", "grain");
  assert.deepEqual(
    merge(before, effects("blur", "grain"), effects("grain", "blur")),
    effects("grain", "blur"),
  );
  assert.deepEqual(
    merge(before, effects("grain", "blur"), effects("blur", "glow", "grain")),
    effects("grain", "blur", "glow"),
  );
});

test("keys and a constant are never mixed", () => {
  const keys = (v: number) => ({ $keys: [{ t: 0, v }] });
  assert.deepEqual(merge<unknown>(1, keys(2), 3), keys(2));
  assert.deepEqual(
    merge<unknown>(
      { type: "media", asset: "a" },
      { type: "media", asset: "b" },
      { type: "sequence", sequence: "s" },
    ),
    { type: "media", asset: "b" },
  );
});
