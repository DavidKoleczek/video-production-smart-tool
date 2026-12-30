import assert from "node:assert/strict";
import { test } from "node:test";

import { clockLabel } from "./format.ts";

test("a running time shows whole seconds, and hours once there are some", () => {
  assert.deepEqual([0, 7.99, 61, 3723].map(clockLabel), [
    "0:00",
    "0:07",
    "1:01",
    "1:02:03",
  ]);
});
