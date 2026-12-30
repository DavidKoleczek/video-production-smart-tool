import type { Clip, Keys, Layout, Sequence } from "@/connection/api";
import { editor, playhead } from "@/features/editor/editor";
import {
  shiftedPlace,
  type Place,
  type Shift,
} from "@/features/monitor/placing";
import { drag, edit, video } from "@/features/video/video";
import type { Box } from "@/stage/protocol";
import { numberAt, withValueAt } from "@/timeline/animate";
import { editable, updateClips, withSequence } from "@/timeline/edits";
import { settled } from "@/timeline/time";

export type Boxes = Map<string, Box>;

// Less than any of the values is rounded to, so one that only went through the sums is not taken as changed.
const SAME = 0.00002;

/** How far into a clip the playhead is, held at its ends. */
export function timeIn(
  clip: { start: number; duration: number },
  at = playhead.get(),
): number {
  return settled(Math.min(clip.duration, Math.max(0, at - clip.start)));
}

export function placeOf({ layout }: Clip, t: number): Place {
  return {
    x: numberAt(layout.x, t),
    y: numberAt(layout.y, t),
    scale: numberAt(layout.scale, t),
    rotation: numberAt(layout.rotation, t),
  };
}

function shiftedClip(clip: Clip, box: Box, shift: Shift): Clip {
  const { canvas } = video.get()!.document;
  const t = timeIn(clip);
  const before = placeOf(clip, t);
  const after = shiftedPlace(before, box, shift, canvas);
  const layout: Layout = { ...clip.layout };
  for (const name of ["x", "y", "scale", "rotation"] as const) {
    if (Math.abs(after[name] - before[name]) > SAME) {
      layout[name] = withValueAt(layout[name], t, after[name]) as Keys | number;
    }
  }
  return { ...clip, layout };
}

const shifting = (boxes: Boxes, shift: Shift) => (sequence: Sequence) =>
  [...boxes].reduce(
    (current, [id, box]) =>
      updateClips(current, [id], (clip) => shiftedClip(clip, box, shift)),
    sequence,
  );

/** Show the clips of `boxes` moved, scaled, and turned from where they were drawn there, while a drag goes on. */
export function dragShift(boxes: Boxes, shift: Shift) {
  const { sequence } = editor.get();
  drag((document) => withSequence(document, sequence, shifting(boxes, shift)));
}

/** The same as one step to undo, with those right before it. */
export function nudgeShift(boxes: Boxes, shift: Shift) {
  const { sequence } = editor.get();
  edit(
    "Move on the frame",
    (document) => withSequence(document, sequence, shifting(boxes, shift)),
    "frame-nudge",
  );
}

/** The boxes of clips that are there and can be changed, of those the stage drew. */
export function openBoxes(
  drawn: { clip: string; box: Box }[],
  sequence: Sequence,
): { clip: string; box: Box }[] {
  const open = new Set(
    editable(
      sequence,
      drawn.map(({ clip }) => clip),
    ),
  );
  return drawn.filter(({ clip }) => open.has(clip));
}
