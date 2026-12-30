import assert from "node:assert/strict";
import { test } from "node:test";

import type { Asset } from "../../connection/api.gen.ts";
import {
  acrossRows,
  lands,
  matches,
  REFERENCES,
  rowsOf,
  runsOf,
  TOP,
  topOf,
  usedParts,
  type Row,
} from "./tree.ts";

function asset(path: string, rest: Partial<Asset> = {}): Asset {
  return {
    path,
    kind: "video",
    size_bytes: 1,
    modified: "2026-01-01T00:00:00Z",
    duration: 10,
    width: 1920,
    height: 1080,
    fps: 30,
    has_audio: false,
    ...rest,
  };
}

const ASSETS = [
  asset("assets/take 10.mp4"),
  asset("assets/take 2.mp4"),
  asset("assets/logo.png", { kind: "image" }),
  asset("assets/city/night/drone.mp4", { modified: "2026-02-01T00:00:00Z" }),
  asset("assets/beach/waves.wav", { kind: "audio" }),
];
const FOLDERS = ["assets/beach", "assets/city", "assets/city/night"];
const ALL = { closed: new Set<string>(), sort: "name" as const };
const paths = (rows: Row[]) =>
  rows.map(({ path }) => path.slice("assets/".length));

test("folders come before files, each in name order with numbers counted", () => {
  assert.deepEqual(paths(rowsOf(ASSETS, FOLDERS, ALL)), [
    "beach",
    "beach/waves.wav",
    "city",
    "city/night",
    "city/night/drone.mp4",
    "logo.png",
    "take 2.mp4",
    "take 10.mp4",
  ]);
});

test("references are a tree of their own", () => {
  const mood = asset(".references/mood.png", { kind: "image" });
  const alley = asset(".references/films/night/alley.mp4");
  const rows = rowsOf(
    [mood, alley],
    [".references/films", ".references/films/night", ".references/gone"],
    { ...ALL, top: REFERENCES },
  );
  assert.deepEqual(
    rows.map(({ path, depth, count }) => [path, depth, count]),
    [
      [".references/films", 0, 1],
      [".references/films/night", 1, 1],
      [".references/films/night/alley.mp4", 2, 0],
      [".references/gone", 0, 0],
      [".references/mood.png", 0, 0],
    ],
  );
  assert.equal(matches(mood.path, "references"), false);
  assert.deepEqual(
    [mood.path, REFERENCES, "assets/.references.mp4", "assets"].map(topOf),
    [REFERENCES, REFERENCES, TOP, TOP],
  );
});

test("a closed folder hides what is in it and counts it", () => {
  const rows = rowsOf(ASSETS, FOLDERS, {
    ...ALL,
    closed: new Set(["assets/city"]),
  });
  const city = rows.find(({ path }) => path === "assets/city");
  assert.deepEqual(
    { open: city?.open, count: city?.count },
    { open: false, count: 1 },
  );
  assert.ok(!paths(rows).includes("city/night"));
});

test("newest first takes a folder by the latest file in it", () => {
  const rows = rowsOf(ASSETS, FOLDERS, { ...ALL, sort: "newest" });
  assert.equal(paths(rows)[0], "city");
});

test("by kind, footage comes before pictures", () => {
  const rows = rowsOf(ASSETS, [], { ...ALL, sort: "kind" });
  assert.deepEqual(paths(rows).slice(-3), [
    "take 2.mp4",
    "take 10.mp4",
    "logo.png",
  ]);
});

test("looking for something opens the folders it is in and leaves the rest out", () => {
  const closed = new Set(["assets/city"]);
  assert.deepEqual(
    paths(rowsOf(ASSETS, FOLDERS, { ...ALL, closed, query: "drone CITY" })),
    ["city", "city/night", "city/night/drone.mp4"],
  );
  assert.deepEqual(
    paths(rowsOf(ASSETS, FOLDERS, { ...ALL, closed, kind: "audio" })),
    ["beach", "beach/waves.wav"],
  );
});

test("the folder everything is in is not matched", () => {
  assert.equal(matches("assets/city.mp4", "assets"), false);
  assert.equal(matches("assets/city.mp4", "city"), true);
});

test("a grid has each folder on its own and its files together", () => {
  const runs = runsOf(rowsOf(ASSETS, FOLDERS, ALL)).map((run) =>
    Array.isArray(run) ? paths(run) : paths([run])[0],
  );
  assert.deepEqual(runs, [
    "beach",
    ["beach/waves.wav"],
    "city",
    "city/night",
    ["city/night/drone.mp4"],
    ["logo.png", "take 2.mp4", "take 10.mp4"],
  ]);
});

test("a folder does not go into itself, and only a copy goes where it is", () => {
  assert.equal(lands("assets/a", "assets/a/b", true, false), false);
  assert.equal(lands("assets/a", "assets/a", true, true), false);
  assert.equal(lands("assets/a/x.mp4", "assets/a", false, false), false);
  assert.equal(lands("assets/a/x.mp4", "assets/a", false, true), true);
  assert.equal(lands("assets/a/x.mp4", "assets", false, false), true);
});

test("the parts of a file that are played are joined and stay in it", () => {
  const parts = usedParts(
    [
      { from: 6, to: 14 },
      { from: 0, to: 2 },
      { from: 1, to: 3 },
    ],
    10,
  );
  assert.deepEqual(parts, [
    [0, 0.3],
    [0.6, 1],
  ]);
  assert.deepEqual(usedParts([{ from: 0, to: 4 }], null), [[0, 1]]);
  assert.deepEqual(usedParts([], null), []);
});

test("up and down in a grid go to the nearest on the next row", () => {
  const placed = [
    { path: "a", x: 0, y: 0 },
    { path: "b", x: 100, y: 0 },
    { path: "c", x: 0, y: 80 },
    { path: "folder", x: 0, y: 160 },
  ];
  assert.equal(acrossRows(placed, "b", 1), "c");
  assert.equal(acrossRows(placed, "c", 1), "folder");
  assert.equal(acrossRows(placed, "c", -1), "a");
  assert.equal(acrossRows(placed, "folder", 1), null);
});
