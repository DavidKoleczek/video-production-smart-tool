import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import {
  DecodedVideoFrames,
  type DecodedSample,
  type OpenedVideo,
} from "./decoded.ts";
import { VideoPool } from "./frames.ts";

class FakeVideoElement extends EventTarget {
  src = "";
  srcObject: unknown = null;
  muted = false;
  playsInline = false;
  disableRemotePlayback = false;
  preload = "";
  duration = 5;
  readyState = 4;
  paused = true;
  ended = false;
  seeking = false;
  playbackRate = 1;
  error: MediaError | null = null;
  videoWidth = 640;
  videoHeight = 360;
  currentTime = 0;
  rvfcCalls = 0;

  play(): Promise<void> {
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

  requestVideoFrameCallback(cb: () => void) {
    this.rvfcCalls += 1;
    queueMicrotask(cb);
    return this.rvfcCalls;
  }
}

class FakeFrame {
  readonly sourceTimestamp: number;
  readonly timestamp: number;
  closed = false;

  constructor(source: FakeFrame | number, options?: { timestamp?: number }) {
    if (source instanceof FakeFrame) {
      this.sourceTimestamp = source.sourceTimestamp;
      this.timestamp = options?.timestamp ?? source.timestamp;
    } else {
      this.sourceTimestamp = source;
      this.timestamp = options?.timestamp ?? source;
    }
  }

  close() {
    this.closed = true;
  }
}

const origDocument = globalThis.document;
const origMedia = globalThis.HTMLMediaElement;
const origStream = globalThis.MediaStream;
const origVideoFrame = globalThis.VideoFrame;
const origGenerator = (globalThis as Record<string, unknown>)
  .MediaStreamTrackGenerator;

function installEnv() {
  const video = new FakeVideoElement();
  const written: FakeFrame[] = [];
  let trackStopped = false;
  let writerClosed = false;

  (globalThis as Record<string, unknown>).HTMLMediaElement = {
    HAVE_CURRENT_DATA: 2,
  };
  (globalThis as Record<string, unknown>).document = {
    createElement(tag: string) {
      assert.equal(tag, "video");
      return video;
    },
  };
  (globalThis as Record<string, unknown>).MediaStream = class {
    readonly tracks: unknown[];
    constructor(tracks: unknown[]) {
      this.tracks = tracks;
    }
  };
  (globalThis as Record<string, unknown>).VideoFrame = FakeFrame;
  (globalThis as Record<string, unknown>).MediaStreamTrackGenerator = class {
    writable = {
      getWriter: () => ({
        write: async (frame: FakeFrame) => {
          written.push(frame);
        },
        close: async () => {
          writerClosed = true;
        },
      }),
    };
    stop() {
      trackStopped = true;
    }
  };

  return {
    video,
    written,
    isTrackStopped: () => trackStopped,
    isWriterClosed: () => writerClosed,
  };
}

afterEach(() => {
  (globalThis as Record<string, unknown>).document = origDocument;
  (globalThis as Record<string, unknown>).HTMLMediaElement = origMedia;
  (globalThis as Record<string, unknown>).MediaStream = origStream;
  (globalThis as Record<string, unknown>).VideoFrame = origVideoFrame;
  (globalThis as Record<string, unknown>).MediaStreamTrackGenerator =
    origGenerator;
});

function fakeOpened(timestamps: number[], duration: number) {
  const starts: number[] = [];
  const closed: number[] = [];
  let disposed = false;

  const opened: OpenedVideo = {
    size: { width: 1920, height: 1080 },
    duration,
    async *samples(startTimestamp: number) {
      starts.push(startTimestamp);
      let index = timestamps.findLastIndex((ts) => ts <= startTimestamp);
      if (index < 0) {
        index = 0;
      }
      for (; index < timestamps.length; index += 1) {
        const ts = timestamps[index];
        const sample: DecodedSample = {
          timestamp: ts,
          toVideoFrame: () => new FakeFrame(ts) as unknown as VideoFrame,
          close: () => {
            closed.push(ts);
          },
        };
        yield sample;
      }
    },
    dispose() {
      disposed = true;
    },
  };
  return { opened, starts, closed, isDisposed: () => disposed };
}

test("DecodedVideoFrames streams sequentially, skips duplicate presents, and restarts on jumps", async () => {
  const env = installEnv();
  // 30fps footage timestamps over 5 seconds.
  const timestamps = Array.from({ length: 150 }, (_, i) => i / 30);
  const source = fakeOpened(timestamps, 5);
  const frames = new DecodedVideoFrames(
    new VideoPool(),
    "http://localhost/clip.mp4",
    "clip.mp4",
    1 / 60,
    async () => source.opened,
  );

  await frames.load();
  assert.deepEqual(frames.size, { width: 1920, height: 1080 });
  assert.equal(frames.length, 5);

  // Two 60fps output frames map to the same 30fps source frame (t=0): only the first writes to the track.
  await frames.seek(0);
  await frames.present();
  // First presentation writes twice so the track does not stay black.
  assert.equal(env.written.length, 2);
  assert.equal(env.written[0].sourceTimestamp, 0);

  await frames.seek(1 / 60);
  await frames.present();
  assert.equal(env.written.length, 2);

  // Next 30fps frame advances the existing stream without restarting.
  await frames.seek(2 / 60);
  await frames.present();
  assert.equal(env.written.length, 3);
  assert.equal(env.written[2].sourceTimestamp, 1 / 30);
  assert.equal(source.starts.length, 1);

  // Backward seek (e.g. loop wrap) restarts the stream cleanly.
  await frames.seek(0);
  await frames.present();
  assert.equal(source.starts.length, 2);
  assert.equal(env.written.length, 4);
  assert.equal(env.written[3].sourceTimestamp, 0);

  // Large forward jump (> 2s) restarts from the target instead of decoding everything in between.
  await frames.seek(4.0);
  await frames.present();
  assert.equal(source.starts.length, 3);
  assert.equal(env.written.length, 5);
  assert.equal(env.written[4].sourceTimestamp, 4.0);

  frames.release();
  assert.equal(source.isDisposed(), true);
  assert.equal(env.isTrackStopped(), true);
  assert.equal(env.isWriterClosed(), true);
});

test("DecodedVideoFrames falls back to VideoFrames when the decoder declines the file", async () => {
  const env = installEnv();
  const frames = new DecodedVideoFrames(
    new VideoPool(),
    "http://localhost/rotated.mov",
    "rotated.mov",
    1 / 30,
    async () => null,
  );

  await frames.load();
  assert.equal(env.video.src, "http://localhost/rotated.mov");
  assert.deepEqual(frames.size, { width: 640, height: 360 });

  frames.release();
  assert.equal(env.video.src, "");
});
