import assert from "node:assert/strict";
import { test } from "node:test";

import { troublesOf } from "./problems.ts";

const kindOf = (id: string) => (id === "a-to-b" ? "transition" : "clips");

test("a problem leads to what its path is in", () => {
  const troubles = troublesOf(
    [
      { where: "sequences.main.clips.title.start", message: "It overlaps." },
      { where: "sequences.intro.tracks.music.duck.under", message: "Gone." },
      { where: "main", message: "There is no sequence." },
    ],
    [],
    "main",
    kindOf,
  );
  assert.deepEqual(
    troubles.map(({ target }) => target),
    [
      { kind: "clips", sequence: "main", id: "title" },
      { kind: "track", sequence: "intro", id: "music" },
      null,
    ],
  );
});

test("a clip the stage and the document both name is listed once, as the stage has it", () => {
  const troubles = troublesOf(
    [
      { where: "sequences.main.clips.city.content.asset", message: "No file." },
      { where: "sequences.intro.clips.city.start", message: "It overlaps." },
    ],
    [
      { id: "city", message: "city.mp4 is missing." },
      { id: "a-to-b", message: "It failed." },
    ],
    "main",
    kindOf,
  );
  assert.deepEqual(
    troubles.map(({ message }) => message),
    ["city.mp4 is missing.", "It failed.", "It overlaps."],
  );
  assert.equal(troubles[1].target?.kind, "transition");
});
