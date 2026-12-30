import assert from "node:assert/strict";
import { test } from "node:test";

import { fileManager, pathIn, trashName } from "./machine.ts";

const WINDOWS = "C:\\work\\film";

test("a file is named as the machine it is on names it", () => {
  assert.equal(
    pathIn(WINDOWS, "assets/day one/a.mp4"),
    "C:\\work\\film\\assets\\day one\\a.mp4",
  );
  assert.equal(pathIn("/work/film", "assets/a.mp4"), "/work/film/assets/a.mp4");
});

test("the trash and the file manager have the names Windows gives them there", () => {
  assert.deepEqual(
    [trashName(WINDOWS), fileManager(WINDOWS)],
    ["Recycle Bin", "File Explorer"],
  );
  assert.deepEqual(
    [trashName("/work"), fileManager("/work")],
    ["trash", "file manager"],
  );
});
