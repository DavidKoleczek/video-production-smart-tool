import type { Reference, Sequence } from "@/connection/api";
import { knownNow } from "@/features/editor/changes";
import {
  editor,
  playhead,
  select,
  sequenceNow,
  setRange,
  stepInto,
  type Selection,
} from "@/features/editor/editor";
import { componentsStore } from "@/features/library/components";
import { seek } from "@/features/stage/stage";
import { revisionNow, video } from "@/features/video/video";
import { createStore } from "@/lib/store";
import { transitionSpan } from "@/timeline/edits";
import { nameOf, trackName, type Known } from "@/timeline/labels";
import { endOf, timecode } from "@/timeline/time";

const fps = () => video.get()?.document.fps ?? 30;

function made(
  kind: Reference["kind"],
  label: string,
  rest: Partial<Reference> = {},
): Reference {
  return {
    kind,
    label,
    id: null,
    sequence: editor.get().sequence,
    start: null,
    end: null,
    marks: [],
    revision: null,
    ...rest,
  };
}

/** What to call something picked in the editor, for a message about it. */
export function referenceTo(
  kind: NonNullable<Selection>["kind"],
  id: string,
  sequence: Sequence | null = sequenceNow(),
): Reference | null {
  const known = knownNow();
  if (!sequence || !known) {
    return null;
  }
  switch (kind) {
    case "clips": {
      const clip = sequence.clips[id];
      return clip
        ? made("clip", nameOf(clip, known), {
            id,
            start: clip.start,
            end: endOf(clip),
          })
        : null;
    }
    case "transition": {
      const transition = sequence.transitions[id];
      const span = transition && transitionSpan(sequence, transition);
      return span
        ? made(
            "transition",
            known.components.get(transition.component)?.title ?? "Transition",
            { id, start: span.from, end: span.to },
          )
        : null;
    }
    case "track": {
      const track = sequence.tracks.find((each) => each.id === id);
      return track
        ? made("track", trackName(track, sequence.tracks), { id })
        : null;
    }
    case "marker": {
      const marker = sequence.markers[id];
      return marker
        ? made("marker", marker.label || "Marker", {
            id,
            start: marker.start,
            end: marker.duration > 0 ? endOf(marker) : null,
          })
        : null;
    }
    case "asset":
      return made("asset", id.slice(id.lastIndexOf("/") + 1), {
        id,
        sequence: null,
      });
    default:
      return null;
  }
}

export function momentReference(at = playhead.get()): Reference {
  return made("moment", timecode(at, fps()), { start: at });
}

function rangeReference(from: number, to: number): Reference {
  return made("range", `${timecode(from, fps())} to ${timecode(to, fps())}`, {
    start: from,
    end: to,
  });
}

/** What the person points at now: what is picked, and the range. */
function pointedAt(): Reference[] {
  const { selection, range } = editor.get();
  const pointed: Reference[] = [];
  for (const id of selection?.ids ?? []) {
    const reference = referenceTo(selection!.kind, id);
    if (reference) {
      pointed.push(reference);
    }
  }
  if (range.from !== null && range.to !== null) {
    pointed.push(rangeReference(range.from, range.to));
  }
  return pointed;
}

/** Whether two references are to the same thing. */
export function isSameReference(a: Reference, b: Reference): boolean {
  return (
    a.kind === b.kind &&
    a.id === b.id &&
    a.sequence === b.sequence &&
    (a.id !== null || (a.start === b.start && a.end === b.end))
  );
}

/** What the person points at now, kept so it can be followed; it changes only when that does. */
export const pointed = createStore<Reference[]>([]);
let from: unknown[] = [];

function follow() {
  const { selection, range, sequence } = editor.get();
  const next = [
    selection,
    range,
    sequence,
    video.get()?.document,
    componentsStore.get(),
  ];
  // The editor also changes as the timeline scrolls and zooms, which moves nothing that is pointed at.
  if (next.every((each, index) => each === from[index])) {
    return;
  }
  from = next;
  const now = pointedAt();
  if (JSON.stringify(now) !== JSON.stringify(pointed.get())) {
    pointed.set(now);
  }
}

editor.subscribe(follow);
video.subscribe(follow);
componentsStore.subscribe(follow);

/** What a chip under the pointer is about, for the timeline and the monitor to pick out while it is. */
export const hinted = createStore<Reference[]>([]);
const NOTHING: Reference[] = [];

export const hint = (references: Reference[]) => hinted.set(references);
export const unhint = () => hinted.set(NOTHING);

/** A reference as the video has it now, for one that was taken a while ago. What is gone stays as it was. */
export function refreshed(reference: Reference): Reference {
  const { kind, id, sequence } = reference;
  const within = video.get()?.document.sequences[sequence ?? ""] ?? null;
  const now =
    id === null
      ? null
      : referenceTo(kind === "clip" ? "clips" : (kind as "track"), id, within);
  return now
    ? {
        ...reference,
        label: now.label,
        start: now.start,
        end: now.end,
      }
    : reference;
}

/** References as they are kept with a message: with the revision of the document they were taken from. */
export const stamped = (references: Reference[]): Reference[] =>
  references.map((each) => ({
    ...each,
    revision: each.revision ?? revisionNow(),
  }));

/** Whether what is referred to is still there. */
export function isThere(
  reference: Reference,
  known: Known | null = knownNow(),
): boolean {
  const sequence = known?.document.sequences[reference.sequence ?? ""] ?? null;
  const { kind, id } = reference;
  if (kind === "asset") {
    return known?.assets.has(id ?? "") ?? false;
  }
  if (!sequence || id === null) {
    return sequence !== null;
  }
  return kind === "clip"
    ? id in sequence.clips
    : kind === "transition"
      ? id in sequence.transitions
      : kind === "marker"
        ? id in sequence.markers
        : sequence.tracks.some((track) => track.id === id);
}

/** Go to what is referred to, and pick it. */
export function goTo(reference: Reference) {
  const { kind, id, sequence, start, end, marks } = reference;
  if (kind === "asset") {
    if (id) {
      select("asset", [id]);
    }
    return;
  }
  if (sequence && sequence !== editor.get().sequence) {
    if (!(sequence in (video.get()?.document.sequences ?? {}))) {
      return;
    }
    stepInto(sequence);
  }
  // A clip may have moved since, and it is the clip that was pointed at rather than the time, unless something is drawn
  // on a frame of it.
  const clip =
    kind === "clip" && id && marks.length === 0
      ? sequenceNow()?.clips[id]
      : undefined;
  const at = clip?.start ?? start;
  if (at !== null) {
    seek(at);
  }
  if (kind === "range" && start !== null && end !== null) {
    setRange({ from: start, to: end });
  } else if (id && isThere(reference)) {
    select(kind === "clip" ? "clips" : (kind as "track"), [id]);
  }
}

/** Go to several things at once: to the first, with every clip among them picked. */
export function goToAll(references: Reference[]) {
  const [first] = references;
  if (!first) {
    return;
  }
  goTo(first);
  const clips = references.filter(
    (each) =>
      each.kind === "clip" && each.sequence === first.sequence && isThere(each),
  );
  if (clips.length > 1) {
    select(
      "clips",
      clips.map((each) => each.id!),
    );
  }
}
