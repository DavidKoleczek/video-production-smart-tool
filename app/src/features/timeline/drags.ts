import type { Clip, Sequence } from "@/connection/api";
import { rulesNow } from "@/features/editor/changes";
import { editor, playhead, select } from "@/features/editor/editor";
import { settingsNow } from "@/features/settings/settings";
import { peek } from "@/features/stage/stage";
import type { At, Drag } from "@/features/timeline/pointer";
import { indexAt, placeOf } from "@/features/timeline/rows";
import {
  MOVE_REACH,
  snap,
  targetsOf,
  TRIM_REACH,
  type Target,
} from "@/features/timeline/snapping";
import {
  cueTimes,
  feedback,
  holdStill,
  layout,
  pinZoom,
  QUIET,
  show,
  shown,
  view,
} from "@/features/timeline/state";
import { alignOf, decibelsOf, heightOf } from "@/features/timeline/zones";
import {
  cancelDrag,
  documentNow,
  drag as dragDocument,
  drop as dropDocument,
} from "@/features/video/video";
import { isAnimated } from "@/timeline/animate";
import {
  copyClipsBy,
  editable,
  moveClips,
  rollCut,
  slipClip,
  spare,
  speedOf,
  trackOf,
  transitionSpan,
  trimClip,
  trimLimits,
  updateClips,
  updateTransition,
  withSequence,
  type Edge,
  type Rules,
} from "@/timeline/edits";
import { trackName } from "@/timeline/labels";
import {
  endOf,
  frameLength,
  lengthLabel,
  onFrame,
  sameFrame,
  settled,
  timecode,
} from "@/timeline/time";

const fpsNow = () => shown.get().fps;

/** A change of time with its sign, such as "+0:01:12". */
export function offsetLabel(seconds: number): string {
  const fps = fpsNow();
  const amount = timecode(Math.abs(seconds), fps);
  return `${sameFrame(seconds, 0, fps) ? "" : seconds < 0 ? "-" : "+"}${amount}`;
}

/** The sequence as it is kept, which every step of a drag is worked out from. */
export function keptSequence(): Sequence {
  return documentNow()?.sequences[shown.get().id] ?? shown.get().sequence;
}

/** Show the sequence as `make` has it, in the monitor as well. */
export function showChange(
  make: (sequence: Sequence, rules: Rules) => Sequence,
) {
  const rules = rulesNow();
  dragDocument((document) =>
    withSequence(document, shown.get().id, (sequence) => make(sequence, rules)),
  );
}

/** What every drag that changes the document has in common: how it starts, and how it ends without a trace. */
export function changing(
  label: () => string,
  move: Drag["move"],
  after?: (at: At) => void,
): Drag {
  pinZoom();
  holdStill();
  const settle = () => {
    feedback.set(QUIET);
    peek(null);
  };
  return {
    move,
    drop(at) {
      dropDocument(label());
      settle();
      after?.(at);
    },
    cancel() {
      cancelDrag();
      settle();
    },
  };
}

/** Everything a drag that starts now can snap to. */
export function targetsNow(without: Iterable<string>): Target[] {
  const sequence = keptSequence();
  const { range } = editor.get();
  return targetsOf(
    sequence,
    { playhead: playhead.get(), range, cues: cueTimes(sequence) },
    new Set(without),
  );
}

/** Whether a drag snaps: as the setting says, and the other way around while Shift is held. */
export const isSnapping = (at: At) => settingsNow().snapping !== at.shift;

export function snapped(
  edges: number[],
  targets: Target[],
  at: At,
  reach = TRIM_REACH,
) {
  return isSnapping(at) ? snap(edges, targets, reach / view.get().scale) : null;
}

export const bubbleAt = (at: At, text: string, more?: string) => ({
  text,
  more,
  x: at.clientX,
  y: at.clientY,
});

const countOf = (ids: string[]) =>
  ids.length === 1 ? "clip" : `${ids.length} clips`;

/** Move the clip `id`, and with it every other that is picked. Ctrl makes room for them, and Alt moves copies. */
export function moving(from: At, id: string): Drag | null {
  const { selection } = editor.get();
  const isPicked = selection?.kind === "clips" && selection.ids.includes(id);
  if (!isPicked) {
    select("clips", [id]);
  }
  const kept = keptSequence();
  const ids = editable(kept, isPicked ? selection.ids : [id]);
  if (!ids.includes(id)) {
    return null;
  }
  const kind = trackOf(kept, kept.clips[id])?.kind ?? "visual";
  const rows = layout.get();
  const startIndex = indexAt(rows, kind, from.y);
  const clips = ids.map((each) => kept.clips[each]);
  const first = Math.min(...clips.map((clip) => clip.start));
  const edges = clips.flatMap((clip) => [clip.start, endOf(clip)]);
  const moved = targetsNow(ids);
  const copied = targetsNow([]);
  let copies: string[] = [];

  const ghosts = ids.map((each) => {
    const clip = kept.clips[each];
    const own = trackOf(kept, clip)?.kind ?? "visual";
    const { top, height } = placeOf(rows, clip.track, own);
    return { id: each, clip, top, height, isFree: own === kind };
  });

  return changing(
    () => (copies.length > 0 ? `Copy ${countOf(ids)}` : `Move ${countOf(ids)}`),
    (at) => {
      const wanted = Math.max(-first, at.time - from.time);
      const to = snapped(
        edges.map((edge) => edge + wanted),
        at.alt ? copied : moved,
        at,
        MOVE_REACH,
      );
      const seconds =
        onFrame(Math.max(0, first + wanted + (to?.by ?? 0)), fpsNow()) - first;
      const by = {
        seconds,
        tracks: indexAt(rows, kind, at.y) - startIndex,
        kind,
      };
      copies = [];
      showChange((sequence, rules) => {
        if (!at.alt) {
          return moveClips(sequence, ids, by, rules, at.ctrl);
        }
        const made = copyClipsBy(sequence, ids, by, rules, at.ctrl);
        copies = made.ids;
        return made.sequence;
      });
      const now = shown.get().sequence;
      const landed = now.clips[at.alt ? copies[ids.indexOf(id)] : id];
      const track = trackOf(now, landed);
      const isNew = !rows.rows.some((row) => row.track.id === track?.id);
      show({
        landing: new Set(at.alt ? copies : ids),
        ghosts,
        by: { seconds, y: at.y - from.y },
        snapped: to?.at ?? null,
        insert: at.ctrl ? first + seconds : null,
        bubble: bubbleAt(
          at,
          offsetLabel(seconds),
          isNew
            ? "New track"
            : at.ctrl
              ? "Makes room"
              : at.alt
                ? "Copy"
                : track && landed.track !== kept.clips[id].track
                  ? trackName(track, now.tracks)
                  : undefined,
        ),
      });
    },
    () => {
      if (copies.length > 0) {
        select("clips", copies);
      }
    },
  );
}

/** Why an edge goes no further, in words. */
function stopWord(byFile: boolean, isRipple: boolean): string {
  return byFile
    ? "No more of the file"
    : isRipple
      ? "One frame is the least"
      : "Ctrl makes room";
}

/** Move one edge of a clip. With Ctrl, what comes later moves along, so no gap opens. */
export function trimming(from: At, id: string, edge: Edge): Drag | null {
  const kept = keptSequence();
  const before = kept.clips[id];
  if (editable(kept, [id]).length === 0) {
    return null;
  }
  const start = edge === "start" ? before.start : endOf(before);
  const targets = targetsNow([id]);
  const frame = frameLength(fpsNow());

  return changing(
    () => (edge === "start" ? "Trim start" : "Trim end"),
    (at) => {
      const wanted = start + at.time - from.time;
      const to = snapped([wanted], targets, at);
      const rules = rulesNow();
      showChange((sequence) =>
        trimClip(sequence, id, edge, wanted + (to?.by ?? 0), rules, at.ctrl),
      );
      const clip = shown.get().sequence.clips[id];
      const limits = trimLimits(kept, id, edge, rules, at.ctrl);
      const room = spare(before, rules);
      const isOver =
        edge === "start"
          ? wanted < limits.least - frame
          : wanted > limits.most + frame;
      const byFile =
        edge === "start"
          ? limits.least >= start - room.before - frame / 2
          : limits.most <= start + room.after + frame / 2 &&
            limits.most >= start + room.after - frame / 2;
      const edgeNow = edge === "start" ? clip.start : endOf(clip);
      const by = clip.duration - before.duration;
      show({
        snapped: to && !isOver ? to.at : null,
        beyond: { id, start: edge === "start", end: edge === "end" },
        edge: { at: edgeNow, clips: [id], isStopped: isOver },
        insert: at.ctrl ? edgeNow : null,
        bubble: bubbleAt(
          at,
          `${offsetLabel(edge === "start" ? -by : by)}  ${timecode(clip.duration, fpsNow())}`,
          isOver ? stopWord(byFile, at.ctrl) : at.ctrl ? "Ripple" : undefined,
        ),
      });
      peek(edge === "start" ? clip.start : Math.max(0, endOf(clip) - frame));
    },
  );
}

/** Move the cut between two clips that touch. */
export function rolling(from: At, left: string, right: string): Drag | null {
  const kept = keptSequence();
  if (editable(kept, [left, right]).length < 2) {
    return null;
  }
  const cut = kept.clips[right].start;
  const targets = targetsNow([left, right]);
  return changing(
    () => "Move cut",
    (at) => {
      const wanted = cut + at.time - from.time;
      const to = snapped([wanted], targets, at);
      const goal = wanted + (to?.by ?? 0);
      showChange((sequence, rules) =>
        rollCut(sequence, left, right, goal, rules),
      );
      const now = shown.get().sequence.clips[right].start;
      const isOver = Math.abs(now - goal) > 1.5 * frameLength(fpsNow());
      show({
        snapped: to && !isOver ? to.at : null,
        edge: { at: now, clips: [left, right], isStopped: isOver },
        bubble: bubbleAt(
          at,
          offsetLabel(now - cut),
          isOver ? "As far as it goes" : "Both sides of the cut",
        ),
      });
      peek(now);
    },
  );
}

/** Whether a clip has more of its source than it shows, which slipping needs. */
export function canSlip(id: string): boolean {
  const clip = shown.get().sequence.clips[id];
  const room = clip && spare(clip, rulesNow());
  return (
    room !== undefined &&
    room.before !== Infinity &&
    room.before + room.after > frameLength(fpsNow())
  );
}

/** Move what a clip shows along its source, while the clip stays where it is. */
export function slipping(from: At, id: string): Drag | null {
  const kept = keptSequence();
  if (editable(kept, [id]).length === 0 || !canSlip(id)) {
    return null;
  }
  select("clips", [id]);
  const before = kept.clips[id];
  const drag = changing(
    () => "Slip clip",
    (at) => {
      // The picture goes with the pointer, so what shows is from earlier when that goes right.
      const wanted = onFrame(Math.abs(at.time - from.time), fpsNow());
      const by = at.time > from.time ? -wanted : wanted;
      showChange((sequence, rules) => slipClip(sequence, id, by, rules));
      const clip = shown.get().sequence.clips[id];
      const slipped =
        (clip.content.source_in - before.content.source_in) / speedOf(clip);
      const isOver = Math.abs(slipped - by) > frameLength(fpsNow());
      show({
        beyond: { id, start: true, end: true },
        bubble: bubbleAt(
          at,
          offsetLabel(slipped),
          isOver ? "No more of the file" : "In the file",
        ),
      });
      peek(clip.start);
    },
  );
  return { ...drag, isStill: true };
}

/** Set how long a clip's sound takes to come in or go out. */
export function fading(from: At, id: string, edge: Edge): Drag | null {
  const kept = keptSequence();
  if (editable(kept, [id]).length === 0) {
    return null;
  }
  const { sound, duration } = kept.clips[id];
  const [mine, other] =
    edge === "start"
      ? (["fade_in", "fade_out"] as const)
      : (["fade_out", "fade_in"] as const);
  const way = edge === "start" ? 1 : -1;
  const drag = changing(
    () => (edge === "start" ? "Fade in" : "Fade out"),
    (at) => {
      const seconds = Math.max(
        0,
        Math.min(
          duration - sound[other],
          sound[mine] + way * (at.time - from.time),
        ),
      );
      const fade = settled(Math.round(seconds * 100) / 100);
      showChange((sequence) =>
        updateClips(sequence, [id], (clip) => ({
          ...clip,
          sound: { ...clip.sound, [mine]: fade },
        })),
      );
      show({
        bubble: bubbleAt(
          at,
          fade > 0 ? lengthLabel(fade) : "None",
          edge === "start" ? "Fade in" : "Fade out",
        ),
      });
    },
  );
  return { ...drag, isStill: true };
}

/** Loudness as a label, such as "-6 dB". */
export function decibelLabel(decibels: number): string {
  return decibels <= -60
    ? "Silent"
    : `${decibels > 0 ? "+" : ""}${Number(decibels.toFixed(1))} dB`;
}

// The line goes this far from silent to its loudest, so that it can be set finely on a low clip as well.
const LEVEL_TRAVEL = 60;

/** Set how loud a clip is by its line; all of it goes along when that changes over the clip. */
export function leveling(from: At, id: string): Drag | null {
  const kept = keptSequence();
  if (editable(kept, [id]).length === 0) {
    return null;
  }
  const clip = kept.clips[id];
  const { gain_db } = clip.sound;
  const usual = isAnimated(gain_db) ? Number(gain_db.$keys[0].v) : gain_db;
  const drag = changing(
    () => "Volume",
    (at) => {
      const exact = decibelsOf(
        heightOf(usual) - (at.y - from.y) / LEVEL_TRAVEL,
      );
      const rounded = Math.max(-60, Math.min(12, Math.round(exact * 2) / 2));
      // As it was recorded is where it is most often wanted, and hard to hit by hand.
      const level = !at.shift && Math.abs(rounded) <= 1 ? 0 : rounded;
      const by = level - usual;
      showChange((sequence) =>
        updateClips(sequence, [id], (each): Clip => ({
          ...each,
          sound: {
            ...each.sound,
            gain_db: isAnimated(gain_db)
              ? {
                  $keys: gain_db.$keys.map((key) => ({
                    ...key,
                    v: Math.max(-60, Math.min(24, Number(key.v) + by)),
                  })),
                }
              : level,
          },
        })),
      );
      show({ bubble: bubbleAt(at, decibelLabel(level), "Volume") });
    },
  );
  return { ...drag, isStill: true };
}

/** Make a transition longer or shorter by one of its sides; one on a cut grows as much on the other. */
export function stretching(from: At, id: string): Drag | null {
  const kept = keptSequence();
  const transition = kept.transitions[id];
  const span = transition && transitionSpan(kept, transition);
  if (!span) {
    return null;
  }
  const { left, right, duration } = transition;
  const sides = [left, right].flatMap((clip) =>
    clip !== null ? (kept.clips[clip] ?? []) : [],
  );
  if (editable(kept, [left ?? right ?? ""]).length === 0) {
    return null;
  }
  select("transition", [id]);
  const most = Math.min(...sides.map((clip) => clip.duration));
  const isLate = from.time > (span.from + span.to) / 2;
  const share = alignOf(transition) === "center" ? 2 : 1;
  const drag = changing(
    () => "Transition length",
    (at) => {
      const by = (at.time - from.time) * (isLate ? 1 : -1) * share;
      const fps = fpsNow();
      const next = Math.max(
        frameLength(fps),
        Math.min(most, onFrame(Math.max(0, duration + by), fps)),
      );
      showChange((sequence) =>
        updateTransition(sequence, id, { duration: settled(next) }),
      );
      show({
        bubble: bubbleAt(
          at,
          timecode(next, fps),
          duration + by > most ? "As long as the shorter clip" : undefined,
        ),
      });
    },
  );
  return { ...drag, isStill: true };
}
