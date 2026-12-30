import assert from "node:assert/strict";
import { test } from "node:test";

import { roleOf } from "./labels.ts";

test("a sound's name says what it is for", () => {
  assert.equal(roleOf("assets/voice/take-3.wav"), "voice");
  assert.equal(roleOf("assets/vo/line 2.wav"), "voice");
  assert.equal(roleOf("assets/recordings/demo/microphone.flac"), "voice");
  assert.equal(roleOf("assets/Main score.mp3"), "music");
  assert.equal(roleOf("Effects"), "effect");
  // Words that only have one of the names inside them.
  assert.equal(roleOf("assets/volcano.wav"), "effect");
  assert.equal(roleOf("assets/bedroom-door.wav"), "effect");
});
