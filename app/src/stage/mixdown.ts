import { within } from "../timeline/evaluate.ts";
import { soundsOf, type Sounding, type Treatment } from "../timeline/sound.ts";
import type { Kit } from "./kit.ts";
import { partOf, SoundFiles, type Part } from "./sounds.ts";
import { Strip } from "./strip.ts";

const RATE = 48_000;
// The most of a file that is asked for at once.
const PIECE_SECONDS = 300;

/** When `offset` seconds into a file is heard, and what plays it from there. */
type Place = { at: number; buffer: AudioBuffer; offset: number };

/**
 * What is heard in a sequence between two moments, as it plays but not as long as that takes: through the same effects,
 * gains, and fades. Null when nothing is.
 */
export async function mixdown(
  kit: Kit,
  sequence: string,
  from: number,
  to: number,
): Promise<AudioBuffer | null> {
  const soundings = soundsOf(kit.document, sequence).filter(
    ({ asset, start, end }) =>
      kit.library.media(asset)?.hasAudio !== false && end > from && start < to,
  );
  if (soundings.length === 0) {
    return null;
  }
  const context = new OfflineAudioContext(
    2,
    Math.ceil((to - from) * RATE),
    RATE,
  );
  const files = new SoundFiles(context);
  const strips = new Map<string, Strip>();
  const stripOf = (treatment: Treatment, start: number): Strip => {
    let strip = strips.get(treatment.path);
    if (!strip) {
      const { bus } = treatment;
      const next = bus ? stripOf(bus, start).input : context.destination;
      strip = new Strip(kit, context, treatment, next, start);
      strips.set(treatment.path, strip);
    }
    return strip;
  };
  const when = (time: number) => Math.max(0, time - from);

  await Promise.all(
    soundings.map(async (sounding) => {
      const { path, start, end } = sounding;
      const strip = stripOf(sounding, start);
      const problem = await placed(
        kit,
        context,
        files,
        sounding,
        Math.max(from, start),
        ({ at, buffer, offset }, length, loop) => {
          const source = new AudioBufferSourceNode(context, { buffer, loop });
          source.connect(strip.input);
          source.start(when(at), offset, length);
        },
      );
      if (problem !== null) {
        kit.problems.set(`${path}/fx:sound`, problem);
      }
      await strip.ready;
      strip.shape(Math.max(from, start), Math.min(to, end), end, when);
    }),
  );
  const own = new Set(soundings.map(({ path }) => path));
  for (const [path, strip] of strips) {
    await strip.ready;
    if (!own.has(path)) {
      strip.shape(from, to, Infinity, when);
    }
  }
  return context.startRendering();
}

/** Has `play` play a sound from `first` on, whole or piece by piece. Returns why it cannot be heard, or null. */
async function placed(
  kit: Kit,
  context: BaseAudioContext,
  files: SoundFiles,
  sounding: Sounding,
  first: number,
  play: (place: Place, length: number, loop: boolean) => void,
): Promise<string | null> {
  const { start, end, source, speed, loop } = sounding;
  const part = partOf(kit.library, sounding);
  const problem = await files.read(part);
  if (problem !== null) {
    return problem;
  }
  const offset = source + (first - start) * speed;
  const held = speed === 1 ? files.held(part) : null;
  if (held) {
    const { buffer } = held;
    const inside = within(offset - held.from, buffer.duration, loop);
    play({ at: first, buffer, offset: inside }, end - first, loop);
    return null;
  }
  for await (const { at, buffer } of pieces(
    context,
    part,
    first,
    end,
    offset,
  )) {
    play({ at, buffer, offset: 0 }, buffer.duration, false);
  }
  return null;
}

/** What is not held whole, one piece after another, each already at the speed it is heard at. */
async function* pieces(
  context: BaseAudioContext,
  { pieceAt, speed, loop, duration }: Part,
  first: number,
  end: number,
  offset: number,
): AsyncGenerator<{ at: number; buffer: AudioBuffer }> {
  const length = duration ?? 0;
  let at = first;
  let next = offset;
  while (length > 0 && at < end && (loop || next < length)) {
    const from = within(next, length, loop);
    const taken = Math.min(PIECE_SECONDS, length - from, (end - at) * speed);
    const answer = await fetch(pieceAt(from, taken));
    // A video can say it has sound and have none there, which is silence.
    if (answer.ok) {
      const bytes = await answer.arrayBuffer();
      yield { at, buffer: await context.decodeAudioData(bytes) };
    }
    at += taken / speed;
    next += taken;
  }
}
