import assert from "node:assert/strict";
import { test } from "node:test";

import {
  availableClipTabs,
  defaultClipTab,
  nextChosenTab,
  resolveClipTab,
} from "./tabs.ts";

test("availableClipTabs orders tabs by domain for each clip kind", () => {
  assert.deepEqual(
    availableClipTabs({
      hasContent: false,
      hasVideo: true,
      hasAudio: true,
      hasEffects: true,
    }),
    ["video", "audio", "effects", "clip"],
  );
  assert.deepEqual(
    availableClipTabs({
      hasContent: true,
      hasVideo: true,
      hasAudio: false,
      hasEffects: true,
    }),
    ["content", "video", "effects", "clip"],
  );
  assert.deepEqual(
    availableClipTabs({
      hasContent: false,
      hasVideo: false,
      hasAudio: true,
      hasEffects: true,
    }),
    ["audio", "effects", "clip"],
  );
  assert.deepEqual(
    availableClipTabs({
      hasContent: false,
      hasVideo: false,
      hasAudio: false,
      hasEffects: false,
    }),
    ["clip"],
  );
});

test("defaultClipTab prioritizes content, then video, then audio, then clip", () => {
  assert.equal(
    defaultClipTab({
      hasContent: true,
      hasVideo: true,
      hasAudio: false,
      hasEffects: true,
    }),
    "content",
  );
  assert.equal(
    defaultClipTab({
      hasContent: false,
      hasVideo: true,
      hasAudio: true,
      hasEffects: true,
    }),
    "video",
  );
  assert.equal(
    defaultClipTab({
      hasContent: false,
      hasVideo: false,
      hasAudio: true,
      hasEffects: true,
    }),
    "audio",
  );
  assert.equal(
    defaultClipTab({
      hasContent: false,
      hasVideo: false,
      hasAudio: false,
      hasEffects: false,
    }),
    "clip",
  );
});

test("resolveClipTab keeps a compatible user choice and falls back otherwise", () => {
  const videoTabs = ["video", "audio", "effects", "clip"] as const;
  const titleTabs = ["content", "video", "effects", "clip"] as const;
  const audioTabs = ["audio", "effects", "clip"] as const;

  assert.equal(resolveClipTab(videoTabs, "video", null), "video");
  assert.equal(resolveClipTab(videoTabs, "video", "audio"), "audio");
  assert.equal(resolveClipTab(titleTabs, "content", "audio"), "content");
  assert.equal(resolveClipTab(titleTabs, "content", "effects"), "effects");
  assert.equal(resolveClipTab(audioTabs, "audio", "video"), "audio");
});

test("nextChosenTab clears the override when returning to the natural default tab", () => {
  assert.equal(nextChosenTab("audio", "video"), "audio");
  assert.equal(nextChosenTab("video", "video"), null);
  assert.equal(nextChosenTab("video", "content"), "video");
  assert.equal(nextChosenTab("content", "content"), null);
});
