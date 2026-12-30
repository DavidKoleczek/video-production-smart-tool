import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import { nextSteering, VideoFrames, VideoPool } from "./frames.ts";

class FakeVideo extends EventTarget {
  src = "";
  muted = false;
  playsInline = false;
  disableRemotePlayback = false;
  preload = "";
  duration = 10;
  readyState = 4;
  paused = true;
  ended = false;
  seeking = false;
  playbackRate = 1;
  error: MediaError | null = null;
  videoWidth = 1920;
  videoHeight = 1080;
  #currentTime = 0;
  seeks: number[] = [];
  playCalls = 0;
  pendingPlay: (() => void) | null = null;
  holdPlay = false;
  noOpSeek = false;

  get currentTime() {
    return this.#currentTime;
  }

  set currentTime(value: number) {
    this.seeks.push(value);
    this.#currentTime = value;
    this.ended = false;
    if (!this.noOpSeek) {
      this.seeking = true;
    }
  }

  finishSeek() {
    this.seeking = false;
    this.dispatchEvent(new Event("seeked"));
  }

  play(): Promise<void> {
    this.playCalls += 1;
    if (this.ended) {
      this.#currentTime = 0;
      this.ended = false;
    }
    if (this.holdPlay) {
      return new Promise<void>((resolve) => {
        this.pendingPlay = () => {
          this.paused = false;
          resolve();
        };
      });
    }
    this.paused = false;
    return Promise.resolve();
  }

  pause() {
    this.paused = true;
  }

  remove() {}
  removeAttribute(name: string) {
    if (name === "src") {
      this.src = "";
    }
  }
  load() {}
}

const origDocument = globalThis.document;
const origMedia = globalThis.HTMLMediaElement;

function withFakeVideo(video: FakeVideo) {
  (globalThis as Record<string, unknown>).HTMLMediaElement = {
    HAVE_CURRENT_DATA: 2,
  };
  (globalThis as Record<string, unknown>).document = {
    createElement(tag: string) {
      assert.equal(tag, "video");
      return video;
    },
  };
}

afterEach(() => {
  (globalThis as Record<string, unknown>).document = origDocument;
  (globalThis as Record<string, unknown>).HTMLMediaElement = origMedia;
});

test("follow does not seek back to an earlier still target when seeked fires", async () => {
  const video = new FakeVideo();
  withFakeVideo(video);
  const pool = new VideoPool();
  const frames = new VideoFrames(
    pool,
    "http://localhost/a.mp4",
    "a.mp4",
    1 / 30,
  );

  // An earlier still seek leaves a target near 1.0s.
  const settled = frames.seek(1.0);
  assert.equal(video.seeking, true);
  video.finishSeek();
  await settled;
  assert.equal(video.seeks.length, 1);

  // Continuous playback jumps to 6.0s; finishing that seek must NOT yank back to 1.0s.
  frames.follow(6.0, 1);
  assert.equal(video.currentTime, 6.0);
  assert.equal(video.seeking, true);
  video.finishSeek();
  assert.equal(video.currentTime, 6.0);
  assert.equal(video.seeking, false);
  assert.equal(video.seeks.length, 2);

  frames.release();
});

test("follow does not restart an ended video at the clip's end", () => {
  const video = new FakeVideo();
  video.duration = 5;
  video.noOpSeek = true;
  video.currentTime = 5;
  video.ended = true;
  video.paused = true;
  withFakeVideo(video);

  const frames = new VideoFrames(
    new VideoPool(),
    "http://localhost/a.mp4",
    "a.mp4",
    1 / 30,
  );
  frames.follow(4.99, 1);
  assert.equal(video.playCalls, 0);
  assert.equal(video.currentTime, 5);
  frames.release();
});

test("seek resolves immediately when the browser treats the assignment as a no-op", async () => {
  const video = new FakeVideo();
  video.noOpSeek = true;
  withFakeVideo(video);

  const frames = new VideoFrames(
    new VideoPool(),
    "http://localhost/a.mp4",
    "a.mp4",
    1 / 30,
  );
  await frames.seek(2.0);
  // Repeating the exact same still seek avoids touching currentTime again.
  const count = video.seeks.length;
  await frames.seek(2.0);
  assert.equal(video.seeks.length, count);
  frames.release();
});

test("follow avoids spamming play while a previous play promise is pending", () => {
  const video = new FakeVideo();
  video.holdPlay = true;
  withFakeVideo(video);

  const frames = new VideoFrames(
    new VideoPool(),
    "http://localhost/a.mp4",
    "a.mp4",
    1 / 30,
  );
  frames.follow(0.01, 1);
  frames.follow(0.02, 1);
  frames.follow(0.03, 1);
  assert.equal(video.playCalls, 1);
  video.pendingPlay?.();
  frames.release();
});

test("nextSteering tolerates single-frame jitter and releases once back in sync", () => {
  assert.equal(nextSteering(0, 0.042), 0);
  assert.equal(nextSteering(0, -0.042), 0);
  assert.equal(nextSteering(0, 0.08), 0.04);
  assert.equal(nextSteering(0.04, 0.03), 0.04);
  assert.equal(nextSteering(0.04, 0.01), 0);
  assert.equal(nextSteering(0.04, -0.02), 0);
  assert.equal(nextSteering(0, 0.35), 0.25);
});
