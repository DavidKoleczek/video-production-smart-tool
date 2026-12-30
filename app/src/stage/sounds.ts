import { fileKind, within } from "../timeline/evaluate.ts";
import type { Sounding } from "../timeline/sound.ts";
import type { Library } from "./library.ts";

/** A stretch of a file, ready to be played once. */
export type Playable = {
  output: AudioNode;
  /** Plays `length` of the file's seconds from `offset`, once the sound's own clock is at `at`. */
  start: (at: number, offset: number, length: number, loop: boolean) => void;
  stop: () => void;
  /** For what plays by a clock of its own: has it at `offset`, going on by `speed`, or tells it to get there. */
  follow?: (offset: number, speed: number, loop: boolean) => void;
};

/** What is played of a file. */
export type Part = {
  path: string;
  url: string;
  /** Where a piece of its sound alone is read from, already at its speed. */
  pieceAt: (from: number, length: number) => string;
  /** The seconds of the file it plays. */
  from: number;
  to: number;
  speed: number;
  loop: boolean;
  /** Already known file duration in seconds, avoiding a metadata probe when present. */
  duration?: number | null;
  /** Already known file size in bytes, avoiding fetching large video files whole for sound. */
  sizeBytes?: number;
};

/** What a sound takes of its file, for a video that plays at `rate`. */
export function partOf(
  library: Library,
  { asset, source, start, end, speed: own, loop }: Sounding,
  rate = 1,
): Part {
  const info = library.media(asset);
  const speed = own * rate;
  return {
    path: asset,
    url: library.asset(asset),
    pieceAt: (from, length) => library.sound(asset, from, length, speed),
    from: source,
    to: source + (end - start) * own,
    speed,
    loop,
    duration: info?.duration,
    sizeBytes: info?.sizeBytes,
  };
}

/** A piece of a file, or all of it. */
type File = {
  /** Resolves to whether there is something to hear. */
  reading: Promise<boolean>;
  isRead: boolean;
  /** Null for one that is played as it is read, or has no sound. */
  buffer: AudioBuffer | null;
  /** Where in the file it starts. */
  from: number;
  isLong: boolean;
  isSilent: boolean;
};

// What is held in memory starts on the very sample it should, at some 23 MB a minute. That is all of a file up to
// this long, and of a longer one the piece that is played. Only a longer piece is played as it is read.
const HELD_SECONDS = 300;
const HELD_BYTES = 200_000_000;
// Pieces start and end on multiples of this, so an edge that is trimmed is mostly in the piece that is here.
const PIECE_SECONDS = 10;
const MOST_BYTES = 600_000_000;
// Off by more than this, what plays as it is read is moved rather than sped up, which speech would show.
const FAR_SECONDS = 0.15;
const NEAR_SECONDS = 0.03;

/** The piece of a long file that has all of a part of it. */
function pieceOf({ from, to }: Part): { from: number; length: number } {
  const start = Math.floor(from / PIECE_SECONDS) * PIECE_SECONDS;
  const end = Math.ceil(to / PIECE_SECONDS) * PIECE_SECONDS;
  return { from: start, length: end - start };
}

const isPiece = (whole: File, { from, to, speed, loop }: Part) =>
  whole.isLong && speed === 1 && !loop && to - from <= HELD_SECONDS;

function keyOf(part: Part): string {
  const { from, length } = pieceOf(part);
  return `${part.url}\n${from}+${length}`;
}

/** The sound of files, by the URL they are read from. */
export class SoundFiles {
  readonly #context: BaseAudioContext;
  readonly #files = new Map<string, File>();

  constructor(context: BaseAudioContext) {
    this.#context = context;
  }

  /** Whether it is being read, or was. */
  has(part: Part): boolean {
    const whole = this.#files.get(part.url);
    return (
      !!whole &&
      (!whole.isRead || !isPiece(whole, part) || this.#files.has(keyOf(part)))
    );
  }

  /** Reads what is played of a file, once, and resolves to why it cannot be heard, or to null. */
  async read(part: Part): Promise<string | null> {
    const { path, url, pieceAt, duration, sizeBytes } = part;
    const whole = this.#file(url, 0, async (file) => {
      // A video is mostly picture bytes, and decoding it whole drops the silence before sound that starts after the
      // picture. The pieces from the server are only sound, and have that silence.
      if (fileKind(path) === "video" || (sizeBytes ?? 0) > HELD_BYTES) {
        file.isLong = true;
        return;
      }
      const length = duration ?? (await lengthOf(url));
      file.isLong = length > HELD_SECONDS;
      if (!file.isLong) {
        await this.#hold(url, file);
      }
    });
    if (!(await whole.reading)) {
      // A video without sound fails the same way, and there is nothing wrong with one.
      return fileKind(path) === "audio"
        ? `${path.slice(path.lastIndexOf("/") + 1)} cannot be played. Put the file back if it is gone, or convert it to a WAV or an MP3.`
        : null;
    }
    if (isPiece(whole, part)) {
      const { from, length } = pieceOf(part);
      await this.#file(keyOf(part), from, (file) =>
        this.#hold(pieceAt(from, length), file),
      ).reading;
    }
    return null;
  }

  /** What is played of a file, once it is read; null until then, and for one with no sound. */
  playable(part: Part): Playable | null {
    const file = this.#there(part);
    if (!file) {
      return null;
    }
    // Only an element changes speed without changing pitch, and only what is listened to has one.
    return file.buffer && part.speed === 1
      ? held(this.#context, file.buffer, file.from)
      : streamed(this.#context as AudioContext, part.url);
  }

  /** The sound of a file that is held in memory, from its second `from` on; null for one that is not. */
  held(part: Part): { buffer: AudioBuffer; from: number } | null {
    const { buffer = null, from = 0 } = this.#there(part) ?? {};
    return buffer && { buffer, from };
  }

  #there(part: Part): File | null {
    const whole = this.#files.get(part.url);
    if (!whole?.isRead || whole.isSilent) {
      return null;
    }
    const isInPiece = isPiece(whole, part);
    const key = isInPiece ? keyOf(part) : part.url;
    const file = this.#files.get(key);
    if (!file?.isRead) {
      return null;
    }
    // Used last, so let go of last.
    this.#files.delete(key);
    this.#files.set(key, file);
    return file;
  }

  /** The file kept under `key`, read by `read` when it is not there yet. */
  #file(key: string, from: number, read: (file: File) => Promise<void>): File {
    const known = this.#files.get(key);
    if (known) {
      return known;
    }
    const file: File = {
      reading: Promise.resolve(true),
      isRead: false,
      buffer: null,
      from,
      isLong: false,
      isSilent: false,
    };
    file.reading = read(file)
      .catch(() => {
        file.isSilent = true;
      })
      .then(() => {
        file.isRead = true;
        return !file.isSilent;
      });
    this.#files.set(key, file);
    return file;
  }

  async #hold(url: string, file: File) {
    const answer = await fetch(url);
    if (!answer.ok) {
      throw new Error(answer.statusText);
    }
    if (Number(answer.headers.get("Content-Length")) > HELD_BYTES) {
      await answer.body?.cancel();
      file.isLong = true;
      return;
    }
    file.buffer = await this.#context.decodeAudioData(
      await answer.arrayBuffer(),
    );
    this.#makeRoom();
  }

  #makeRoom() {
    let bytes = 0;
    for (const [url, { buffer }] of [...this.#files].reverse()) {
      bytes += buffer ? buffer.length * buffer.numberOfChannels * 4 : 0;
      if (buffer && bytes > MOST_BYTES) {
        this.#files.delete(url);
      }
    }
  }
}

/** How many seconds a file is, from its first bytes. */
function lengthOf(url: string): Promise<number> {
  const element = document.createElement("audio");
  element.preload = "metadata";
  return new Promise<number>((resolve, reject) => {
    element.addEventListener("loadedmetadata", () => resolve(element.duration));
    element.addEventListener("error", () => reject(new Error(url)));
    element.src = url;
  }).finally(() => {
    element.removeAttribute("src");
    element.load();
  });
}

/** Plays from memory, where the file is there from its second `from` on. */
function held(
  context: BaseAudioContext,
  buffer: AudioBuffer,
  from: number,
): Playable {
  const output = new AudioBufferSourceNode(context, { buffer });
  return {
    output,
    start: (at, offset, length, loop) => {
      output.loop = loop;
      output.start(
        Math.max(0, at),
        within(offset - from, buffer.duration, loop),
        length,
      );
    },
    stop: () => {
      output.stop();
      output.disconnect();
    },
  };
}

function streamed(context: AudioContext, url: string): Playable {
  const element = document.createElement("audio");
  element.src = url;
  const output = new MediaElementAudioSourceNode(context, {
    mediaElement: element,
  });
  let playPending = false;
  return {
    output,
    start: (_at, offset) => {
      element.currentTime = offset;
    },
    stop: () => {
      playPending = false;
      element.pause();
      output.disconnect();
      element.removeAttribute("src");
      element.load();
    },
    follow: (offset, speed, loop) => {
      const { duration } = element;
      if (element.seeking || !Number.isFinite(duration)) {
        return;
      }
      if (offset >= duration && !loop) {
        element.pause();
        return;
      }
      const wanted = within(offset, duration, loop);
      const behind = wanted - element.currentTime;
      if (Math.abs(behind) > FAR_SECONDS * Math.max(1, speed)) {
        element.currentTime = wanted;
      }
      const steer = Math.abs(behind) > NEAR_SECONDS ? Math.sign(behind) : 0;
      // The rates a browser plays sound at.
      const rate = Math.min(16, Math.max(0.0625, speed * (1 + steer * 0.03)));
      if (element.playbackRate !== rate) {
        element.playbackRate = rate;
      }
      if (element.paused && !playPending) {
        playPending = true;
        void element
          .play()
          .catch(() => {})
          .finally(() => {
            playPending = false;
          });
      }
    },
  };
}
