import assert from "node:assert/strict";
import { test } from "node:test";

import { copyName, freeName, topmost, withinAny } from "./paths.ts";

test("a folder stands for everything in it, and not for what only starts like it", () => {
  assert.deepEqual(
    topmost(["assets/a/b/c.mp4", "assets/a b.mp4", "assets/a", "assets/a/b"]),
    ["assets/a b.mp4", "assets/a"],
  );
  assert.equal(withinAny("assets/a/b/c.mp4", new Set(["assets/a"])), true);
  assert.equal(withinAny("assets/a b.mp4", new Set(["assets/a"])), false);
});

test("a copy says that it is one, and takes a number once that is taken", () => {
  assert.equal(copyName("city.v2.mp4", false), "city.v2 - Copy.mp4");
  assert.equal(copyName("city.v2", true), "city.v2 - Copy");
  const taken = new Set(["a/city - Copy.mp4", "a/city - Copy (2).mp4"]);
  assert.equal(
    freeName("a/city - Copy.mp4", false, (path) => taken.has(path)),
    "a/city - Copy (3).mp4",
  );
});
