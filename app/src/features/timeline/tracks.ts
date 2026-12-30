import type { Track } from "@/connection/api";
import { editSequence } from "@/features/editor/changes";
import { select } from "@/features/editor/editor";
import {
  bubbleAt,
  changing,
  keptSequence,
  showChange,
} from "@/features/timeline/drags";
import type { At, Drag } from "@/features/timeline/pointer";
import { LEAST_HEIGHT, MOST_HEIGHT, slotAt } from "@/features/timeline/rows";
import {
  feedback,
  layout,
  QUIET,
  release,
  show,
} from "@/features/timeline/state";
import {
  addTrack,
  moveTrack,
  removeTrack,
  updateTrack,
  type Kind,
} from "@/timeline/edits";

/** What can be switched on a track. */
export type Switch = "hidden" | "muted" | "solo" | "locked";

const WORDS: Record<Switch, [on: string, off: string]> = {
  hidden: ["Hide track", "Show track"],
  muted: ["Mute track", "Unmute track"],
  solo: ["Solo track", "End solo"],
  locked: ["Lock track", "Unlock track"],
};

export const switchLabel = (track: Track, which: Switch) =>
  WORDS[which][track[which] ? 1 : 0];

/** Switch something of a track, or with `others` of every other track of its kind. */
export function flip(track: Track, which: Switch, others = false) {
  const next = !track[which];
  editSequence(WORDS[which][next ? 0 : 1], (sequence) =>
    others
      ? {
          ...sequence,
          tracks: sequence.tracks.map((each) =>
            each.kind === track.kind && each.id !== track.id
              ? { ...each, [which]: next }
              : each,
          ),
        }
      : updateTrack(sequence, track.id, { [which]: next }),
  );
}

/** Have every track heard again. */
export const endSolo = () =>
  editSequence("End solo", (sequence) => ({
    ...sequence,
    tracks: sequence.tracks.map((track) =>
      track.solo ? { ...track, solo: false } : track,
    ),
  }));

/** Add a track of `kind`, on top or at the bottom, or beside `next` on the side that is up or down. */
export function newTrack(kind: Kind, next?: { id: string; above: boolean }) {
  let made = "";
  editSequence("Add track", (sequence) => {
    const added = addTrack(sequence, kind);
    made = added.ids[0];
    if (!next) {
      return added.sequence;
    }
    const index = sequence.tracks
      .filter((track) => track.kind === kind)
      .findIndex((track) => track.id === next.id);
    // Visual tracks are listed from the bottom up, and audio tracks from the top down.
    const isAfter = (kind === "visual") === next.above;
    return moveTrack(added.sequence, made, index + (isAfter ? 1 : 0));
  });
  select("track", [made]);
}

export const deleteTrack = (id: string) =>
  editSequence("Delete track", (sequence, rules) =>
    removeTrack(sequence, id, rules),
  );

export function renameTrack(track: Track, name: string) {
  editSequence("Rename track", (sequence) =>
    updateTrack(sequence, track.id, { name: name || null }),
  );
}

const USUAL_DUCK = { gain_db: -12, attack: 0.2, release: 0.6 };

/** Have a track make room for another, or no longer. */
export function flipDuck(track: Track, under: string) {
  const before = track.duck?.under ?? [];
  const next = before.includes(under)
    ? before.filter((id) => id !== under)
    : [...before, under];
  editSequence(
    before.includes(under) ? "Stop ducking" : "Duck track",
    (sequence) =>
      updateTrack(sequence, track.id, {
        duck:
          next.length > 0
            ? { ...USUAL_DUCK, ...track.duck, under: next }
            : null,
      }),
  );
}

/** Take a track up or down among those of its kind. */
export function ordering(id: string): Drag {
  let index: number | null = null;
  return {
    move(at) {
      const slot = slotAt(layout.get(), id, at.y);
      index = slot?.index ?? null;
      show({ track: slot && { id, line: slot.line } });
    },
    drop() {
      feedback.set(QUIET);
      const to = index;
      if (to !== null) {
        editSequence("Move track", (sequence) => moveTrack(sequence, id, to));
      }
    },
    cancel: () => feedback.set(QUIET),
  };
}

/** Make a track higher or lower by its lower edge. */
export function heightening(from: At, id: string, height: number): Drag {
  const kept = keptSequence();
  const before = kept.tracks.find((track) => track.id === id);
  const drag = changing(
    () => "Track height",
    (at) => {
      const next = Math.round(
        Math.max(LEAST_HEIGHT, Math.min(MOST_HEIGHT, height + at.y - from.y)),
      );
      showChange((sequence) =>
        updateTrack(sequence, id, {
          height: next === height ? (before?.height ?? null) : next,
        }),
      );
      show({ bubble: bubbleAt(at, `${next} px`) });
    },
  );
  // The rows are what changes here.
  release();
  return drag;
}

export const usualHeight = (id: string) =>
  editSequence("Track height", (sequence) =>
    updateTrack(sequence, id, { height: null }),
  );
