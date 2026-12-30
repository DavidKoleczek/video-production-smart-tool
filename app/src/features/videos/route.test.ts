import assert from "node:assert/strict";
import { test } from "node:test";

import { videoNamed } from "./route.ts";

test("an address names a video whatever its folder is called", () => {
  assert.equal(videoNamed("#/launch-film"), "launch-film");
  assert.equal(videoNamed("#/My%20Film_2"), "My Film_2");
  assert.equal(videoNamed("#/100%"), "100%");
  for (const hash of ["", "#", "#/", "#launch-film", "#/a/b"]) {
    assert.equal(videoNamed(hash), null);
  }
});
