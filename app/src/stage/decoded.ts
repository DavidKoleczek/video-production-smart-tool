import {
  Input,
  MATROSKA,
  MP4,
  UrlSource,
  VideoSampleSink,
  WEBM,
  type VideoSample,
} from "mediabunny";

import { VideoFrames, type FrameSource, type VideoPool } from "./frames.ts";
import type { Size } from "./geometry.ts";

// How long a video showing a decoded frame waits for the compositor to latch it.
const SHOWN_MS = 500;
// Forward jumps larger than this restart from the target's keyframe instead of decoding every frame in between.
const JUMP_SECONDS = 2.0;
const FORMATS = [MP4, WEBM, MATROSKA];

/** Minimal decoded-frame contract used by `DecodedVideoFrames`, injectable for tests. */
export type DecodedSample = {
  readonly timestamp: number;
  toVideoFrame(): VideoFrame;
  close(): void;
};

/** Minimal demuxed video source opened by `DecodedVideoFrames`, injectable for tests. */
export type OpenedVideo = {
  readonly size: Size;
  readonly duration: number;
  samples(startTimestamp: number): AsyncGenerator<DecodedSample, void, unknown>;
  dispose(): void;
};

export type OpenVideo = (url: string) => Promise<OpenedVideo | null>;

async function openMediabunny(url: string): Promise<OpenedVideo | null> {
  if (
    typeof VideoDecoder === "undefined" ||
    typeof MediaStreamTrackGenerator === "undefined"
  ) {
    return null;
  }
  const input = new Input({
    source: new UrlSource(url),
    formats: FORMATS,
  });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) {
      input.dispose();
      return null;
    }
    const [rotation, flip, decodable] = await Promise.all([
      track.getRotation(),
      track.getFlip(),
      track.canDecode(),
    ]);
    if (rotation !== 0 || flip || !decodable) {
      input.dispose();
      return null;
    }
    const [width, height, duration] = await Promise.all([
      track.getDisplayWidth(),
      track.getDisplayHeight(),
      track.computeDuration(),
    ]);
    const sink = new VideoSampleSink(track);
    return {
      size: { width, height },
      duration: Number.isFinite(duration) ? duration : 0,
      samples: (startTimestamp: number) =>
        sink.samples(startTimestamp) as AsyncGenerator<
          VideoSample,
          void,
          unknown
        >,
      dispose: () => input.dispose(),
    };
  } catch {
    input.dispose();
    return null;
  }
}

/**
 * Decodes video files sequentially with WebCodecs and feeds GPU frames into a `<video>` element, avoiding the
 * keyframe-to-target re-decoding that setting `HTMLVideoElement.currentTime` triggers on every frame during export.
 * Falls back to `VideoFrames` when the container, codec, or transform metadata is not handled directly.
 */
export class DecodedVideoFrames implements FrameSource {
  readonly element: HTMLVideoElement;
  readonly loops = false;
  readonly #pool: VideoPool;
  readonly #url: string;
  readonly #name: string;
  readonly #frame: number;
  readonly #open: OpenVideo;
  // Into the frame rather than on its edge, matching VideoFrames.
  readonly #inside: number;
  #fallback: VideoFrames | null = null;
  #video: OpenedVideo | null = null;
  #size: Size | null = null;
  #length = 0;
  #track: MediaStreamTrack | null = null;
  #writer: WritableStreamDefaultWriter<VideoFrame> | null = null;
  #stream: AsyncGenerator<DecodedSample, void, unknown> | null = null;
  #streamDone = false;
  #current: DecodedSample | null = null;
  #next: DecodedSample | null = null;
  #sought: number | null = null;
  #wantTarget: number | null = null;
  #seeking: Promise<void> | null = null;
  #shownTimestamp: number | null = null;
  #written = 0;
  #released = false;

  constructor(
    pool: VideoPool,
    url: string,
    name: string,
    frame: number,
    open: OpenVideo = openMediabunny,
  ) {
    this.#pool = pool;
    this.#url = url;
    this.#name = name;
    this.#frame = frame;
    this.#open = open;
    this.#inside = frame / 4;
    this.element = document.createElement("video");
    this.element.muted = true;
    this.element.playsInline = true;
    this.element.disableRemotePlayback = true;
  }

  get size(): Size | null {
    return this.#fallback ? this.#fallback.size : this.#size;
  }

  get length(): number {
    return this.#fallback ? this.#fallback.length : this.#length;
  }

  async load(): Promise<void> {
    const opened = await this.#open(this.#url).catch(() => null);
    if (this.#released) {
      opened?.dispose();
      return;
    }
    if (!opened || typeof MediaStreamTrackGenerator === "undefined") {
      opened?.dispose();
      await this.#useFallback();
      return;
    }
    this.#video = opened;
    this.#size = opened.size;
    this.#length = opened.duration;
    const streamTrack = new MediaStreamTrackGenerator({ kind: "video" });
    this.#track = streamTrack;
    this.#writer = streamTrack.writable.getWriter();
    this.element.srcObject = new MediaStream([streamTrack]);
    void this.element.play().catch(() => {});
  }

  seek(time: number): Promise<void> {
    if (this.#fallback) {
      return this.#fallback.seek(time);
    }
    if (this.#released || !this.#video) {
      return Promise.resolve();
    }
    const target = this.#within(time);
    if (this.#sought === target && this.#seeking === null) {
      return Promise.resolve();
    }
    this.#wantTarget = target;
    this.#seeking ??= this.#drainSeeks().finally(() => {
      this.#seeking = null;
    });
    return this.#seeking;
  }

  async present(): Promise<void> {
    if (this.#fallback || this.#released || !this.#writer || !this.#current) {
      return;
    }
    if (this.#shownTimestamp === this.#current.timestamp) {
      return;
    }
    // Its first picture stays black until a second frame arrives on the track.
    const times = this.#written === 0 ? 2 : 1;
    for (let index = 0; index < times; index += 1) {
      if (this.#released || !this.#writer || !this.#current) {
        return;
      }
      this.#written += 1;
      const shown = new Promise<void>((resolve) => {
        const late = setTimeout(resolve, SHOWN_MS);
        this.element.requestVideoFrameCallback(() => {
          clearTimeout(late);
          resolve();
        });
      });
      const raw = this.#current.toVideoFrame();
      const framed = new VideoFrame(raw, { timestamp: this.#written * 1000 });
      raw.close();
      await this.#writer.write(framed);
      await shown;
    }
    if (this.#current) {
      this.#shownTimestamp = this.#current.timestamp;
    }
  }

  follow(time: number, rate: number) {
    this.#fallback?.follow(time, rate);
  }

  rest() {
    this.#fallback?.rest();
  }

  release() {
    this.#released = true;
    this.#wantTarget = null;
    if (this.#fallback) {
      this.#fallback.release();
      return;
    }
    this.#current?.close();
    this.#current = null;
    this.#next?.close();
    this.#next = null;
    const stream = this.#stream;
    this.#stream = null;
    if (stream) {
      void stream.return(undefined).catch(() => {});
    }
    const writer = this.#writer;
    this.#writer = null;
    if (writer) {
      void writer.close().catch(() => {});
    }
    this.#track?.stop();
    this.#track = null;
    this.element.pause();
    this.element.srcObject = null;
    this.#video?.dispose();
    this.#video = null;
  }

  async #useFallback() {
    this.#fallback = new VideoFrames(
      this.#pool,
      this.#url,
      this.#name,
      this.#frame,
      this.element,
    );
    await this.#fallback.load();
  }

  #within(time: number): number {
    return Math.max(
      0,
      Math.min(time + this.#inside, Math.max(0, this.#length - 0.001)),
    );
  }

  async #drainSeeks() {
    while (
      !this.#released &&
      this.#wantTarget !== null &&
      this.#wantTarget !== this.#sought
    ) {
      const target = this.#wantTarget;
      await this.#advanceTo(target);
      this.#sought = target;
    }
  }

  async #advanceTo(target: number) {
    if (!this.#video || this.#released) {
      return;
    }
    const needsRestart =
      this.#stream === null ||
      this.#current === null ||
      target < this.#current.timestamp ||
      target - this.#current.timestamp > JUMP_SECONDS;
    if (needsRestart) {
      await this.#resetStream();
      if (this.#released || !this.#video) {
        return;
      }
      this.#stream = this.#video.samples(target);
      this.#streamDone = false;
      this.#current = await this.#pull();
      if (this.#released || !this.#current) {
        return;
      }
    }
    while (!this.#released && this.#current) {
      if (!this.#next && !this.#streamDone) {
        this.#next = await this.#pull();
      }
      if (this.#next && this.#next.timestamp <= target) {
        this.#current.close();
        this.#current = this.#next;
        this.#next = null;
      } else {
        break;
      }
    }
  }

  async #pull(): Promise<DecodedSample | null> {
    if (!this.#stream || this.#streamDone) {
      return null;
    }
    const step = await this.#stream.next();
    if (step.done) {
      this.#streamDone = true;
      return null;
    }
    if (this.#released) {
      step.value.close();
      return null;
    }
    return step.value;
  }

  async #resetStream() {
    this.#current?.close();
    this.#current = null;
    this.#next?.close();
    this.#next = null;
    const stream = this.#stream;
    this.#stream = null;
    this.#streamDone = false;
    if (stream) {
      await stream.return(undefined).catch(() => {});
    }
  }
}
