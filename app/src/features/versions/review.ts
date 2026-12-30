import type { Clip, VideoDocument } from "../../connection/api.gen.ts";
import { changesIn, type Change } from "../../timeline/diff.ts";
import type { Known } from "../../timeline/labels.ts";
import { endOf } from "../../timeline/time.ts";

export type Reviewed = Change & {
  sequence: string;
  /** Every clip it is about: several for those that only moved along with another change. */
  ids: string[];
};

// What `changesIn` says of a clip or a marker that is at another time and otherwise as it was.
const MOVED = /^[\d.:]+( s)? (earlier|later)$/;

/**
 * Clips that moved by the same amount as one change where the first of them is, with the markers that moved along left
 * out. A trim that closes its gap moves everything after it, and going through those one by one would hide what was
 * really changed.
 */
function movedTogether(changes: Reviewed[]): Reviewed[] {
  const onlyMoved = ({ what, change, detail }: Reviewed) =>
    (what === "clip" || what === "marker") &&
    change === "changed" &&
    MOVED.test(detail);
  return changes.flatMap((change, index) => {
    if (!onlyMoved(change)) {
      return [change];
    }
    const alike = changes.filter(
      (each) => onlyMoved(each) && each.detail === change.detail,
    );
    const clips = alike.filter(({ what }) => what === "clip");
    const together = clips.length > 0 ? clips : alike;
    if (together.length === 1) {
      return together[0] === change ? [change] : [];
    }
    return changes.indexOf(together[0]) === index
      ? [
          {
            ...change,
            name: `${together.length} ${change.what}s`,
            ids: together.map(({ id }) => id),
          },
        ]
      : [];
  });
}

/**
 * Everything that differs from `before` to `after` but their plans: the main sequence, then those nested in it. One that
 * only one of them has is left out, since the clip that plays it is already a change.
 */
export function changesBetween(
  before: VideoDocument,
  after: VideoDocument,
  known: Omit<Known, "document">,
): Reviewed[] {
  const both = Object.keys(after.sequences).filter(
    (id) => id in before.sequences && id !== after.main,
  );
  return [after.main, ...both].flatMap((sequence, index) =>
    movedTogether(
      changesIn(before, after, sequence, known)
        // Said once for the video, not once for each sequence.
        .filter(({ what }) => index === 0 || what !== "video")
        .map((change) => ({ ...change, sequence, ids: [change.id] })),
    ),
  );
}

/**
 * The moment of `to` that shows what `from` shows at `time`: as far into the same clip, so two versions of different
 * lengths are compared picture for picture. The lowest clip on screen goes first, since titles come and go over it.
 */
export function alignedTime(
  from: VideoDocument,
  to: VideoDocument,
  sequence: string,
  time: number,
): number {
  const here = from.sequences[sequence];
  const there = to.sequences[sequence];
  if (!here || !there) {
    return time;
  }
  const on = (clip: Clip) => clip.start <= time && time < endOf(clip);
  for (const track of here.tracks) {
    for (const [id, clip] of Object.entries(here.clips)) {
      const same = there.clips[id];
      if (clip.track === track.id && on(clip) && same) {
        const into = time - clip.start;
        return into < same.duration ? same.start + into : time;
      }
    }
  }
  return time;
}
