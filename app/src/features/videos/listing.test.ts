import assert from "node:assert/strict";
import { test } from "node:test";

import type { VideoSummary } from "../../connection/api.gen.ts";
import { matching, nextTo, startOf } from "./listing.ts";

function video(id: string, rest: Partial<VideoSummary> = {}): VideoSummary {
  return {
    id,
    title: id,
    width: 1920,
    height: 1080,
    fps: 30,
    duration: 10,
    clips: 1,
    modified: "2026-01-01T00:00:00Z",
    poster: null,
    is_worked_on: false,
    problem: null,
    ...rest,
  };
}

test("the app opens on the video open last, or else the one changed last", () => {
  const videos = [video("newest"), video("older")];
  assert.equal(startOf({ videos, last: "older" }), "older");
  assert.equal(startOf({ videos, last: null }), "newest");
  assert.equal(startOf({ videos: [], last: null }), null);
});

test("the next video follows one that is deleted, one that can be read first", () => {
  const videos = [
    video("a"),
    video("b"),
    video("broken", { problem: "It is not JSON." }),
    video("c"),
  ];
  assert.equal(nextTo(videos, "a"), "b");
  assert.equal(nextTo(videos, "b"), "c");
  assert.equal(nextTo(videos, "c"), "b");
  assert.equal(nextTo(videos.slice(2), "c"), "broken");
  assert.equal(nextTo([video("a")], "a"), null);
  // One gone from the list already leaves the first.
  assert.equal(nextTo(videos, "gone"), "a");
});

test("videos are found by any words of their title or folder, in any order", () => {
  const videos = [
    video("launch-film", { title: "Launch film" }),
    video("teaser-2", { title: "Launch teaser" }),
  ];
  const found = (query: string) => matching(videos, query).map(({ id }) => id);
  assert.deepEqual(found(""), ["launch-film", "teaser-2"]);
  assert.deepEqual(found(" LAUNCH "), ["launch-film", "teaser-2"]);
  assert.deepEqual(found("film launch"), ["launch-film"]);
  assert.deepEqual(found("teaser-2"), ["teaser-2"]);
  assert.deepEqual(found("nothing"), []);
});
