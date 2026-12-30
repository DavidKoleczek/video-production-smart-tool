import "./stage.css";
import "./exporting.css";

import { exactRate, timeOf } from "../timeline/time.ts";
import { describe } from "./dom.ts";
import {
  canvas,
  Drawing,
  fontsReady,
  pen,
  tell,
  type Asked as Shown,
} from "./drawing.ts";
import { mixdown } from "./mixdown.ts";
import type { StageProblem } from "./protocol.ts";

/** What to export, and how. */
type Asked = Shown & {
  /** The first frame, and the one after the last. */
  from: number;
  to: number;
  /** The frame range to mix sound over; defaults to `[from, to)`, and null skips sound (for parallel shards). */
  sound?: { from: number; to: number } | null;
  /** The encoder's own scale, lower being better. */
  quantizer: number;
  /** For an encoder without such a scale, in bits a second. */
  bitrate: number;
};

/** What came of it, in the order it is needed. */
type Exported =
  /** Left and right in turns, as 32-bit floats. */
  | { kind: "sound"; rate: number; data: string }
  /** How its colors were turned into what H.264 has, as WebCodecs names it. */
  | { kind: "colors"; matrix: string }
  /** The next picture, as H.264. */
  | { kind: "picture"; data: string }
  | { kind: "done" }
  /** What cannot be drawn or heard as it should be, which ends it. */
  | { kind: "wrong"; wrong: StageProblem[] }
  | { kind: "failed"; said: string };

declare global {
  interface Window {
    exportVideo?: (asked: Asked) => void;
  }
}

// How long before a clip is on screen it is made ready.
const NEAR_SECONDS = 2.5;
// How many pictures wait for the encoder, which works on several at once.
const MOST_WAITING = 4;
const SOUND_BYTES = 1_000_000;

const say = (message: Exported) => tell(message);

window.exportVideo = (asked) => {
  exportAll(asked).then(
    () => say({ kind: "done" }),
    (cause: unknown) =>
      say(
        cause instanceof Wrong
          ? { kind: "wrong", wrong: cause.wrong }
          : { kind: "failed", said: describe(cause) },
      ),
  );
};

class Wrong extends Error {
  readonly wrong: StageProblem[];

  constructor(wrong: StageProblem[]) {
    super("Something in the video cannot be drawn.");
    this.wrong = wrong;
  }
}

async function exportAll(asked: Asked) {
  const { sequence, from, to } = asked;
  const { fps } = asked.document;
  const drawing = new Drawing(asked);
  const refuse = () => {
    const { wrong } = drawing;
    if (wrong.length > 0) {
      throw new Wrong(wrong);
    }
  };
  try {
    const soundRange = asked.sound === undefined ? { from, to } : asked.sound;
    const soundReady = soundRange
      ? mixdown(
          drawing.kit,
          sequence,
          timeOf(soundRange.from, fps),
          timeOf(soundRange.to, fps),
        )
      : Promise.resolve(null);
    const encoderReady = wayFor(asked).then(async (way) => ({
      way,
      colors: await colorsOf(way),
    }));
    const firstPicture = from < to ? drawing.at(from, NEAR_SECONDS) : null;
    const firstReady = firstPicture
      ? drawing.prepare(firstPicture)
      : Promise.resolve();

    // Overlap font loading, audio mixdown, first-frame asset load, and cold hardware encoder init.
    const [, soundResult, encoderResult, firstResult] =
      await Promise.allSettled([
        fontsReady(),
        soundReady,
        encoderReady,
        firstReady,
      ]);
    refuse();
    if (soundResult.status === "rejected") {
      throw soundResult.reason;
    }
    if (encoderResult.status === "rejected") {
      throw encoderResult.reason;
    }
    if (firstResult.status === "rejected") {
      throw firstResult.reason;
    }
    if (soundResult.value) {
      tellSound(soundResult.value);
    }
    const { way, colors } = encoderResult.value;
    const { matrix, fullRange } = colors;
    say({ kind: "colors", matrix: matrix ?? "bt709" });
    const encoder = encoderOf(way, asked);
    for (let frame = from; frame < to; frame += 1) {
      const picture =
        frame === from && firstPicture
          ? firstPicture
          : drawing.at(frame, NEAR_SECONDS);
      if (frame > from) {
        await drawing.prepare(picture);
      }
      await drawing.draw(picture);
      refuse();
      await drawing.paint(fullRange === true);
      await encoder.encode(frame - from);
      drawing.tidy(picture, 1);
    }
    await encoder.finish();
  } finally {
    drawing.dispose();
  }
}

/** What makes H.264 of the canvas: the graphics card at a fixed quality, or else the browser itself. */
function wayFor(asked: Asked): Promise<VideoEncoderConfig> {
  const rate = exactRate(asked.document.fps);
  const common = {
    width: asked.width,
    height: asked.height,
    latencyMode: "quality",
    avc: { format: "annexb" },
  } as const;
  const card = {
    ...common,
    hardwareAcceleration: "prefer-hardware",
    bitrateMode: "quantizer",
  } as const;
  return firstSupported(
    // The second takes pictures that are larger than the first does.
    ["avc1.640034", "avc1.64003e"].flatMap((codec) => [
      { ...card, codec, framerate: rate },
      // Chrome turns down more than it is sure a card can do. At a fixed quality the rate changes nothing else.
      { ...card, codec, framerate: 30 },
      {
        ...common,
        codec,
        framerate: rate,
        bitrateMode: "variable",
        bitrate: asked.bitrate,
      },
    ]),
  );
}

/**
 * What an encoder makes of the canvas's colors, which it only says with its first picture. Those of a graphics card go
 * from black to white by all there is, while a video has a little room at both ends, which some players count on whatever
 * it says of itself.
 */
async function colorsOf(way: VideoEncoderConfig): Promise<VideoColorSpaceInit> {
  let found: VideoColorSpaceInit = {};
  const encoder = new VideoEncoder({
    output: (_, metadata) => {
      found = metadata?.decoderConfig?.colorSpace ?? found;
    },
    error: () => {},
  });
  encoder.configure(way);
  pen().fillRect(0, 0, 1, 1);
  const picture = new VideoFrame(canvas, { timestamp: 0, alpha: "discard" });
  encoder.encode(picture, { keyFrame: true });
  picture.close();
  // One that fails says why once it is used.
  await encoder.flush().catch(() => {});
  return found;
}

function encoderOf(way: VideoEncoderConfig, asked: Asked) {
  const rate = exactRate(asked.document.fps);
  const every = Math.max(1, Math.round(rate));
  let failure: Error | null = null;
  const encoder = new VideoEncoder({
    output: (chunk) => {
      const bytes = new Uint8Array(chunk.byteLength);
      chunk.copyTo(bytes);
      say({ kind: "picture", data: bytes.toBase64() });
    },
    error: (error) => {
      failure = error;
    },
  });
  encoder.configure(way);
  const goOn = () => {
    if (failure) {
      throw failure;
    }
  };
  return {
    async encode(index: number) {
      const timestamp = Math.round((index * 1e6) / rate);
      const picture = new VideoFrame(canvas, { timestamp, alpha: "discard" });
      goOn();
      encoder.encode(picture, {
        // One that stands alone every second is where a player can jump to.
        keyFrame: index % every === 0,
        ...(way.bitrateMode === "quantizer"
          ? { avc: { quantizer: asked.quantizer } }
          : {}),
      });
      picture.close();
      while (encoder.encodeQueueSize > MOST_WAITING) {
        await new Promise((resolve) =>
          encoder.addEventListener("dequeue", resolve, { once: true }),
        );
        goOn();
      }
    },
    async finish() {
      await encoder.flush();
      goOn();
      encoder.close();
    },
  };
}

async function firstSupported(
  ways: VideoEncoderConfig[],
): Promise<VideoEncoderConfig> {
  for (const way of ways) {
    if ((await VideoEncoder.isConfigSupported(way)).supported) {
      return way;
    }
  }
  throw new Error(
    "This computer has no video encoder for that size. Export it smaller.",
  );
}

function tellSound(sound: AudioBuffer) {
  const sides = [sound.getChannelData(0), sound.getChannelData(1)];
  const both = new Float32Array(sound.length * 2);
  for (let index = 0; index < sound.length; index += 1) {
    both[index * 2] = sides[0][index];
    both[index * 2 + 1] = sides[1][index];
  }
  const bytes = new Uint8Array(both.buffer);
  for (let at = 0; at < bytes.length; at += SOUND_BYTES) {
    const data = bytes.subarray(at, at + SOUND_BYTES).toBase64();
    say({ kind: "sound", rate: sound.sampleRate, data });
  }
}
