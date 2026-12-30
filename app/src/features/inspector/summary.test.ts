import assert from "node:assert/strict";
import { test } from "node:test";

import { clipSelectionSummary, formatSigned } from "./summary.ts";

test("clip selection summary names a single kind cleanly with track tags", () => {
  assert.equal(
    clipSelectionSummary(["video", "video"], ["V1", "V1"]),
    "Video · V1",
  );
  assert.equal(
    clipSelectionSummary(["title", "title"], ["V2", "V3"]),
    "Title · V2, V3",
  );
});

test("clip selection summary lists mixed kinds by count and condenses many tracks", () => {
  assert.equal(
    clipSelectionSummary(["video", "title", "video"], ["V1", "V2", "V1"]),
    "2 video, 1 title · V1, V2",
  );
  assert.equal(
    clipSelectionSummary(
      ["video", "audio", "title", "graphic"],
      ["V1", "A1", "V2", "V3"],
    ),
    "1 video, 1 audio, 1 title, 1 graphic · V1, A1 +2",
  );
});

test("formatSigned prefixes positive numbers with plus and leaves zero and negatives alone", () => {
  assert.equal(formatSigned(3.5), "+3.5");
  assert.equal(formatSigned(0), "0");
  assert.equal(formatSigned(-6), "-6");
});
