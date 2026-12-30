import assert from "node:assert/strict";
import { test } from "node:test";

import { placeOf } from "./places.ts";

const WINDOWS = "C:\\Work\\film\\.video-production\\city-tour";
const POSIX = "/home/me/film/.video-production/city-tour";
const TITLE = {
  kind: "file",
  video: "city-tour",
  path: "assets/title card.png",
};

test("a file is found however an agent writes its path", () => {
  for (const href of [
    "assets/title%20card.png",
    "./assets/title card.png",
    ".video-production/city-tour/assets/title%20card.png",
    "C:/Work/film/.video-production/city-tour/assets/title%20card.png",
    "/c:/work/film/.video-production/city-tour/assets/title%20card.png",
    "C:%5CWork%5Cfilm%5C.video-production%5Ccity-tour%5Cassets%5Ctitle%20card.png",
    "file:///C:/Work/film/.video-production/city-tour/assets/title%20card.png",
  ]) {
    assert.deepEqual(placeOf(href, WINDOWS), TITLE, href);
  }
  assert.deepEqual(
    placeOf(
      "file:///home/me/film/.video-production/city-tour/assets/title%20card.png",
      POSIX,
    ),
    TITLE,
  );
  assert.deepEqual(placeOf("assets/100%.png", POSIX), {
    ...TITLE,
    path: "assets/100%.png",
  });
});

test("each thing an agent makes has its own place", () => {
  assert.deepEqual(placeOf("exports/City tour-latest.mp4", WINDOWS), {
    kind: "export",
    video: "city-tour",
    path: "exports/City tour-latest.mp4",
  });
  assert.deepEqual(placeOf("components/skyline/index.js:12", WINDOWS), {
    kind: "component",
    video: "city-tour",
    ref: "local/skyline",
  });
  assert.deepEqual(placeOf(".video-production/components/logo", WINDOWS), {
    kind: "component",
    video: null,
    ref: "shared/logo",
  });
  assert.deepEqual(placeOf(".video-production/teaser/video.json", WINDOWS), {
    kind: "video",
    video: "teaser",
  });
  assert.deepEqual(placeOf(".video-production/teaser/assets/a.wav", WINDOWS), {
    kind: "file",
    video: "teaser",
    path: "assets/a.wav",
  });
});

test("a file in a linked folder is the reference it is listed as", () => {
  const linked = [
    {
      path: ".references/films",
      folder: "D:\\films",
      is_missing: false,
      is_cut: false,
    },
  ];
  assert.deepEqual(placeOf("D:/films/night/alley.mp4", WINDOWS, linked), {
    kind: "file",
    video: "city-tour",
    path: ".references/films/night/alley.mp4",
  });
  assert.equal(placeOf("D:/films 2/alley.mp4", WINDOWS, linked), null);
});

test("what the app does not show leads nowhere", () => {
  for (const href of [
    "https://example.com/assets/a.png",
    "javascript:alert(1)",
    "mailto:someone@example.com",
    "#assets",
    "notes.md",
    "C:/Work/film/script.md",
    "C:/Work/film/.video-production-old/city-tour/assets/a.png",
    ".video-production/.agents/attachments.json",
    ".agents/chats.json",
    "assets/../../other/assets/a.png",
    "exports/notes.txt",
  ]) {
    assert.equal(placeOf(href, WINDOWS), null, href);
  }
});
