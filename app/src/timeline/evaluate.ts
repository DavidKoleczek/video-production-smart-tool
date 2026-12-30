import type {
  Clip,
  Sequence,
  Track,
  Transition,
  VideoDocument,
} from "../connection/api.gen.ts";
import { holds, transitionSpan } from "./edits.ts";
import { endOf, frameAt, frameLength, settled, timeOf } from "./time.ts";

/** A clip as it is drawn at a moment. */
export type Layer = {
  /** Its id after those of the clips it is nested in, which tells apart the places one nested clip shows in. */
  path: string;
  id: string;
  clip: Clip;
  /** Seconds from the clip's start: what its layout goes by. Outside the clip on a side of a transition. */
  t: number;
  /** What its parameters go by: `t`, held for as long as its content holds a picture. */
  held: number;
  /** Where its content is, in seconds: in its file, before that is looped or held at an end, or in what is made. */
  at: number;
  /** How long its content is in itself, for what is made to a length. */
  length: number;
  /** What a nested sequence shows; null for other content, and for one nested deeper than is drawn. */
  nested: Picture | null;
};

/** A transition as it is drawn at a moment. */
export type Turn = {
  path: string;
  id: string;
  transition: Transition;
  /** The paths of the layers on its sides; null for a side it does not have. */
  from: string | null;
  to: string | null;
  /** Seconds from its own start. */
  t: number;
  progress: number;
};

/** A visual track as it is drawn at a moment. */
export type Row = {
  track: Track;
  path: string;
  /** What is on screen, from the bottom to the top: one clip, or both sides of a transition. */
  layers: Layer[];
  turn: Turn | null;
  /** What was on screen a moment ago or soon will be, each as it was last or will be first. */
  near: Layer[];
};

/** A sequence at a moment. */
export type Picture = {
  sequence: string;
  /** The start of the frame on screen, in seconds. */
  time: number;
  /** How long the sequence is. */
  length: number;
  /** The tracks that show, from the bottom of the picture to the top. */
  rows: Row[];
};

/** The frames a clip or a transition is on screen for, up to and without `end`. */
type Span<Item> = { id: string; item: Item; start: number; end: number };
type Plan = {
  length: number;
  rows: { track: Track; clips: Span<Clip>[]; turns: Span<Transition>[] }[];
};

// Deep enough for any real nesting, and what ends one that goes around in a circle.
export const DEEPEST = 8;

const VIDEO = /\.(mp4|m4v|mov|webm|mkv|avi)$/i;
const AUDIO = /\.(wav|mp3|m4a|aac|flac|ogg|oga|opus)$/i;
const IMAGE = /\.(png|jpe?g|webp|avif|gif|svg|bmp)$/i;

/** What a file is, by its name alone, for whoever has not read it. */
export function fileKind(path: string): "video" | "audio" | "image" | "other" {
  return VIDEO.test(path)
    ? "video"
    : AUDIO.test(path)
      ? "audio"
      : IMAGE.test(path)
        ? "image"
        : "other";
}

/** Where a file that is `length` seconds long is at `at`: around again when it loops, and held at its ends if not. */
export function within(at: number, length: number, loop: boolean): number {
  if (length <= 0) {
    return 0;
  }
  return loop
    ? ((at % length) + length) % length
    : Math.min(Math.max(at, 0), length);
}

/** `t` held at the start of its step, when there are `step` of them a second. */
function stepped(t: number, step: number | null): number {
  // Past what a time loses to its six decimals, so the first frame of a step is not the last one's.
  return step === null ? t : settled(Math.floor(t * step + 1e-4) / step);
}

/** Where a clip's content is, `t` seconds from its start. */
export function contentAt(
  clip: Clip,
  t: number,
): Pick<Layer, "held" | "at" | "length"> {
  const { content, duration } = clip;
  if (content.type === "generated") {
    // Stepped by its own time, so the parts of a split change drawings when the whole did.
    const at = stepped(settled(content.source_in + t), content.step);
    return {
      held: settled(at - content.source_in),
      at,
      length: content.length ?? duration,
    };
  }
  if (content.type === "sequence") {
    return { held: t, at: settled(content.source_in + t), length: duration };
  }
  // Stepped from the clip's start, so it never shows what is before its first frame, which may be another shot.
  const held = stepped(t, content.step);
  return {
    held,
    at: settled(content.source_in + held * content.speed),
    length: duration,
  };
}

const plans = new WeakMap<Sequence, { fps: number; plan: Plan }>();

/** When everything of a sequence is on screen, kept for as long as the sequence is, since every frame asks. */
function planOf(sequence: Sequence, fps: number): Plan {
  const kept = plans.get(sequence);
  if (kept?.fps === fps) {
    return kept.plan;
  }
  const clips = Object.entries(sequence.clips).filter(
    ([, clip]) => clip.enabled,
  );
  const shown = new Set(clips.map(([id]) => id));
  const plan: Plan = {
    length: Object.values(sequence.clips).reduce(
      (end, clip) => Math.max(end, endOf(clip)),
      0,
    ),
    rows: sequence.tracks
      .filter((track) => track.kind === "visual" && !track.hidden)
      .map((track) => ({
        track,
        clips: clips
          .filter(([, clip]) => clip.track === track.id)
          .map(([id, clip]) => ({
            id,
            item: clip,
            start: frameAt(clip.start, fps),
            end: frameAt(endOf(clip), fps),
          }))
          .sort((a, b) => a.start - b.start),
        turns: Object.entries(sequence.transitions).flatMap(
          ([id, transition]) => {
            const sides = [transition.left, transition.right].filter(
              (side) => side !== null && shown.has(side),
            ) as string[];
            const span = transitionSpan(sequence, transition);
            return sides.length > 0 &&
              sequence.clips[sides[0]].track === track.id &&
              span &&
              holds(sequence, transition, fps)
              ? [
                  {
                    id,
                    item: transition,
                    start: frameAt(span.from, fps),
                    end: frameAt(span.to, fps),
                  },
                ]
              : [];
          },
        ),
      })),
  };
  plans.set(sequence, { fps, plan });
  return plan;
}

/**
 * What a sequence shows at `time`. With `near`, the clips on screen up to that many seconds before and after come too,
 * for whoever draws them to have them ready.
 */
export function evaluate(
  document: VideoDocument,
  sequenceId: string,
  time: number,
  near = 0,
  parent = "",
  depth = 0,
): Picture {
  const { fps } = document;
  const sequence = document.sequences[sequenceId];
  const frame = Math.max(0, frameAt(time, fps));
  const now = timeOf(frame, fps);
  if (!sequence) {
    return { sequence: sequenceId, time: now, length: 0, rows: [] };
  }
  const plan = planOf(sequence, fps);
  const reach = Math.ceil(near / frameLength(fps));

  const layer = (id: string, at: number, aside: boolean): Layer => {
    const clip = sequence.clips[id];
    const apart = settled(at - clip.start);
    // A clip that starts between two frames is on the nearest, which can be a little before it.
    const t = aside ? apart : Math.max(0, apart);
    const path = parent + id;
    const content = contentAt(clip, t);
    let nested: Picture | null = null;
    if (clip.content.type === "sequence" && depth < DEEPEST) {
      const inner = document.sequences[clip.content.sequence];
      const last = inner
        ? planOf(inner, fps).length - frameLength(fps)
        : content.at;
      nested = evaluate(
        document,
        clip.content.sequence,
        Math.max(0, Math.min(content.at, last)),
        near,
        `${path}/`,
        depth + 1,
      );
    }
    return { path, id, clip, t, ...content, nested };
  };

  const rows = plan.rows.map(({ track, clips, turns }): Row => {
    // Where two are over each other on a short clip, the one that started last is the one being watched.
    const turning = turns
      .filter(({ start, end }) => start <= frame && frame < end)
      .sort((a, b) => b.start - a.start)[0];
    const on = clips.findLast(
      ({ start, end }) => start <= frame && frame < end,
    );
    const enabled = (id: string | null) =>
      id !== null && sequence.clips[id]?.enabled ? id : null;
    const from = turning ? enabled(turning.item.left) : null;
    const to = turning ? enabled(turning.item.right) : null;
    const sides = [from, to].filter((id) => id !== null);
    const layers = turning
      ? sides.map((id) => layer(id, now, true))
      : on
        ? [layer(on.id, now, false)]
        : [];
    const showing = new Set(layers.map(({ id }) => id));

    const soon: Layer[] = [];
    for (const { id, start, end } of reach > 0 ? clips : []) {
      const over = turns.filter(
        ({ item }) => item.left === id || item.right === id,
      );
      const first = Math.min(start, ...over.map((turn) => turn.start));
      const last = Math.max(end, ...over.map((turn) => turn.end)) - 1;
      if (showing.has(id) || first > frame + reach || last < frame - reach) {
        continue;
      }
      const at = first > frame ? first : last;
      soon.push(layer(id, timeOf(at, fps), at < start || at >= end));
    }

    const start = turning ? timeOf(turning.start, fps) : 0;
    return {
      track,
      path: `${parent}${track.id}`,
      layers,
      turn: turning
        ? {
            path: parent + turning.id,
            id: turning.id,
            transition: turning.item,
            from: from && parent + from,
            to: to && parent + to,
            t: settled(now - start),
            progress: Math.min(1, (now - start) / turning.item.duration),
          }
        : null,
      near: soon,
    };
  });
  return { sequence: sequenceId, time: now, length: plan.length, rows };
}
