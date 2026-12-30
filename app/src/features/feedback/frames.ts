import type { Mark, Reference } from "../../connection/api.gen.ts";
import { sameFrame } from "../../timeline/time.ts";

/** Which mark: the frame it is on among those that are marked, and its place among the marks there. */
export type Place = { frame: number; mark: number };

/** Which of `frames` is the one of `sequence` at `time`; -1 when that one is not marked. */
export function frameIn(
  frames: Reference[],
  sequence: string,
  time: number,
  fps: number,
): number {
  return frames.findIndex(
    ({ sequence: of, start }) =>
      of === sequence && start !== null && sameFrame(start, time, fps),
  );
}

/** The number of the first mark on each of `references`, which go on from one to the next as in a prompt. */
export function numbersFrom(references: Reference[]): number[] {
  let next = 1;
  return references.map(({ marks }) => {
    const first = next;
    next += marks.length;
    return first;
  });
}

/** The numbers of the marks of a frame whose first is `first`, such as "3" or "3-5". */
export function numbersLabel(first: number, count: number): string {
  return count > 1 ? `${first}-${first + count - 1}` : `${first}`;
}

/** `frames` with a mark on `moment`, a frame of its own unless it is one of them, and where the mark went. */
export function withMark(
  frames: Reference[],
  moment: Reference,
  mark: Mark,
  fps: number,
): { frames: Reference[]; place: Place } {
  const at = frameIn(frames, moment.sequence ?? "", moment.start ?? 0, fps);
  if (at === -1) {
    return {
      frames: [...frames, { ...moment, marks: [mark] }],
      place: { frame: frames.length, mark: 0 },
    };
  }
  return {
    frames: frames.map((each, index) =>
      index === at ? { ...each, marks: [...each.marks, mark] } : each,
    ),
    place: { frame: at, mark: frames[at].marks.length },
  };
}

/** `frames` with the mark at `place` changed. */
export function withChanged(
  frames: Reference[],
  place: Place,
  change: (mark: Mark) => Mark,
): Reference[] {
  return frames.map((each, index) =>
    index === place.frame
      ? {
          ...each,
          marks: each.marks.map((mark, at) =>
            at === place.mark ? change(mark) : mark,
          ),
        }
      : each,
  );
}

/** `frames` without the mark at `place`. A frame goes with its last one. */
export function withoutMark(frames: Reference[], place: Place): Reference[] {
  return frames
    .map((each, index) =>
      index === place.frame
        ? { ...each, marks: each.marks.filter((_, at) => at !== place.mark) }
        : each,
    )
    .filter(({ marks }) => marks.length > 0);
}

/** Where the mark at `place` is once the one at `gone` is taken out of `frames`; null when it is that one. */
export function placeWithout(
  place: Place,
  gone: Place,
  frames: Reference[],
): Place | null {
  if (place.frame === gone.frame) {
    return place.mark === gone.mark
      ? null
      : { ...place, mark: place.mark - (place.mark > gone.mark ? 1 : 0) };
  }
  const isLast = frames[gone.frame].marks.length === 1;
  return {
    ...place,
    frame: place.frame - (isLast && place.frame > gone.frame ? 1 : 0),
  };
}

/** Whether a mark is a note with nothing written in it, which says nothing at all. */
export const isBlank = ({ shape, note }: Mark): boolean =>
  shape === "note" && note.trim() === "";

/** `frames` with all that are `marked` as well, each once, after those that are no longer among them. */
export const withAdded = (
  frames: Reference[],
  marked: Reference[],
): Reference[] => [
  ...frames.filter((each) => !marked.includes(each)),
  ...marked,
];

/**
 * The `frames` of a message once those that are marked went from `before` to `now`: each of them as it is now, without
 * those that are gone. What the message has of its own stays.
 */
export function carriedOver(
  frames: Reference[],
  before: Reference[],
  now: Reference[],
): Reference[] {
  if (!frames.some((each) => before.includes(each) && !now.includes(each))) {
    return frames;
  }
  return frames.flatMap((each) =>
    before.includes(each)
      ? now.filter(
          ({ sequence, start }) =>
            sequence === each.sequence && start === each.start,
        )
      : [each],
  );
}

/** Whether anything is written at a mark on any of `frames`. */
export const hasNotes = (frames: Reference[]): boolean =>
  frames.some(({ marks }) => marks.some(({ note }) => note.trim() !== ""));
