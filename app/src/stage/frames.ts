import type { Size } from "./geometry.ts";

/**
 * Where the pictures of a file come from. Videos come from a `<video>` now; a decoder of our own can take its place
 * behind this. Times are the file's own, already looped or held at an end.
 */
export interface FrameSource {
  /** What shows the picture. It keeps the last one until the next is ready. */
  readonly element: HTMLElement;
  /** Its size as recorded; null until it is loaded. */
  readonly size: Size | null;
  /** Seconds; null for a picture that does not move. */
  readonly length: number | null;
  /** Whether it goes around by itself, as a GIF does. */
  readonly loops: boolean;
  /** Reads the file, up to having something to show. Fails with what a person can do about it. */
  load(): Promise<void>;
  /** Shows exactly the frame at `time`, and resolves once it does. */
  seek(time: number): Promise<void>;
  /** Pushes the sought frame to the element once it is visible and sized, when `seek` defers presentation. */
  present?(): Promise<void>;
  /** Shows `time` as well as it can without waiting, when that goes on by `rate` seconds a second. */
  follow(time: number, rate: number): void;
  /** Stops it from playing on. */
  rest(): void;
  release(): void;
}

// The rates a browser plays a video at; it refuses others.
const SLOWEST = 0.0625;
const FASTEST = 16;
// Less than this apart, a video is where it should be. Past the second it cannot catch up without being seen to.
// Wide enough for one frame of 24 fps footage so presentation steps do not flip playbackRate every frame.
const NEAR_SECONDS = 0.05;
const FAR_SECONDS = 0.5;
// How much faster or slower a video plays to catch up, by how far it is off. From HyperFrames' mediaSteer.ts.
const STEER = [
  { from: 0.3, by: 0.25 },
  { from: 0.1, by: 0.1 },
  { from: 0, by: 0.04 },
];
const STEERED_SECONDS = 0.015;
// How long a newly started or hard-seeked video gets to spin up its decoder before another hard seek is allowed.
const CATCH_UP_MS = 800;
const HARD_SEEK_COOLDOWN_MS = 500;
const JUMP_COOLDOWN_MS = 120;
// Kept with their file loaded, so going back to one, or on to the next part of the same file, shows at once.
// Kept small so idle elements do not exhaust browser hardware decoders or HTTP/1.1 connection slots.
const IDLE_VIDEOS = 3;

/** Video elements that are not in use, by the URL they have loaded. */
export class VideoPool {
  #idle: HTMLVideoElement[] = [];

  take(url: string): HTMLVideoElement {
    const at = this.#idle.findIndex((video) => video.src === url);
    if (at >= 0) {
      const reused = this.#idle.splice(at, 1)[0];
      reused.playbackRate = 1;
      return reused;
    }
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.disableRemotePlayback = true;
    video.preload = "auto";
    video.src = url;
    return video;
  }

  give(video: HTMLVideoElement) {
    video.pause();
    video.playbackRate = 1;
    video.remove();
    if (video.error) {
      return;
    }
    this.#idle.unshift(video);
    for (const old of this.#idle.splice(IDLE_VIDEOS)) {
      // What makes the browser let go of the file and its decoder now rather than some time later.
      old.removeAttribute("src");
      old.load();
    }
  }
}

/** Pure steering step for a playing video `behind` seconds from target. Exported for tests. */
export function nextSteering(current: number, behind: number): number {
  const off = Math.abs(behind);
  const toward = Math.sign(behind);
  if (off > NEAR_SECONDS) {
    return toward * STEER.find(({ from }) => off > from)!.by;
  }
  if (off < STEERED_SECONDS || toward !== Math.sign(current)) {
    return 0;
  }
  return current;
}

/** Why a file that did not load did not. */
async function whyNot(url: string, name: string): Promise<Error> {
  const answer = await fetch(url, { headers: { Range: "bytes=0-0" } }).catch(
    () => null,
  );
  return new Error(
    answer && answer.ok
      ? `${name} is in a format this app cannot play. Convert it to an H.264 MP4, or to a PNG for a picture.`
      : `${name} is missing. Put the file back, or choose another for this clip.`,
  );
}

export class VideoFrames implements FrameSource {
  readonly element: HTMLVideoElement;
  readonly loops = false;
  readonly #url: string;
  readonly #name: string;
  readonly #pool: VideoPool;
  readonly #pooled: boolean;
  // Into the frame rather than on its edge, where rounding would show the one before. A quarter of the video's own
  // frame is inside the file's for one of up to twice the rate.
  readonly #inside: number;
  readonly #listening = new AbortController();
  #arrived: (() => void)[] = [];
  /** Exact still time asked for by `seek` or non-native-rate `follow`; null during continuous playback. */
  #wantSeek: number | null = null;
  /** The exact still time last applied in `#go`; null once playing continuously. */
  #sought: number | null = null;
  #steering = 0;
  #playPending = false;
  #catchingUp = false;
  #lastHardSeekAt = 0;

  constructor(
    pool: VideoPool,
    url: string,
    name: string,
    frame: number,
    element?: HTMLVideoElement,
  ) {
    this.#pooled = element === undefined;
    if (element) {
      element.muted = true;
      element.playsInline = true;
      element.disableRemotePlayback = true;
      element.preload = "auto";
      element.src = url;
      this.element = element;
    } else {
      this.element = pool.take(url);
    }
    this.#pool = pool;
    this.#url = url;
    this.#name = name;
    this.#inside = frame / 4;
    const { signal } = this.#listening;
    this.element.addEventListener("seeked", () => this.#onSeeked(), { signal });
    this.element.addEventListener("error", () => this.#arrive(), { signal });
  }

  get size(): Size | null {
    const { videoWidth: width, videoHeight: height } = this.element;
    return width > 0 ? { width, height } : null;
  }

  get length(): number {
    return Number.isFinite(this.element.duration) ? this.element.duration : 0;
  }

  async load() {
    const { element } = this;
    if (element.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
      await new Promise<void>((resolve) => {
        const { signal } = this.#listening;
        const done = () => resolve();
        element.addEventListener("loadeddata", done, { once: true, signal });
        element.addEventListener("error", done, { once: true, signal });
        signal.addEventListener("abort", done, { once: true });
        if (element.error) {
          resolve();
        }
      });
    }
    if (element.error) {
      throw await whyNot(this.#url, this.#name);
    }
  }

  seek(time: number): Promise<void> {
    this.rest();
    const target = this.#within(time);
    this.#wantSeek = target;
    if (
      !this.element.seeking &&
      this.#sought === target &&
      Math.abs(this.element.currentTime - target) < 1e-3
    ) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.#arrived.push(resolve);
      this.#go();
    });
  }

  follow(time: number, rate: number) {
    const { element } = this;
    if (rate < SLOWEST || rate > FASTEST) {
      // Held, or played in a way the browser does not: one frame after another, as fast as they come.
      this.rest();
      this.#wantSeek = this.#within(time);
      this.#go();
      return;
    }
    // Continuous playback owns the element now, so an earlier still seek must not yank `currentTime` back on `seeked`.
    this.#wantSeek = null;
    this.#sought = null;
    this.#arrive();
    if (
      element.readyState < HTMLMediaElement.HAVE_CURRENT_DATA ||
      element.seeking
    ) {
      return;
    }
    const target = Math.max(0, Math.min(time, this.length));
    const behind = target - element.currentTime;
    const off = Math.abs(behind);
    const now = performance.now();
    // Calling `play()` on an ended element restarts it from 0; stay on the final frame instead.
    const atEnd = element.ended && target >= this.length - NEAR_SECONDS;
    if (atEnd) {
      return;
    }
    if (
      this.#catchingUp &&
      (off <= NEAR_SECONDS || now - this.#lastHardSeekAt > CATCH_UP_MS)
    ) {
      this.#catchingUp = false;
    }
    const far = FAR_SECONDS * Math.max(1, rate);
    const needsStartSeek = element.paused && off > NEAR_SECONDS;
    const isJump =
      off > far * 2 && now - this.#lastHardSeekAt > JUMP_COOLDOWN_MS;
    const isFar =
      off > far &&
      !this.#catchingUp &&
      now - this.#lastHardSeekAt > HARD_SEEK_COOLDOWN_MS;
    if (needsStartSeek || isJump || isFar) {
      element.currentTime = target;
      this.#steering = 0;
      this.#catchingUp = true;
      this.#lastHardSeekAt = now;
    } else {
      this.#steering = nextSteering(this.#steering, behind);
    }
    const wanted = Math.min(
      FASTEST,
      Math.max(SLOWEST, rate * (1 + this.#steering)),
    );
    if (Math.abs(element.playbackRate - wanted) > 1e-3) {
      element.playbackRate = wanted;
    }
    if (element.paused && !this.#playPending) {
      this.#catchingUp = true;
      this.#lastHardSeekAt = now;
      this.#playPending = true;
      // Refused, or cut short by a pause, it stays on its picture, and a later frame tries again.
      void element
        .play()
        .catch(() => {})
        .finally(() => {
          this.#playPending = false;
        });
    }
  }

  rest() {
    this.#steering = 0;
    this.#catchingUp = false;
    this.#playPending = false;
    if (!this.element.paused) {
      this.element.pause();
    }
    if (this.element.playbackRate !== 1) {
      this.element.playbackRate = 1;
    }
  }

  release() {
    this.#wantSeek = null;
    this.#sought = null;
    this.rest();
    this.#listening.abort();
    this.#arrive();
    if (this.#pooled) {
      this.#pool.give(this.element);
    } else {
      this.element.remove();
      this.element.removeAttribute("src");
      this.element.load();
    }
  }

  #within(time: number): number {
    return Math.max(0, Math.min(time + this.#inside, this.length - 0.001));
  }

  #onSeeked() {
    if (this.#wantSeek !== null) {
      this.#go();
    }
  }

  /** Goes to the newest frame asked for, once it is done with the one before, so a long drag still shows some. */
  #go() {
    const { element } = this;
    if (element.seeking || this.#wantSeek === null) {
      return;
    }
    if (this.#sought !== this.#wantSeek) {
      const target = this.#wantSeek;
      this.#sought = target;
      if (Math.abs(element.currentTime - target) < 1e-4) {
        this.#arrive();
        return;
      }
      element.currentTime = target;
      // If the browser treated the assignment as a no-op, no `seeked` event will fire.
      if (!element.seeking) {
        this.#arrive();
      }
    } else {
      this.#arrive();
    }
  }

  #arrive() {
    for (const resolve of this.#arrived.splice(0)) {
      resolve();
    }
  }
}

/** A picture that does not move. */
export class StillFrames implements FrameSource {
  readonly element = document.createElement("img");
  readonly length = null;
  readonly loops = false;
  readonly #url: string;
  readonly #name: string;

  constructor(url: string, name: string) {
    this.#url = url;
    this.#name = name;
  }

  get size(): Size | null {
    const { naturalWidth: width, naturalHeight: height } = this.element;
    return width > 0 ? { width, height } : null;
  }

  async load() {
    this.element.decoding = "sync";
    this.element.src = this.#url;
    try {
      await this.element.decode();
    } catch {
      throw await whyNot(this.#url, this.#name);
    }
  }

  seek(): Promise<void> {
    return Promise.resolve();
  }

  follow() {}

  rest() {}

  release() {
    this.element.removeAttribute("src");
  }
}

/** A picture that may move, such as a GIF. An `<img>` would play it by a clock of its own. */
export class AnimatedFrames implements FrameSource {
  readonly element = document.createElement("canvas");
  readonly loops = true;
  readonly #url: string;
  readonly #name: string;
  #decoder: ImageDecoder | null = null;
  /** When each of its pictures starts, in seconds. */
  #starts: number[] = [];
  #length = 0;
  #shown = -1;
  #wanted = 0;
  #drawing: Promise<void> | null = null;

  constructor(url: string, name: string) {
    this.#url = url;
    this.#name = name;
  }

  get size(): Size | null {
    return this.#shown < 0 ? null : this.element;
  }

  get length(): number | null {
    return this.#starts.length > 1 ? this.#length : null;
  }

  async load() {
    try {
      const answer = await fetch(this.#url);
      const type = answer.headers.get("Content-Type") ?? "";
      if (!answer.ok || !answer.body) {
        throw new Error(answer.statusText);
      }
      this.#decoder = new ImageDecoder({ data: answer.body, type });
      await this.#decoder.completed;
      const count = this.#decoder.tracks.selectedTrack?.frameCount ?? 1;
      for (let frameIndex = 0; frameIndex < count; frameIndex += 1) {
        const { image } = await this.#decoder.decode({ frameIndex });
        this.#starts.push(this.#length);
        // Browsers show a picture with next to no length for a tenth of a second, and files count on it.
        const lasts = (image.duration ?? 0) / 1e6;
        this.#length += lasts > 0.01 ? lasts : 0.1;
        image.close();
      }
      await this.#draw();
    } catch {
      throw await whyNot(this.#url, this.#name);
    }
  }

  async seek(time: number) {
    this.follow(time);
    while (this.#drawing) {
      await this.#drawing;
    }
  }

  follow(time: number) {
    this.#wanted = Math.max(
      0,
      this.#starts.findLastIndex((start) => start <= time + 1e-6),
    );
    this.#drawing ??= this.#draw().finally(() => {
      this.#drawing = null;
    });
  }

  rest() {}

  release() {
    this.#decoder?.close();
    this.#decoder = null;
  }

  async #draw() {
    while (this.#decoder && this.#shown !== this.#wanted) {
      const frameIndex = this.#wanted;
      const { image } = await this.#decoder.decode({ frameIndex });
      if (this.#shown < 0) {
        this.element.width = image.displayWidth;
        this.element.height = image.displayHeight;
      }
      const context = this.element.getContext("2d")!;
      context.clearRect(0, 0, this.element.width, this.element.height);
      context.drawImage(image, 0, 0);
      image.close();
      this.#shown = frameIndex;
    }
  }
}

/** What reads the pictures of a file, going by its name. */
export function framesOf(
  pool: VideoPool,
  path: string,
  url: string,
  kind: "video" | "image",
  frame: number,
): FrameSource {
  const name = path.slice(path.lastIndexOf("/") + 1);
  if (kind === "video") {
    return new VideoFrames(pool, url, name, frame);
  }
  return /\.(gif|webp)$/i.test(path) && "ImageDecoder" in window
    ? new AnimatedFrames(url, name)
    : new StillFrames(url, name);
}
