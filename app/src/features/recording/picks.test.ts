import assert from "node:assert/strict";
import { test } from "node:test";

import type {
  RecordingSources,
  RecordingWindow,
} from "../../connection/api.gen.ts";
import {
  deviceOf,
  inPlace,
  picksOf,
  sourcesOf,
  toggled,
  type Source,
} from "./picks.ts";

const window = (id: string, program: string, is_minimized = false) =>
  ({ id, program, is_minimized }) as RecordingWindow;

const SOURCES: RecordingSources = {
  monitors: [
    { number: 1, width: 1920, height: 1080, is_main: true },
    { number: 2, width: 1920, height: 1080, is_main: false },
  ],
  windows: [
    window("11", "notepad"),
    window("12", "notepad"),
    window("13", "game"),
    window("14", "mail", true),
  ],
  microphones: [],
  cameras: [],
};

test("what was picked last is found again, also a window that was opened anew", () => {
  const found = (window: string, program: string) =>
    sourcesOf([{ window, program, monitor: null }], SOURCES);

  assert.deepEqual(found("12", "notepad"), [{ window: "12" }]);
  assert.deepEqual(found("7", "game"), [{ window: "13" }]);
  assert.deepEqual(found("7", "notepad"), []);
  // Another program's window has the id now.
  assert.deepEqual(found("11", "browser"), []);
  // One that is minimized is opened to record it.
  assert.deepEqual(found("14", "mail"), [{ window: "14" }]);
  assert.deepEqual(sourcesOf([], SOURCES), []);
});

test("of several, those that are left are found, each once", () => {
  const picks = [
    { window: null, program: "", monitor: 3 },
    { window: null, program: "", monitor: 2 },
    { window: "7", program: "game", monitor: null },
    { window: "13", program: "game", monitor: null },
    { window: "14", program: "mail", monitor: null },
  ];

  assert.deepEqual(sourcesOf(picks, SOURCES), [
    { monitor: 2 },
    { window: "13" },
    { window: "14" },
  ]);
});

test("windows stay where they were as they are listed again, and new ones come first", () => {
  const ids = (sources: RecordingSources) =>
    sources.windows.map(({ id }) => id);
  const now = {
    ...SOURCES,
    windows: ["15", "14", "16", "12", "11"].map((id) => window(id, "any")),
  };

  assert.deepEqual(ids(inPlace(SOURCES, now)), ["15", "16", "11", "12", "14"]);
  assert.deepEqual(ids(inPlace(null, now)), ids(now));
});

test("one is added to what is picked or taken out, and what is kept finds the same", () => {
  const picked: Source[] = [{ monitor: 1 }, { window: "13" }];
  const more = toggled(picked, { window: "11" });

  assert.deepEqual(more, [...picked, { window: "11" }]);
  assert.deepEqual(toggled(more, { monitor: 1 }), more.slice(1));
  assert.deepEqual(picksOf(picked, SOURCES), [
    { window: null, program: "", monitor: 1 },
    { window: "13", program: "game", monitor: null },
  ]);
  assert.deepEqual(sourcesOf(picksOf(more, SOURCES), SOURCES), more);
});

test("a microphone that is not connected has the default in its place, unless none is wanted", () => {
  const devices = [
    { id: "a", name: "Headset" },
    { id: "b", name: "Desk" },
  ];

  assert.equal(deviceOf("b", devices), "b");
  assert.equal(deviceOf("gone", devices), "a");
  assert.equal(deviceOf(null, devices), null);
  assert.equal(deviceOf("b", []), null);
});
