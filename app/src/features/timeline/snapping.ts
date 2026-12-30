import type { Sequence } from "../../connection/api.gen.ts";
import { endOf } from "../../timeline/time.ts";

/** A moment that what is dragged is drawn to. The lower its rank, the sooner it is chosen over one as near. */
export type Target = { at: number; rank: number };

/** How near, in pixels, something has to be to be drawn to a moment. */
export const MOVE_REACH = 8;
export const TRIM_REACH = 6;

// Moments a rounding away from each other are the same one.
const SAME = 1e-4;

export type Around = {
  playhead: number;
  range: { from: number | null; to: number | null };
  /** The moments components say matter, on the timeline. */
  cues: number[];
};

/** Everything a drag snaps to, without what is dragged. */
export function targetsOf(
  sequence: Sequence,
  { playhead, range, cues }: Around,
  without: ReadonlySet<string> = new Set(),
): Target[] {
  const targets: Target[] = [{ at: playhead, rank: 0 }];
  for (const [id, clip] of Object.entries(sequence.clips)) {
    if (!without.has(id)) {
      targets.push({ at: clip.start, rank: 1 }, { at: endOf(clip), rank: 1 });
    }
  }
  for (const [id, marker] of Object.entries(sequence.markers)) {
    if (!without.has(id)) {
      targets.push({ at: marker.start, rank: 2 });
      if (marker.duration > 0) {
        targets.push({ at: endOf(marker), rank: 2 });
      }
    }
  }
  for (const at of [range.from, range.to]) {
    if (at !== null) {
      targets.push({ at, rank: 3 });
    }
  }
  targets.push(...cues.map((at) => ({ at, rank: 4 })), { at: 0, rank: 5 });
  return targets;
}

/**
 * How far to move so that one of `edges` is exactly on a target, and which moment that is; null when none is within
 * `reach` seconds.
 */
export function snap(
  edges: number[],
  targets: Target[],
  reach: number,
): { by: number; at: number } | null {
  let best: { by: number; at: number; rank: number } | null = null;
  for (const edge of edges) {
    for (const { at, rank } of targets) {
      const by = at - edge;
      const away = Math.abs(by);
      const before = best ? Math.abs(best.by) : Infinity;
      if (
        away <= reach &&
        (away < before - SAME ||
          (away <= before + SAME && best !== null && rank < best.rank))
      ) {
        best = { by, at, rank };
      }
    }
  }
  return best && { by: best.by, at: best.at };
}
