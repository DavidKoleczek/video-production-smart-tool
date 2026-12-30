import type { Clip } from "@/connection/api";
import { editSequence } from "@/features/editor/changes";
import {
  clearSelection,
  editor,
  select,
  selectedClips,
  stepInto,
} from "@/features/editor/editor";
import { leftPane, openPane, say } from "@/features/editor/ui";
import { focusText, hasText } from "@/features/inspector/focus";
import { seek } from "@/features/stage/stage";
import {
  canSlip,
  fading,
  leveling,
  moving,
  rolling,
  slipping,
  snapped,
  stretching,
  targetsNow,
  trimming,
} from "@/features/timeline/drags";
import {
  atOf,
  follow,
  surfaceNow,
  type At,
  type Drag,
} from "@/features/timeline/pointer";
import {
  hasSound,
  hover,
  isDragging,
  layout,
  QUIET,
  feedback,
  show,
  shown,
  view,
} from "@/features/timeline/state";
import {
  clipsInside,
  hitAt,
  type Hit,
  type Scene,
} from "@/features/timeline/zones";
import { clipsOn, editable, splitAt, updateClips } from "@/timeline/edits";
import { onFrame } from "@/timeline/time";

/** What the lanes show now, for finding what is where. */
export function sceneNow(): Scene {
  const { sequence, fps } = shown.get();
  return {
    sequence,
    layout: layout.get(),
    scale: view.get().scale,
    fps,
    picked: new Set(selectedClips()),
    hasSound: (id) => hasSound(sequence.clips[id]),
  };
}

export const hitOf = (at: At): Hit =>
  hitAt(sceneNow(), at.time * view.get().scale, at.y);

const CURSORS: Partial<Record<string, string>> = {
  start: "w-resize",
  end: "e-resize",
  "fade-in": "ew-resize",
  "fade-out": "ew-resize",
  volume: "ns-resize",
};

/** The clip a hit is on, taking the side of a cut that `at` is on. */
function clipOf(hit: Hit, at: At): string | null {
  if (hit.what === "clip") {
    return hit.id;
  }
  if (hit.what === "cut") {
    const { start } = shown.get().sequence.clips[hit.right];
    return at.time < start ? hit.left : hit.right;
  }
  return null;
}

function cursorFor(hit: Hit, at: At): string {
  const { tool } = editor.get();
  const { sequence, readOnly } = shown.get();
  const clip = clipOf(hit, at);
  if (tool === "cut") {
    return "crosshair";
  }
  if (readOnly || hit.what === "lane" || hit.what === "outside") {
    return "";
  }
  if (hit.what === "transition") {
    return hit.zone === "body" ? "col-resize" : "ew-resize";
  }
  if (clip && editable(sequence, [clip]).length === 0) {
    return "";
  }
  if (tool === "slip") {
    return clip && canSlip(clip) ? "ew-resize" : "not-allowed";
  }
  return hit.what === "cut" ? "col-resize" : (CURSORS[hit.zone] ?? "");
}

/** The moment the cut tool cuts at: the frame under the pointer, or what it snaps to. */
function cutTime(at: At): number {
  const to = snapped([at.time], targetsNow([]), at);
  return onFrame(Math.max(0, at.time + (to?.by ?? 0)), shown.get().fps);
}

/** Show what a press would do where the pointer is. */
export function hoverLanes(event: PointerEvent) {
  const root = surfaceNow()?.root;
  if (!root || isDragging() || event.buttons !== 0) {
    return;
  }
  const at = atOf(event);
  const hit = hitOf(at);
  root.style.cursor = cursorFor(hit, at);
  hover.set({
    hit,
    time: editor.get().tool === "cut" ? cutTime(at) : at.time,
    y: at.y,
    shift: at.shift,
  });
}

export function leaveLanes() {
  if (!isDragging()) {
    hover.set(null);
    const root = surfaceNow()?.root;
    if (root) {
      root.style.cursor = "";
    }
  }
}

/** Pick a clip as a click does: alone, with Ctrl as well or no longer, and with Shift everything up to it. */
function selectAt(
  id: string,
  { ctrl, shift }: { ctrl: boolean; shift: boolean },
) {
  const picked = selectedClips();
  if (ctrl) {
    select(
      "clips",
      picked.includes(id)
        ? picked.filter((each) => each !== id)
        : [...picked, id],
    );
    return;
  }
  const { clips } = shown.get().sequence;
  const last = picked.at(-1);
  if (shift && last && last in clips) {
    if (clips[last].track !== clips[id].track) {
      select("clips", [...new Set([...picked, id])]);
      return;
    }
    const on = clipsOn(shown.get().sequence, clips[id].track).map(
      ([each]) => each,
    );
    const [first, end] = [on.indexOf(last), on.indexOf(id)].toSorted(
      (a, b) => a - b,
    );
    const between = on.slice(first, end + 1);
    // The one it goes from stays last, so the next Shift+click goes from it again.
    select("clips", [
      ...new Set([...picked, ...between].filter((each) => each !== last)),
      last,
    ]);
    return;
  }
  select("clips", [id]);
}

/** Pick everything in a box dragged over the lanes. */
function boxing(from: At): Drag {
  const before = editor.get().selection;
  const kept = from.ctrl || from.shift ? selectedClips() : [];
  let last = "";
  return {
    move(at) {
      const box = {
        from: Math.min(from.time, at.time),
        to: Math.max(from.time, at.time),
        top: Math.min(from.y, at.y),
        bottom: Math.max(from.y, at.y),
      };
      show({ marquee: box });
      const ids = [
        ...new Set([
          ...kept,
          ...clipsInside(shown.get().sequence, layout.get(), box),
        ]),
      ];
      if (ids.join() !== last) {
        last = ids.join();
        select("clips", ids);
      }
    },
    drop: () => feedback.set(QUIET),
    cancel() {
      feedback.set(QUIET);
      editor.set((current) => ({ ...current, selection: before }));
    },
  };
}

function cutHere(at: At, id: string | null) {
  const time = cutTime(at);
  if (id !== null || at.shift) {
    editSequence(
      "Cut",
      (sequence, rules) =>
        splitAt(sequence, at.shift || !id ? [] : [id], time, rules).sequence,
    );
  }
}

/** Pick a clip as `selectAt` does, with what can be set on it in view. */
export function pickClip(id: string, keys: { ctrl: boolean; shift: boolean }) {
  selectAt(id, keys);
  if (selectedClips().length > 0) {
    openPane("inspector");
  }
}

/** What a press on the lanes starts: a drag of what is under it, a box, or a click. */
export function pressLanes(press: PointerEvent) {
  const at = atOf(press);
  const hit = hitOf(at);
  const { tool } = editor.get();
  const { sequence, readOnly } = shown.get();
  const clip = clipOf(hit, at);

  if (tool === "cut" && !readOnly) {
    follow(press, { begin: () => null, click: (up) => cutHere(up, clip) });
    return;
  }
  if (hit.what === "lane" || hit.what === "outside") {
    follow(press, {
      begin: boxing,
      click: (up) => {
        clearSelection();
        seek(up.time);
      },
    });
    return;
  }
  if (hit.what === "transition") {
    const { left, right } = sequence.transitions[hit.id];
    select("transition", [hit.id]);
    follow(press, {
      click: () => openPane("inspector"),
      begin: (from) =>
        readOnly
          ? null
          : hit.zone !== "body"
            ? stretching(from, hit.id)
            : left && right
              ? rolling(from, left, right)
              : left
                ? trimming(from, left, "end")
                : trimming(from, right!, "start"),
    });
    return;
  }

  const id = clip!;
  const isPlain = !at.ctrl && !at.shift;
  if (isPlain && !selectedClips().includes(id)) {
    select("clips", [id]);
  }
  const begin = (from: At): Drag | null => {
    if (readOnly) {
      return null;
    }
    if (editable(sequence, [id]).length === 0) {
      say("This track is locked.");
      return null;
    }
    if (tool === "slip") {
      if (!canSlip(id)) {
        say("This clip shows all there is of it, so there is nothing to slip.");
      }
      return slipping(from, id);
    }
    if (hit.what === "cut") {
      return rolling(from, hit.left, hit.right);
    }
    switch (hit.zone) {
      case "start":
      case "end":
        return trimming(from, id, hit.zone);
      case "fade-in":
        return fading(from, id, "start");
      case "fade-out":
        return fading(from, id, "end");
      case "volume":
        return leveling(from, id);
      default:
        return moving(from, id);
    }
  };
  follow(press, {
    begin,
    click: (up) => pickClip(id, up),
  });
}

const USUAL_FADE = 1;

/** Open what is under a double-click: a nested sequence, a clip's file, or its settings. */
export function openAt(at: At) {
  const hit = hitOf(at);
  const { sequence, readOnly } = shown.get();
  if (hit.what === "transition") {
    openPane("inspector");
    return;
  }
  const id = clipOf(hit, at);
  if (!id || editor.get().tool === "cut") {
    return;
  }
  if (
    hit.what === "clip" &&
    (hit.zone === "fade-in" || hit.zone === "fade-out") &&
    !readOnly
  ) {
    const which = hit.zone === "fade-in" ? "fade_in" : "fade_out";
    editSequence(hit.zone === "fade-in" ? "Fade in" : "Fade out", (before) =>
      updateClips(before, [id], (clip) => ({
        ...clip,
        sound: {
          ...clip.sound,
          [which]:
            clip.sound[which] > 0 ? 0 : Math.min(USUAL_FADE, clip.duration / 2),
        },
      })),
    );
    return;
  }
  openClip(id, sequence.clips[id].content);
}

function openClip(id: string, content: Clip["content"]) {
  if (content.type === "sequence") {
    stepInto(content.sequence);
  } else if (content.type === "media") {
    select("asset", [content.asset]);
    leftPane.set("files");
    openPane("files");
  } else {
    select("clips", [id]);
    openPane("inspector");
    if (hasText(shown.get().sequence.clips[id])) {
      focusText(id);
    }
  }
}

/** As `openAt`, for a clip that has the focus. */
export function openById(id: string) {
  const clip = shown.get().sequence.clips[id];
  if (clip) {
    openClip(id, clip.content);
  }
}
