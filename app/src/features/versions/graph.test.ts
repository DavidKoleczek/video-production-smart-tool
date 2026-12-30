import assert from "node:assert/strict";
import { test } from "node:test";

import type { Version, VersionHistory } from "../../connection/api.gen.ts";
import {
  branchesOnLineage,
  comparisonParentOf,
  graphOf,
  headOf,
  isBehind,
  lineageOf,
  proposalsOf,
  skippedAutoBetween,
} from "./graph.ts";

function version(
  number: number,
  parent: number | null,
  fork: string,
  automatic = false,
): Version {
  return {
    id: `v${number}`,
    number,
    parent: parent === null ? null : `v${parent}`,
    fork,
    at: "2026-01-01T00:00:00Z",
    author: { kind: "person", name: null },
    label: `Version ${number}`,
    run: null,
    automatic,
    duration: 1,
    files: {},
  };
}

function history(
  versions: Version[],
  heads: Record<string, number>,
  current: string,
): VersionHistory {
  return {
    versions,
    forks: Object.entries(heads).map(([id, head]) => ({
      id,
      name: id,
      head: `v${head}`,
    })),
    current,
    unsaved: false,
    unsaved_parts: [],
  };
}

const drawn = (of: VersionHistory, automatic = true) =>
  graphOf(of, automatic).rows.map(
    ({ version: { number }, lane, above, below, passing, joining }) => ({
      number,
      lane,
      above,
      below,
      passing,
      joining,
    }),
  );

test("one line of versions is one lane, newest first", () => {
  const one = history(
    [version(1, null, "main"), version(2, 1, "main")],
    { main: 2 },
    "main",
  );
  assert.deepEqual(drawn(one), [
    { number: 2, lane: 0, above: false, below: true, passing: [], joining: [] },
    { number: 1, lane: 0, above: true, below: false, passing: [], joining: [] },
  ]);
  assert.equal(graphOf(one, true).lanes, 1);
});

const FORKED = history(
  [
    version(1, null, "main"),
    version(2, 1, "main"),
    version(3, 1, "short"),
    version(4, 2, "main"),
  ],
  { main: 4, short: 3 },
  "short",
);

test("the fork being worked on has the first lane, and the other joins where it left", () => {
  assert.deepEqual(drawn(FORKED), [
    {
      number: 4,
      lane: 1,
      above: false,
      below: true,
      passing: [],
      joining: [],
    },
    {
      number: 3,
      lane: 0,
      above: false,
      below: true,
      passing: [1],
      joining: [],
    },
    { number: 2, lane: 1, above: true, below: true, passing: [0], joining: [] },
    {
      number: 1,
      lane: 0,
      above: true,
      below: false,
      passing: [],
      joining: [1],
    },
  ]);
});

test("a fork with no version of its own yet is named on the one it started from", () => {
  const fresh = history(
    [version(1, null, "main"), version(2, 1, "main")],
    { main: 2, idea: 1 },
    "idea",
  );
  const [second, first] = graphOf(fresh, true).rows;
  assert.deepEqual(
    first.heads.map(({ id }) => id),
    ["idea"],
  );
  assert.deepEqual([second.lane, first.lane], [1, 0]);
  assert.deepEqual(first.joining, [1]);
});

test("automatic versions are left out and lines go past them, but not where a fork ends on one", () => {
  const kept = history(
    [
      version(1, null, "main"),
      version(2, 1, "main", true),
      version(3, 2, "main"),
      version(4, 2, "idea", true),
    ],
    { main: 3, idea: 4 },
    "main",
  );
  assert.deepEqual(
    graphOf(kept, false).rows.map(({ version: { number }, joining }) => [
      number,
      joining,
    ]),
    [
      [4, []],
      [3, []],
      [1, [1]],
    ],
  );
});

test("a lane is used again once the line in it ended", () => {
  const many = history(
    [
      version(1, null, "main"),
      version(2, 1, "a"),
      version(3, 1, "main"),
      version(4, 3, "b"),
      version(5, 3, "main"),
    ],
    { main: 5, a: 2, b: 4 },
    "main",
  );
  assert.equal(graphOf(many, true).lanes, 2);
});

test("a version is behind the current fork when it came from it", () => {
  assert.equal(headOf(FORKED)?.number, 3);
  assert.equal(isBehind(FORKED, "v1"), true);
  assert.equal(isBehind(FORKED, "v2"), false);
});

test("lineageOf walks the current fork newest first and filters automatic snapshots except head", () => {
  const kept = history(
    [
      version(1, null, "main"),
      version(2, 1, "main", true),
      version(3, 2, "main"),
      version(4, 2, "idea", true),
    ],
    { main: 3, idea: 4 },
    "main",
  );
  assert.deepEqual(
    lineageOf(kept, true).map(({ number }) => number),
    [3, 2, 1],
  );
  assert.deepEqual(
    lineageOf(kept, false).map(({ number }) => number),
    [3, 1],
  );
  const onIdea = { ...kept, current: "idea" };
  assert.deepEqual(
    lineageOf(onIdea, false).map(({ number }) => number),
    [4, 1],
  );
});

test("proposalsOf lists other forks headed by an untaken agent version", () => {
  const agent = {
    ...version(3, 1, "idea"),
    author: { kind: "agent" as const, name: null },
    files: { "video.json": "aaa" },
  };
  const base = { ...version(1, null, "main"), files: { "video.json": "000" } };
  const taken = { ...version(4, 1, "main"), files: { "video.json": "aaa" } };
  const open = history([base, agent], { main: 1, idea: 3 }, "main");
  assert.deepEqual(
    proposalsOf(open).map(({ fork, version: v }) => [fork.id, v.id]),
    [["idea", "v3"]],
  );
  const merged = history([base, agent, taken], { main: 4, idea: 3 }, "main");
  assert.deepEqual(proposalsOf(merged), []);
});

test("branchesOnLineage attaches other forks to where they diverged on the active lineage", () => {
  const agent = {
    ...version(4, 2, "short"),
    author: { kind: "agent" as const, name: "Claude" },
    files: { "video.json": "short-hash" },
  };
  const h = history(
    [
      { ...version(1, null, "main"), files: { "video.json": "h1" } },
      { ...version(2, 1, "main"), files: { "video.json": "h2" } },
      { ...version(3, 2, "main"), files: { "video.json": "h3" } },
      agent,
    ],
    { main: 3, short: 4 },
    "main",
  );
  const visible = lineageOf(h, false);
  const branches = branchesOnLineage(h, visible);
  assert.deepEqual([...branches.keys()], ["v2"]);
  assert.equal(branches.get("v2")?.[0].fork.id, "short");
  assert.equal(branches.get("v2")?.[0].head.id, "v4");
  assert.equal(branches.get("v2")?.[0].isProposal, true);
});

test("skippedAutoBetween and comparisonParentOf account for hidden automatic snapshots", () => {
  const h = history(
    [
      version(1, null, "main"),
      version(2, 1, "main", true),
      version(3, 2, "main", true),
      version(4, 3, "main"),
    ],
    { main: 4 },
    "main",
  );
  const visible = lineageOf(h, false);
  assert.deepEqual(
    visible.map(({ id }) => id),
    ["v4", "v1"],
  );
  const skipped = skippedAutoBetween(h, visible);
  assert.equal(skipped.get("v4"), 2);
  assert.equal(comparisonParentOf(h, h.versions[3], false)?.id, "v1");
  assert.equal(comparisonParentOf(h, h.versions[3], true)?.id, "v3");
});
