import type { Clip, Sequence } from "../../connection/api.gen.ts";
import {
  addTrack,
  placeClips,
  type Kind,
  type Made,
  type Rules,
} from "../../timeline/edits.ts";
import { onFrame, settled } from "../../timeline/time.ts";

/** Something from outside the timeline, as the clip it would be there. */
export type Arrival = { id: string; kind: Kind; clip: Clip };

/** Where things from outside go: when, and on which track of each kind; null for a track of their own. */
export type Berth = { time: number; tracks: Record<Kind, string | null> };

/**
 * `arrivals` put on the sequence, those of a kind one after the other, and pictures and sound side by side. Where there
 * is no room they go to the next track that has it, as anything that is moved does.
 */
export function arrive(
  sequence: Sequence,
  arrivals: Arrival[],
  { time, tracks }: Berth,
  rules: Rules,
  insert = false,
): Made {
  let result = sequence;
  const on = { ...tracks };
  const next: Record<Kind, number> = {
    visual: onFrame(Math.max(0, time), rules.fps),
    audio: onFrame(Math.max(0, time), rules.fps),
  };
  const landing = arrivals.map(({ id, kind, clip }) => {
    let track = on[kind];
    if (track === null) {
      const made = addTrack(result, kind);
      result = made.sequence;
      track = on[kind] = made.ids[0];
    }
    const start = next[kind];
    next[kind] = onFrame(settled(start + clip.duration), rules.fps);
    return { id, kind, clip: { ...clip, start, track } };
  });
  return landing.length > 0
    ? placeClips(result, landing, rules, insert)
    : { sequence, ids: [] };
}
