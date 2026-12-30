import assert from "node:assert/strict";
import { test } from "node:test";

import { readRate } from "./rates.ts";

test("a rate is read as it is typed, and refused when no video can have it", () => {
  const typed = ["24", " 23.976 ", "29,97", "59.94 fps", "12.", "120", "240"];
  assert.deepEqual(
    typed.map(readRate),
    [24, 23.976, 29.97, 59.94, 12, 120, 240],
  );
  // The exact fraction comes to the rate that stands for it.
  assert.equal(readRate("29.97002997"), 29.97);
  for (const text of [
    "",
    "0",
    "0.5",
    "241",
    "-30",
    "fast",
    "1e2",
    "30/1.001",
  ]) {
    assert.equal(readRate(text), null, text);
  }
});
