import assert from "node:assert/strict";
import { test } from "node:test";

import type { Reviewed } from "./review.ts";
import {
  countChanges,
  formatChangeCounts,
  lengthComparison,
  signedDelta,
  summarizeChanges,
} from "./summaries.ts";

function reviewed(
  change: Reviewed["change"],
  name: string,
  detail = "1 s shorter",
): Reviewed {
  return {
    what: "clip",
    id: name.toLowerCase(),
    change,
    name,
    detail,
    at: 0,
    sequence: "main",
    ids: [name.toLowerCase()],
  };
}

test("summarizeChanges names one or two edits cleanly and uses counts for larger diffs", () => {
  assert.equal(summarizeChanges([], { hasParent: false }), "Initial video");
  assert.equal(
    summarizeChanges([], { hasParent: false, clipCount: 3 }),
    "Initial video · 3 clips",
  );
  assert.equal(
    summarizeChanges([], { hasParent: true, components: true }),
    "Updated components",
  );
  assert.equal(
    summarizeChanges(
      [reviewed("changed", "Intro"), reviewed("added", "Proof")],
      { hasParent: true },
    ),
    "Edited Intro, added Proof",
  );
  assert.equal(
    summarizeChanges([], { hasParent: true }),
    "No timeline changes",
  );
  assert.equal(
    summarizeChanges([reviewed("added", "Intro title")], { hasParent: true }),
    "Added Intro title",
  );
  assert.equal(
    summarizeChanges([reviewed("changed", "Intro title", "0.5 s shorter")], {
      hasParent: true,
    }),
    "Intro title (0.5 s shorter)",
  );
  assert.equal(
    summarizeChanges(
      [reviewed("added", "Opening card"), reviewed("added", "Intro title")],
      { hasParent: true },
    ),
    "Added Opening card, Intro title",
  );
  assert.equal(
    summarizeChanges(
      [
        reviewed("added", "Demo beat"),
        reviewed("changed", "Intro title"),
        reviewed("removed", "Old card"),
      ],
      { hasParent: true },
    ),
    "1 added · 1 edited · 1 removed",
  );
});

test("countChanges and formatChangeCounts group by change kind", () => {
  const counts = countChanges([
    reviewed("added", "A"),
    reviewed("added", "B"),
    reviewed("changed", "C"),
  ]);
  assert.deepEqual(counts, { added: 2, changed: 1, removed: 0 });
  assert.equal(formatChangeCounts(counts), "2 added · 1 edited");
});

test("signedDelta and lengthComparison express before-to-after direction clearly", () => {
  assert.equal(signedDelta(5, 5.01), null);
  assert.equal(signedDelta(5, 9), "+4 s");
  assert.equal(signedDelta(9, 5.5), "-3.5 s");
  assert.equal(lengthComparison(5, 11.5, "Current"), "Current is 6.5 s longer");
  assert.equal(lengthComparison(11.5, 5.5, "v4"), "v4 is 6 s shorter");
  assert.equal(lengthComparison(5, 5, "Current"), null);
});
