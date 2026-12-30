import type { Mark, Reference } from "@/connection/api";
import { editor, playhead, showVideoAgain } from "@/features/editor/editor";
import { expanded, goToChat, say } from "@/features/editor/ui";
import {
  changeDraft,
  changeMarked,
  draft,
  marked,
} from "@/features/feedback/draft";
import {
  frameIn,
  isBlank,
  numbersFrom,
  placeWithout,
  withAdded,
  withChanged,
  withMark,
  withoutMark,
  type Place,
} from "@/features/feedback/frames";
import { goTo, momentReference } from "@/features/feedback/references";
import type { Shape } from "@/features/feedback/shapes";
import { showPlanPreview } from "@/features/plan/store";
import { pause } from "@/features/stage/stage";
import { showCompared, versionsStore } from "@/features/versions/versions";
import { video } from "@/features/video/video";
import { createStore } from "@/lib/store";
import { sameFrame } from "@/timeline/time";

type Marking = {
  /** Whether a drag on the monitor draws. */
  active: boolean;
  shape: Shape;
  /** The mark that is picked. */
  picked: Place | null;
  /** Whether the note of the one that is picked is open, to be written. */
  noting: boolean;
  /** A frame that was marked in a message sent before, for as long as the playhead stays on it. */
  sent: { frame: Reference; first: number } | null;
};

const START: Marking = {
  active: false,
  shape: "box",
  picked: null,
  noting: false,
  sent: null,
};

export const marking = createStore<Marking>(START);

const change = (next: Partial<Marking>) =>
  marking.set((current) => ({ ...current, ...next }));

const fpsNow = () => video.get()?.document.fps ?? 30;

/** Which of the marked frames the playhead is on; -1 when it is on none of them. */
const frameHere = () =>
  frameIn(marked.get(), editor.get().sequence, playhead.get(), fpsNow());

/** Take out the note that is picked when nothing was written in it, and return where the mark at `place` is then. */
function leaveBlank(place: Place | null): Place | null {
  const { picked } = marking.get();
  const frames = marked.get();
  const mark = picked && frames[picked.frame]?.marks[picked.mark];
  if (!mark || !isBlank(mark)) {
    return place;
  }
  change({ picked: null, noting: false });
  changeMarked((now) => withoutMark(now, picked));
  return place && placeWithout(place, picked, frames);
}

const isSamePlace = (a: Place | null, b: Place | null) =>
  a?.frame === b?.frame && a?.mark === b?.mark;

/** Pick a mark, with its note open when `noting`, or none. */
function pick(place: Place | null, noting = false) {
  const { picked } = marking.get();
  const next = noting && isSamePlace(place, picked) ? place : leaveBlank(place);
  change({ picked: next, noting: noting && next !== null });
}

/** Have a drag on the monitor draw on the frame, or stop. */
export function toggleMarking() {
  // No marks show on the picture while it is expanded.
  expanded.set(false);
  if (marking.get().active) {
    pick(null);
    change({ active: false });
  } else if (showFrame()) {
    change({ active: true });
  }
}

/** Have the frame at the playhead be what shows, still, to put something on it; false when that is of a version. */
function showFrame(): boolean {
  if (versionsStore.get().comparing?.showing === "version") {
    say("Go back to the current one to mark it up.");
    return false;
  }
  pause();
  showVideoAgain();
  showPlanPreview();
  return true;
}

export const pickShape = (shape: Shape) => change({ shape });

/** Put a mark on the frame at the playhead, with its note open to be written. */
export function addMark(mark: Mark) {
  leaveBlank(null);
  const { frames, place } = withMark(
    marked.get(),
    momentReference(),
    mark,
    fpsNow(),
  );
  changeMarked(() => frames);
  change({ picked: place, noting: true, sent: null });
}

/** Write about the frame at the playhead, with nothing drawn on it. */
export function addNote() {
  // Nothing shows on the picture while it is expanded.
  expanded.set(false);
  if (showFrame()) {
    addMark({ shape: "note", points: [], note: "" });
  }
}

export const changeMark = (place: Place, make: (mark: Mark) => Mark) =>
  changeMarked((frames) => withChanged(frames, place, make));

function removeMark(place: Place) {
  change({ picked: null, noting: false });
  changeMarked((frames) => withoutMark(frames, place));
}

/** Remove the mark that is picked, and pick the next on its frame; false when none is. */
export function removePicked(): boolean {
  const { picked } = marking.get();
  if (!picked) {
    return false;
  }
  const left = marked.get()[picked.frame].marks.length - 1;
  removeMark(picked);
  // Pressed again, the key would otherwise delete what is picked on the timeline.
  if (left > 0) {
    pickMark({ ...picked, mark: Math.min(picked.mark, left - 1) });
  }
  return true;
}

/** Take back the mark made last on the frame at the playhead. */
export function takeBackMark() {
  const frame = frameHere();
  if (frame !== -1) {
    removeMark({ frame, mark: marked.get()[frame].marks.length - 1 });
  }
}

/** Remove every mark, also from the messages they were added to. */
export function clearMarks() {
  change({ picked: null, noting: false });
  changeMarked(() => []);
}

/** Have every marked frame go with the message being written. They stay marked until a message with them is sent. */
export function addToMessage() {
  leaveBlank(null);
  if (marked.get().length > 0) {
    changeDraft({ frames: withAdded(draft.get().frames, marked.get()) });
    goToChat();
  }
}

export const pickMark = (place: Place) => {
  if (!isSamePlace(place, marking.get().picked)) {
    pick(place);
  }
};

export const openNote = (place: Place) => pick(place, true);

/** Close the note that is open, which keeps what is written in it. Its mark stays picked. */
export const closeNote = () => pick(marking.get().picked);

/** Let go of the mark that is picked, as once something else is. */
export function letGoOfMark() {
  if (marking.get().picked) {
    pick(null);
  }
}

/** Close, stop, or let go of the first there is of an open note, marking, and a mark; false when there is nothing. */
export function stepOutOfMarking(): boolean {
  const { active, picked, noting, sent } = marking.get();
  if (noting) {
    closeNote();
  } else if (active) {
    change({ active: false, picked: null });
  } else if (picked || sent) {
    change({ picked: null, sent: null });
  } else {
    return false;
  }
  return true;
}

function goToMarks(frame: Reference) {
  pause();
  expanded.set(false);
  showPlanPreview();
  showCompared("current");
  goTo(frame);
}

/** Go to one of the frames that are marked, where its marks show. */
export function goToFrame(frame: Reference) {
  goToMarks(frame);
  change({ sent: null });
}

/** Go to a mark on one of them, with its note open. */
export function goToMark(place: Place) {
  const { picked } = marking.get();
  const next = isSamePlace(place, picked) ? place : leaveBlank(place);
  if (next) {
    goToFrame(marked.get()[next.frame]);
    openNote(next);
  }
}

/** Go to a frame that was marked in a message sent before, and show its marks, the first of them numbered `first`. */
export function showSent(frame: Reference, first: number) {
  goToMarks(frame);
  pick(null);
  change({ sent: { frame, first } });
}

/** Go to a frame of the message being written, which may have been sent in another and be marked no more. */
export const goToAdded = (frame: Reference, first: number) =>
  marked.get().includes(frame) ? goToFrame(frame) : showSent(frame, first);

/** The marks of a frame, the first of them numbered `first`. `frame` is null when they were sent, and only show. */
export type Shown = { marks: Mark[]; first: number; frame: number | null };

const numbered = (frames: Reference[], frame: number): Shown => ({
  marks: frames[frame].marks,
  first: numbersFrom(frames)[frame],
  frame,
});

/** The marks there are to show on the frame at the playhead; null for none. */
export const marksHere = createStore<Shown | null>(null);
let from: unknown[] = [];

function follow() {
  const { sent } = marking.get();
  const frames = marked.get();
  const frame = sent ? null : frameHere();
  // The playhead moves with every frame that plays, mostly from one with no marks to the next.
  const next = [sent, frame, frames];
  if (next.every((each, index) => each === from[index])) {
    return;
  }
  from = next;
  marksHere.set(
    sent
      ? { marks: sent.frame.marks, first: sent.first, frame: null }
      : frame === null || frame === -1
        ? null
        : numbered(frames, frame),
  );
}

let selection = editor.get().selection;
let owner: string | null = null;

/** Let go of what is no longer in front of the person: their frame, or the video. */
function settle() {
  const id = video.get()?.id ?? null;
  const { picked, sent, shape } = marking.get();
  if (id !== owner) {
    owner = id;
    marking.set({ ...START, shape });
  } else if (picked && picked.frame !== frameHere()) {
    letGoOfMark();
  } else if (
    sent &&
    (sent.frame.sequence !== editor.get().sequence ||
      !sameFrame(sent.frame.start ?? 0, playhead.get(), fpsNow()))
  ) {
    change({ sent: null });
  }
  follow();
}

playhead.subscribe(settle);
video.subscribe(settle);
editor.subscribe(() => {
  // What was picked last is what the keys act on.
  if (editor.get().selection !== selection) {
    selection = editor.get().selection;
    letGoOfMark();
  }
  settle();
});
marked.subscribe(settle);
marking.subscribe(follow);
