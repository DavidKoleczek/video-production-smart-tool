import type { Clip, Sequence, Transition } from "../../connection/api.gen.ts";
import { numberAt } from "../../timeline/animate.ts";
import { clipsOn, transitionSpan, type Kind } from "../../timeline/edits.ts";
import { gainOf } from "../../timeline/sound.ts";
import { endOf, sameFrame } from "../../timeline/time.ts";
import { INSET, rowAt, type Layout, type Row } from "./rows.ts";

/** The part of a clip that is under the pointer, which says what a drag from there does. */
export type Zone = "body" | "start" | "end" | "fade-in" | "fade-out" | "volume";

/** What is under the pointer. */
export type Hit =
  | { what: "clip"; id: string; zone: Zone }
  /** Where two clips touch, which moves the end of one and the start of the other together. */
  | { what: "cut"; left: string; right: string }
  | { what: "transition"; id: string; zone: "body" | "start" | "end" }
  | { what: "lane"; track: string }
  | { what: "outside"; side: "above" | "below" };

/** What the lanes show, for finding what is where. */
export type Scene = {
  sequence: Sequence;
  layout: Layout;
  /** Pixels a second. */
  scale: number;
  fps: number;
  /** The clips that are picked, whose volume can be dragged. */
  picked: ReadonlySet<string>;
  hasSound: (id: string) => boolean;
};

/** The height of the strip with a clip's name. */
export const STRIP = 16;
const EDGE = 8;
const ROLL = 4;
// A clip whose edge is free can be taken by it from just outside as well.
const OUTSIDE = 3;
const FADE_REACH = 7;
// A fade's handle stays clear of the clip's edge, which trims.
export const FADE_INSET = 14;
/** Below this many pixels, a clip shows and offers only what there is room for. */
export const ROOMY = 48;
const LEAST_TRANSITION = 16;
const VOLUME_REACH = 4;

/** Loudness as a height from 0 to 1, with as it was recorded in the middle and four times as loud at the top. */
export function heightOf(decibels: number): number {
  return Math.min(1, Math.sqrt(gainOf(decibels)) / 2);
}

export function decibelsOf(height: number): number {
  const amplitude = (2 * Math.min(1, Math.max(0, height))) ** 2;
  return amplitude <= 0.001 ? -60 : 20 * Math.log10(amplitude);
}

/** Where the handles of a clip's fades are, in pixels from its start. */
export function fadeHandles(
  { sound }: Pick<Clip, "sound">,
  width: number,
  scale: number,
): { start: number; end: number } {
  const most = width - FADE_INSET;
  return {
    start: Math.min(most, Math.max(FADE_INSET, sound.fade_in * scale)),
    end: Math.max(FADE_INSET, Math.min(most, width - sound.fade_out * scale)),
  };
}

// Under its name, a clip this much higher shows its sound; on a visual track its picture comes first.
const LEAST_BODY: Record<Kind, number> = { audio: 16, visual: 30 };

/** The part of a clip its sound is drawn in, from its top: under the picture, or all there is; null without room. */
export function soundArea(
  height: number,
  kind: Kind,
): { top: number; height: number } | null {
  const body = height - STRIP;
  if (body < LEAST_BODY[kind]) {
    return null;
  }
  const wave = kind === "audio" ? body : Math.max(14, body * 0.35);
  return { top: height - wave, height: wave };
}

/** What a clip has room to show at a width in pixels. */
export function detailOf(width: number) {
  return {
    face: width >= 15,
    icon: width >= 26,
    name: width >= 40,
    badges: width >= ROOMY,
    duration: width >= 112,
  };
}

/**
 * How a transition sits on its cut. One with a single side has no cut to be centered on, whatever it says: it starts
 * or ends at its clip's edge.
 */
export function alignOf({
  left,
  right,
  align,
}: Pick<Transition, "left" | "right" | "align">): Transition["align"] {
  return left === null ? "start" : right === null ? "end" : align;
}

/** Where a transition is drawn, in pixels: as wide as it is long, and never too narrow to take hold of. */
export function transitionBox(
  sequence: Sequence,
  id: string,
  scale: number,
): { left: number; width: number } | null {
  const transition = sequence.transitions[id];
  const span = transition && transitionSpan(sequence, transition);
  if (!span) {
    return null;
  }
  const beside = [transition.left, transition.right].flatMap((clip) =>
    clip !== null && clip in sequence.clips
      ? sequence.clips[clip].duration * scale
      : [],
  );
  const width = Math.max(
    (span.to - span.from) * scale,
    Math.min(LEAST_TRANSITION, ...beside.map((each) => each / 2)),
  );
  const middle = ((span.from + span.to) / 2) * scale;
  const align = alignOf(transition);
  const left =
    align === "center"
      ? middle - width / 2
      : align === "start"
        ? span.from * scale
        : span.to * scale - width;
  return { left, width };
}

/** The track a transition is on. */
export function trackOfTransition(
  sequence: Sequence,
  id: string,
): string | null {
  const { left, right } = sequence.transitions[id];
  return (
    (right !== null ? sequence.clips[right]?.track : undefined) ??
    (left !== null ? sequence.clips[left]?.track : undefined) ??
    null
  );
}

function transitionAt(
  { sequence, scale }: Scene,
  row: Row,
  x: number,
): Hit | null {
  for (const id of Object.keys(sequence.transitions)) {
    if (trackOfTransition(sequence, id) !== row.track.id) {
      continue;
    }
    const box = transitionBox(sequence, id, scale);
    if (box && x >= box.left && x <= box.left + box.width) {
      const reach = Math.min(6, box.width / 4);
      const align = alignOf(sequence.transitions[id]);
      const zone =
        x - box.left <= reach && align !== "start"
          ? "start"
          : box.left + box.width - x <= reach && align !== "end"
            ? "end"
            : "body";
      return { what: "transition", id, zone };
    }
  }
  return null;
}

/** Where the sound of the clips of a row is, from the top of the rows; null when the row is too low to show it. */
function soundOf(row: Row): { top: number; height: number } | null {
  const area = soundArea(row.height - 2 * INSET, row.track.kind);
  return area && { top: row.top + INSET + area.top, height: area.height };
}

/** What is at `x`, in pixels from the start of the video, and `y`, from the top of the rows. */
export function hitAt(scene: Scene, x: number, y: number): Hit {
  const { sequence, layout, scale, fps } = scene;
  const row = rowAt(layout, y);
  if (!row) {
    const side = y < layout.divider ? "above" : "below";
    return { what: "outside", side };
  }
  const transition = transitionAt(scene, row, x);
  if (transition) {
    return transition;
  }
  const sound = soundOf(row);
  const clips = clipsOn(sequence, row.track.id);
  for (const [index, [id, clip]] of clips.entries()) {
    const left = clip.start * scale;
    const right = endOf(clip) * scale;
    const width = right - left;
    const before = clips[index - 1];
    const after = clips[index + 1];
    const touchesBefore =
      before !== undefined && sameFrame(endOf(before[1]), clip.start, fps);
    const touchesAfter =
      after !== undefined && sameFrame(right / scale, after[1].start, fps);
    if (
      x < left - (touchesBefore ? 0 : OUTSIDE) ||
      x > right + (touchesAfter ? 0 : OUTSIDE)
    ) {
      continue;
    }
    const isHeard = sound !== null && width >= ROOMY && scene.hasSound(id);
    if (isHeard) {
      const handles = fadeHandles(clip, width, scale);
      const away = Math.abs(y - sound.top);
      const toStart = Math.abs(x - left - handles.start);
      const toEnd = Math.abs(x - left - handles.end);
      if (away <= FADE_REACH && Math.min(toStart, toEnd) <= FADE_REACH) {
        const zone = toStart <= toEnd ? "fade-in" : "fade-out";
        return { what: "clip", id, zone };
      }
    }
    const edge = width < 24 ? width / 3 : EDGE;
    const roll = Math.min(ROLL, width / 3);
    if (x - left <= edge) {
      return touchesBefore && x - left <= roll
        ? { what: "cut", left: before[0], right: id }
        : { what: "clip", id, zone: "start" };
    }
    if (right - x <= edge) {
      return touchesAfter && right - x <= roll
        ? { what: "cut", left: id, right: after[0] }
        : { what: "clip", id, zone: "end" };
    }
    if (isHeard && scene.picked.has(id)) {
      const level = numberAt(clip.sound.gain_db, x / scale - clip.start);
      const line = sound.top + sound.height * (1 - heightOf(level));
      if (Math.abs(y - line) <= VOLUME_REACH) {
        return { what: "clip", id, zone: "volume" };
      }
    }
    return { what: "clip", id, zone: "body" };
  }
  return { what: "lane", track: row.track.id };
}

/** Where two clips touch with no transition between them, near `x`: where one can be added. */
export function bareCutAt(
  { sequence, layout, scale, fps }: Scene,
  x: number,
  y: number,
  reach = 14,
): { left: string; right: string; at: number; row: Row } | null {
  const row = rowAt(layout, y);
  if (!row || row.track.kind !== "visual" || row.track.locked) {
    return null;
  }
  const clips = clipsOn(sequence, row.track.id);
  for (const [index, [right, clip]] of clips.entries()) {
    const before = clips[index - 1];
    if (
      !before ||
      Math.abs(clip.start * scale - x) > reach ||
      !sameFrame(endOf(before[1]), clip.start, fps)
    ) {
      continue;
    }
    const isTaken = Object.values(sequence.transitions).some(
      (each) => each.left === before[0] || each.right === right,
    );
    // There is no room for the button between clips this short.
    const isTight = Math.min(clip.duration, before[1].duration) * scale < ROOMY;
    return isTaken || isTight
      ? null
      : { left: before[0], right, at: clip.start, row };
  }
  return null;
}

/** The clips any part of which is inside a stretch of time and of the rows. */
export function clipsInside(
  sequence: Sequence,
  layout: Layout,
  box: { from: number; to: number; top: number; bottom: number },
): string[] {
  const tracks = new Set(
    layout.rows
      .filter(
        (row) =>
          row.top + INSET < box.bottom &&
          row.top + row.height - INSET > box.top,
      )
      .map((row) => row.track.id),
  );
  return Object.entries(sequence.clips)
    .filter(
      ([, clip]) =>
        tracks.has(clip.track) && clip.start < box.to && endOf(clip) > box.from,
    )
    .map(([id]) => id);
}
