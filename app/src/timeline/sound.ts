import type {
  AppliedEffect,
  Clip,
  Sequence,
  Track,
  VideoDocument,
} from "../connection/api.gen.ts";
import { numberAt } from "./animate.ts";
import { holds, transitionSpan } from "./edits.ts";
import { DEEPEST, fileKind } from "./evaluate.ts";
import { endOf, lengthOf, settled } from "./time.ts";

/** What is done to a sound: its effects in their order, then how loud it is, then where it is. */
export type Treatment = {
  /** Its clip's or track's id after those of the clips it is nested in. */
  path: string;
  effects: AppliedEffect[];
  /** What the keys of its effects go by, at a time of the sequence that is played. */
  clockAt: (time: number) => number;
  /** How loud it is at a time of the sequence that is played, where 1 is as it was recorded. */
  gainAt: (time: number) => number;
  /** From -1, left, to 1, right. */
  panAt: (time: number) => number;
  /** Where it goes from here together with others; null for straight into the mix. */
  bus: Treatment | null;
};

/** A stretch of a file that is heard. */
export type Sounding = Treatment & {
  asset: string;
  /** When it is heard, in the seconds of the sequence that is played. */
  start: number;
  end: number;
  /** Where in the file it starts, before the file is looped. */
  source: number;
  speed: number;
  loop: boolean;
};

type Stretch = { start: number; end: number };

// Quieter than this is silence.
const SILENT_DB = -60;

export function gainOf(decibels: number): number {
  return decibels <= SILENT_DB ? 0 : 10 ** (decibels / 20);
}

const clamp = (value: number) => Math.min(1, Math.max(0, value));
const sideways = (value: number) => Math.min(1, Math.max(-1, value));
// Equal power, so two sounds that cross are as loud together as each is alone.
const rising = (progress: number) => Math.sin((clamp(progress) * Math.PI) / 2);

/** How a clip's own fades leave it, `t` seconds from its start. */
export function fadeAt({ sound, duration }: Clip, t: number): number {
  const start = sound.fade_in > 0 ? rising(t / sound.fade_in) : 1;
  const end = sound.fade_out > 0 ? rising((duration - t) / sound.fade_out) : 1;
  return start * end;
}

/**
 * How far down a track is at `time`, from 0 to 1, for what is heard on the tracks it makes room for. It is all the way
 * down as each stretch starts, and comes back after the last.
 */
export function duckAt(
  stretches: Stretch[],
  { attack, release }: { attack: number; release: number },
  time: number,
): number {
  let down = 0;
  for (const { start, end } of stretches) {
    if (time >= start && time < end) {
      return 1;
    }
    if (time < start && time > start - attack) {
      down = Math.max(down, 1 - (start - time) / attack);
    } else if (time >= end && time < end + release) {
      down = Math.max(down, 1 - (time - end) / release);
    }
  }
  return down;
}

/** `treated` with `outer` after everything done to it. What has no effects needs no place of its own to come together
 * in, so there the gains are only multiplied. */
function within<Kept extends Treatment>(treated: Kept, outer: Treatment): Kept {
  if (treated.bus) {
    return { ...treated, bus: within(treated.bus, outer) };
  }
  if (outer.effects.length > 0) {
    return { ...treated, bus: outer };
  }
  return {
    ...treated,
    gainAt: (time) => treated.gainAt(time) * outer.gainAt(time),
    panAt: (time) => sideways(treated.panAt(time) + outer.panAt(time)),
  };
}

/** `treated` as it is `seconds` later. */
function later<Kept extends Treatment>(treated: Kept, seconds: number): Kept {
  const { clockAt, gainAt, panAt, bus } = treated;
  return {
    ...treated,
    clockAt: (time) => clockAt(time - seconds),
    gainAt: (time) => gainAt(time - seconds),
    panAt: (time) => panAt(time - seconds),
    bus: bus && later(bus, seconds),
  };
}

const inUse = (effects: AppliedEffect[] | undefined) =>
  (effects ?? []).filter(({ enabled }) => enabled);

/** A track, then those its sound goes through, up to the last or to one it was at already. */
function wayOf(track: Track, tracks: Track[]): Track[] {
  const way = [track];
  for (;;) {
    const { into } = way.at(-1)!;
    const next = tracks.find(({ id, kind }) => id === into && kind === "audio");
    if (!next || way.includes(next)) {
      return way;
    }
    way.push(next);
  }
}

/**
 * The tracks that alone are heard, for being soloed. One with no clip on it, or on those that play through it, counts
 * for nothing: silencing all there is to hear for it would only look broken.
 */
export function soloed({ tracks, clips }: Sequence): Track[] {
  const played = new Set(Object.values(clips).map(({ track }) => track));
  return tracks.filter(
    (track) =>
      track.solo &&
      tracks.some(
        (each) => played.has(each.id) && wayOf(each, tracks).includes(track),
      ),
  );
}

/** Whether what is on a track is heard, as far as that is up to the tracks. */
export function isHeard(track: Track, sequence: Sequence): boolean {
  const way = wayOf(track, sequence.tracks);
  const alone = soloed(sequence);
  return (
    !way.some(({ muted }) => muted) &&
    (alone.length === 0 || way.some((each) => alone.includes(each)))
  );
}

/** Everything heard on one track, with nothing yet of the track itself. */
function onTrack(
  document: VideoDocument,
  sequence: Sequence,
  track: string,
  parent: string,
  depth: number,
): Sounding[] {
  return Object.entries(sequence.clips).flatMap(([id, clip]) => {
    const { content, sound } = clip;
    if (
      clip.track !== track ||
      !clip.enabled ||
      sound.muted ||
      content.type === "generated"
    ) {
      return [];
    }
    let start = clip.start;
    let end = endOf(clip);
    const crossings: ((time: number) => number)[] = [];
    for (const transition of Object.values(sequence.transitions)) {
      const span = transitionSpan(sequence, transition);
      if (!span || !holds(sequence, transition, document.fps)) {
        continue;
      }
      const length = span.to - span.from;
      if (transition.right === id) {
        start = Math.min(start, span.from);
        crossings.push((time) => rising((time - span.from) / length));
      }
      if (transition.left === id) {
        end = Math.max(end, span.to);
        crossings.push((time) => rising((span.to - time) / length));
      }
    }
    const gainAt = (time: number) => {
      const t = time - clip.start;
      return crossings.reduce(
        (gain, crossing) => gain * crossing(time),
        gainOf(numberAt(sound.gain_db, t)) * fadeAt(clip, t),
      );
    };
    const treatment: Treatment = {
      path: parent + id,
      effects: inUse(clip.effects),
      clockAt: (time) => time - clip.start,
      gainAt,
      panAt: (time) => sideways(numberAt(sound.pan, time - clip.start)),
      bus: null,
    };

    if (content.type === "media") {
      if (!["video", "audio"].includes(fileKind(content.asset))) {
        return [];
      }
      const { source_in, speed, loop } = content;
      // There is nothing before a file's start to cross over with.
      const first = loop
        ? start
        : Math.max(start, clip.start - source_in / speed);
      return [
        {
          ...treatment,
          asset: content.asset,
          start: settled(first),
          end,
          source: settled(source_in + (first - clip.start) * speed),
          speed,
          loop,
        },
      ];
    }

    const shift = clip.start - content.source_in;
    return soundsOf(document, content.sequence, `${parent}${id}/`, depth + 1)
      .map((inner) => {
        const from = Math.max(start, inner.start + shift);
        return {
          ...within(later(inner, shift), treatment),
          start: settled(from),
          end: settled(Math.min(end, inner.end + shift)),
          source: settled(
            inner.source + (from - shift - inner.start) * inner.speed,
          ),
        };
      })
      .filter((inner) => inner.end > inner.start);
  });
}

/** Everything heard in a sequence, with what is nested in it, in the seconds of that sequence. */
export function soundsOf(
  document: VideoDocument,
  sequenceId: string,
  parent = "",
  depth = 0,
): Sounding[] {
  const sequence = document.sequences[sequenceId];
  if (!sequence || depth > DEEPEST) {
    return [];
  }
  const { tracks } = sequence;
  const heard = new Map(
    tracks
      .filter((track) => isHeard(track, sequence))
      .map((track) => [
        track.id,
        onTrack(document, sequence, track.id, parent, depth),
      ]),
  );
  // What makes a track step down is all that is heard through those it makes room for.
  const through = (id: string) =>
    tracks
      .filter((track) => wayOf(track, tracks).some((each) => each.id === id))
      .flatMap((track) => heard.get(track.id) ?? []);
  const treatments = new Map(
    tracks.map((track): [string, Treatment] => {
      const { id, duck, gain_db } = track;
      const stretches = (duck?.under ?? [])
        .filter((under) => under !== id)
        .flatMap(through);
      return [
        id,
        {
          path: `${parent}track:${id}`,
          effects: inUse(track.effects),
          clockAt: (time) => time,
          gainAt: (time) =>
            gainOf(
              gain_db +
                (duck ? duck.gain_db * duckAt(stretches, duck, time) : 0),
            ),
          panAt: () => 0,
          bus: null,
        },
      ];
    }),
  );
  const length = lengthOf(sequence);
  return tracks.flatMap((track) =>
    (heard.get(track.id) ?? [])
      .filter((sounding) => sounding.start < length)
      .map((sounding) =>
        wayOf(track, tracks).reduce(
          (treated, { id }) => within(treated, treatments.get(id)!),
          sounding,
        ),
      ),
  );
}
