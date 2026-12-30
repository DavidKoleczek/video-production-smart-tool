import { editSequence } from "@/features/editor/changes";
import {
  editor,
  playhead,
  select,
  setRange,
  showVideoAgain,
} from "@/features/editor/editor";
import { pause, play, seek, seekInside, stage } from "@/features/stage/stage";
import {
  bubbleAt,
  changing,
  keptSequence,
  offsetLabel,
  showChange,
  snapped,
  targetsNow,
} from "@/features/timeline/drags";
import type { At, Drag } from "@/features/timeline/pointer";
import { feedback, QUIET, show, shown } from "@/features/timeline/state";
import { createStore } from "@/lib/store";
import { updateMarker } from "@/timeline/edits";
import {
  endOf,
  frameLength,
  onFrame,
  sameFrame,
  settled,
  timecode,
} from "@/timeline/time";

/** The marker or the track whose name is being written in its place. */
export const renaming = createStore<{
  kind: "marker" | "track";
  id: string;
} | null>(null);

export type Scrub = {
  to: (time: number) => void;
  drop: () => void;
  cancel: () => void;
};

/** Take hold of the playhead. What plays goes on from where it is let go. */
export function scrub(): Scrub {
  const { playing, rate } = stage.get();
  const before = playhead.get();
  pause();
  showVideoAgain();
  const goOn = () => {
    if (playing) {
      play(rate);
    }
  };
  return {
    to(time) {
      const { fps } = shown.get();
      const at = Math.max(0, time);
      if (!sameFrame(at, playhead.get(), fps)) {
        seekInside(at);
      }
    },
    drop: goOn,
    cancel() {
      seek(before);
      goOn();
    },
  };
}

/** Take the playhead along the ruler. */
export function scrubbing(): Drag {
  const { to, drop, cancel } = scrub();
  return { move: ({ time }) => to(time), drop, cancel };
}

/** Move one end of the range that plays or that the next thing is about. */
export function ranging(from: At, end: "from" | "to"): Drag | null {
  const before = editor.get().range;
  const start = before[end];
  if (start === null) {
    return null;
  }
  const { fps } = shown.get();
  const targets = targetsNow([]).filter(({ at }) => at !== start);
  return {
    move(at) {
      const wanted = start + at.time - from.time;
      const to = snapped([wanted], targets, at);
      const frame = frameLength(fps);
      const time = onFrame(
        end === "from"
          ? Math.min(
              Math.max(0, wanted + (to?.by ?? 0)),
              (before.to ?? Infinity) - frame,
            )
          : Math.max(wanted + (to?.by ?? 0), (before.from ?? 0) + frame),
        fps,
      );
      setRange({ [end]: time });
      show({
        snapped: to?.at ?? null,
        bubble: bubbleAt(at, timecode(time, fps)),
      });
    },
    drop: () => feedback.set(QUIET),
    cancel() {
      setRange(before);
      feedback.set(QUIET);
    },
  };
}

/** Move a marker, or one end of a scene. */
export function shifting(
  from: At,
  id: string,
  part: "body" | "start" | "end",
): Drag | null {
  const marker = keptSequence().markers[id];
  if (!marker) {
    return null;
  }
  const { fps } = shown.get();
  const frame = frameLength(fps);
  const end = endOf(marker);
  const targets = targetsNow([id]);
  const edges =
    part === "body"
      ? marker.duration > 0
        ? [marker.start, end]
        : [marker.start]
      : [part === "start" ? marker.start : end];
  return changing(
    () => (part === "body" ? "Move marker" : "Change scene"),
    (at) => {
      const wanted = at.time - from.time;
      const to = snapped(
        edges.map((edge) => edge + wanted),
        targets,
        at,
      );
      const by = wanted + (to?.by ?? 0);
      const start =
        part === "end"
          ? marker.start
          : onFrame(
              Math.max(
                0,
                Math.min(
                  marker.start + by,
                  part === "start" ? end - frame : Infinity,
                ),
              ),
              fps,
            );
      const duration =
        part === "body"
          ? marker.duration
          : part === "start"
            ? settled(end - start)
            : settled(onFrame(Math.max(start + frame, end + by), fps) - start);
      showChange((sequence) => updateMarker(sequence, id, { start, duration }));
      show({
        snapped: to?.at ?? null,
        bubble: bubbleAt(
          at,
          part === "body" ? timecode(start, fps) : timecode(duration, fps),
          part === "body" ? offsetLabel(start - marker.start) : undefined,
        ),
      });
    },
  );
}

export function renameMarker(id: string, label: string) {
  editSequence("Rename marker", (sequence) =>
    updateMarker(sequence, id, { label }),
  );
}

export function pickMarker(id: string) {
  select("marker", [id]);
}
