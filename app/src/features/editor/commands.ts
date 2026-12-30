import { useEffect } from "react";

import { editMaking, editSequence, rulesNow } from "@/features/editor/changes";
import {
  clearSelection,
  clipboard,
  copyClips,
  editor,
  pickTool,
  playhead,
  select,
  selectedClips,
  sequenceNow,
  setLoop,
  setRange,
  setView,
  stepOut,
} from "@/features/editor/editor";
import {
  expanded,
  goToChat,
  openPane,
  overlay,
  say,
  toggleExpanded,
  toggleHistory,
  togglePane,
} from "@/features/editor/ui";
import {
  planPreviewOpen,
  setWorkspaceMode,
  workspaceMode,
} from "@/features/plan/store";
import {
  removePicked,
  addNote,
  stepOutOfMarking,
  toggleMarking,
} from "@/features/feedback/marks";
import { settingsNow, updateSettings } from "@/features/settings/settings";
import {
  lengthNow,
  onStageKey,
  pause,
  seek,
  seekInside,
  shuttle,
  step,
  togglePlaying,
} from "@/features/stage/stage";
import { keepVersion } from "@/features/versions/acting";
import { switchSides } from "@/features/versions/reviewing";
import { stopComparing, versionsStore } from "@/features/versions/versions";
import {
  cancelDrag,
  edit,
  redo as redoStep,
  undo as undoStep,
  video,
} from "@/features/video/video";
import { isPress, isTyping, type Press } from "@/lib/keys";
import {
  detachSound,
  duplicateClips,
  freeId,
  moveClips,
  nestClips,
  pasteClips,
  removeClips,
  removeTransitions,
  splitAt,
  trimClip,
  updateClips,
  type Edge,
} from "@/timeline/edits";
import { endOf, frameAt, frameLength, settled } from "@/timeline/time";

export type Command = {
  label: string;
  group: "Playback" | "Edit" | "Timeline" | "Tools" | "Panes";
  /** The keys that do it, the first the one that is shown. */
  keys: string[];
  run: () => void;
  /** Whether it goes on for as long as its key is held. */
  repeats?: boolean;
  /** Whether its key also does it while something is typed, and with no video open. */
  anywhere?: boolean;
};

const hasPicked = () => selectedClips().length > 0;

/** Whether the Plan view has a picture: while versions are compared, only that of a file. */
const isPreviewShown = () =>
  planPreviewOpen.get() &&
  (!versionsStore.get().comparing || editor.get().source !== null);

function removeSelected(ripple: boolean) {
  const { selection } = editor.get();
  if (!selection) {
    return;
  }
  const { kind, ids } = selection;
  if (kind === "clips") {
    const what = ids.length === 1 ? "clip" : `${ids.length} clips`;
    editSequence(
      ripple ? `Delete ${what} and close the gap` : `Delete ${what}`,
      (sequence, rules) => removeClips(sequence, ids, rules, ripple),
    );
  } else if (kind === "transition") {
    editSequence("Remove transition", (sequence) =>
      removeTransitions(sequence, ids),
    );
  } else if (kind === "marker") {
    editSequence("Delete marker", (sequence) => ({
      ...sequence,
      markers: Object.fromEntries(
        Object.entries(sequence.markers).filter(([id]) => !ids.includes(id)),
      ),
    }));
  }
}

function copy() {
  copyClips(selectedClips());
}

/** The clips under the playhead: of those picked when some are, or of every track. */
function underPlayhead(): string[] {
  const sequence = sequenceNow();
  if (!sequence) {
    return [];
  }
  const { fps } = rulesNow();
  const now = frameAt(playhead.get(), fps);
  const picked = selectedClips();
  return Object.entries(sequence.clips)
    .filter(
      ([id, clip]) =>
        (picked.length === 0 || picked.includes(id)) &&
        frameAt(clip.start, fps) < now &&
        now < frameAt(endOf(clip), fps),
    )
    .map(([id]) => id);
}

/** Trim to the playhead and close up: the picked clip there, or else the one on the lowest track. */
function trimHere(edge: Edge) {
  const sequence = sequenceNow();
  const under = underPlayhead();
  const target =
    under.length <= 1
      ? under[0]
      : sequence?.tracks
          .map(({ id }) =>
            under.find((clip) => sequence.clips[clip].track === id),
          )
          .find((clip) => clip !== undefined);
  if (!sequence || !target) {
    say("Put the playhead on a clip to trim it there.");
    return;
  }
  const { start } = sequence.clips[target];
  editSequence(
    edge === "start" ? "Trim start to playhead" : "Trim end to playhead",
    (before, rules) =>
      trimClip(before, target, edge, playhead.get(), rules, true),
  );
  if (edge === "start") {
    seek(start);
  }
}

function toEdit(way: 1 | -1) {
  const sequence = sequenceNow();
  if (!sequence) {
    return;
  }
  const { fps } = rulesNow();
  const now = frameAt(playhead.get(), fps);
  const edges = Object.values(sequence.clips)
    .flatMap((clip) => [clip.start, endOf(clip)])
    .filter((time) =>
      way > 0 ? frameAt(time, fps) > now : frameAt(time, fps) < now,
    );
  if (edges.length > 0) {
    pause();
    seekInside(way > 0 ? Math.min(...edges) : Math.max(...edges));
  }
}

function nudge(frames: number) {
  if (hasPicked()) {
    editSequence(
      "Nudge",
      (sequence, rules) =>
        moveClips(
          sequence,
          selectedClips(),
          {
            seconds: frames * frameLength(rules.fps),
            tracks: 0,
            kind: "visual",
          },
          rules,
        ),
      "nudge",
    );
  }
}

function addMarker() {
  const { range } = editor.get();
  const isStretch = range.from !== null && range.to !== null;
  const start = isStretch ? range.from! : playhead.get();
  let made = "";
  editSequence("Add marker", (sequence) => {
    made = freeId(sequence.markers, isStretch ? "scene" : "marker", "marker");
    return {
      ...sequence,
      markers: {
        ...sequence.markers,
        [made]: {
          start,
          duration: isStretch ? settled(range.to! - start) : 0,
          label: "",
          color: null,
        },
      },
    };
  });
  select("marker", [made]);
}

function nest() {
  const { sequence } = editor.get();
  const ids = selectedClips();
  let made: string | null = null;
  edit("Group into a sequence", (document) => {
    const nested = nestClips(document, sequence, ids, "Group", rulesNow());
    made = nested.clip;
    return nested.document;
  });
  if (made) {
    select("clips", [made]);
  }
}

const ZOOM_STEP = 1.5;
/** What the timeline does with a zoom asked for from outside it, which it alone knows the width for. */
let zoomBy: (factor: number) => void = () => {};

export function onZoom(zoom: typeof zoomBy) {
  zoomBy = zoom;
}

/** Everything the keyboard does, which menus, toolbars, and the list of shortcuts take their names and keys from. */
export const COMMANDS = {
  play: {
    label: "Play or pause",
    group: "Playback",
    keys: ["Space"],
    run: togglePlaying,
  },
  backward: {
    label: "Play backward, faster each press",
    group: "Playback",
    keys: ["J"],
    run: () => shuttle(-1),
  },
  stop: { label: "Pause", group: "Playback", keys: ["K"], run: pause },
  forward: {
    label: "Play forward, faster each press",
    group: "Playback",
    keys: ["L"],
    run: () => shuttle(1),
  },
  previousFrame: {
    label: "Back a frame",
    group: "Playback",
    keys: ["Left"],
    run: () => step(-1),
    repeats: true,
  },
  nextFrame: {
    label: "Forward a frame",
    group: "Playback",
    keys: ["Right"],
    run: () => step(1),
    repeats: true,
  },
  backSecond: {
    label: "Back a second",
    group: "Playback",
    keys: ["Shift+Left"],
    run: () => seekInside(playhead.get() - 1),
    repeats: true,
  },
  forwardSecond: {
    label: "Forward a second",
    group: "Playback",
    keys: ["Shift+Right"],
    run: () => seekInside(playhead.get() + 1),
    repeats: true,
  },
  previousEdit: {
    label: "To the previous edit",
    group: "Playback",
    keys: ["Up"],
    run: () => toEdit(-1),
    repeats: true,
  },
  nextEdit: {
    label: "To the next edit",
    group: "Playback",
    keys: ["Down"],
    run: () => toEdit(1),
    repeats: true,
  },
  toStart: {
    label: "To the start",
    group: "Playback",
    keys: ["Home"],
    run: () => seekInside(0),
  },
  toEnd: {
    label: "To the end",
    group: "Playback",
    keys: ["End"],
    run: () => seekInside(lengthNow()),
  },
  loop: {
    label: "Loop",
    group: "Playback",
    keys: ["Shift+L"],
    run: () => setLoop(!editor.get().loop),
  },
  expand: {
    label: "Expand the picture",
    group: "Playback",
    keys: ["F"],
    run: () => {
      if (workspaceMode.get() !== "plan" || isPreviewShown()) {
        toggleExpanded();
      }
    },
  },

  undo: {
    label: "Undo",
    group: "Edit",
    keys: ["Ctrl+Z"],
    run: undoStep,
    repeats: true,
  },
  redo: {
    label: "Redo",
    group: "Edit",
    keys: ["Ctrl+Shift+Z", "Ctrl+Y"],
    run: redoStep,
    repeats: true,
  },
  cut: {
    label: "Cut",
    group: "Edit",
    keys: ["Ctrl+X"],
    run: () => {
      copy();
      removeSelected(false);
    },
  },
  copy: { label: "Copy", group: "Edit", keys: ["Ctrl+C"], run: copy },
  paste: {
    label: "Paste at the playhead",
    group: "Edit",
    keys: ["Ctrl+V"],
    run: () => {
      const held = clipboard.get();
      if (held) {
        editMaking("Paste", (sequence, rules) =>
          pasteClips(sequence, held, playhead.get(), rules),
        );
      }
    },
  },
  pasteInsert: {
    label: "Paste and make room",
    group: "Edit",
    keys: ["Ctrl+Shift+V"],
    run: () => {
      const held = clipboard.get();
      if (held) {
        editMaking("Paste and make room", (sequence, rules) =>
          pasteClips(sequence, held, playhead.get(), rules, true),
        );
      }
    },
  },
  duplicate: {
    label: "Duplicate",
    group: "Edit",
    keys: ["Ctrl+D"],
    run: () => {
      if (hasPicked()) {
        editMaking("Duplicate", (sequence, rules) =>
          duplicateClips(sequence, selectedClips(), rules),
        );
      }
    },
  },
  selectAll: {
    label: "Select every clip",
    group: "Edit",
    keys: ["Ctrl+A"],
    run: () => select("clips", Object.keys(sequenceNow()?.clips ?? {})),
  },
  remove: {
    label: "Delete",
    group: "Edit",
    keys: ["Delete", "Backspace"],
    run: () => {
      if (!removePicked()) {
        removeSelected(false);
      }
    },
  },
  removeRipple: {
    label: "Delete and close the gap",
    group: "Edit",
    keys: ["Shift+Delete", "Shift+Backspace"],
    run: () => removeSelected(true),
  },

  split: {
    label: "Split at the playhead",
    group: "Timeline",
    keys: ["Ctrl+K", "Ctrl+B"],
    run: () =>
      editSequence(
        "Split",
        (sequence, rules) =>
          splitAt(sequence, selectedClips(), playhead.get(), rules).sequence,
      ),
  },
  trimStart: {
    label: "Trim the start to the playhead",
    group: "Timeline",
    keys: ["Q"],
    run: () => trimHere("start"),
  },
  trimEnd: {
    label: "Trim the end to the playhead",
    group: "Timeline",
    keys: ["W"],
    run: () => trimHere("end"),
  },
  nudgeBack: {
    label: "Move a frame earlier",
    group: "Timeline",
    keys: [","],
    run: () => nudge(-1),
    repeats: true,
  },
  nudgeForward: {
    label: "Move a frame later",
    group: "Timeline",
    keys: ["."],
    run: () => nudge(1),
    repeats: true,
  },
  toggleEnabled: {
    label: "Turn on or off",
    group: "Timeline",
    keys: ["D"],
    run: () => {
      const ids = selectedClips();
      const clips = sequenceNow()?.clips ?? {};
      const on = ids.some((id) => clips[id]?.enabled);
      if (ids.length > 0) {
        editSequence(on ? "Turn off" : "Turn on", (sequence) =>
          updateClips(sequence, ids, (clip) => ({ ...clip, enabled: !on })),
        );
      }
    },
  },
  detachSound: {
    label: "Detach the sound",
    group: "Timeline",
    keys: ["Ctrl+Shift+D"],
    run: () => {
      const [id] = selectedClips();
      if (id) {
        editMaking("Detach sound", (sequence, rules) =>
          detachSound(sequence, id, rules),
        );
      }
    },
  },
  nest: {
    label: "Group into a sequence",
    group: "Timeline",
    keys: ["Ctrl+G"],
    run: () => {
      if (hasPicked()) {
        nest();
      }
    },
  },
  marker: {
    label: "Add a marker, or name the range as a scene",
    group: "Timeline",
    keys: ["M"],
    run: addMarker,
  },
  rangeStart: {
    label: "Start the range here",
    group: "Timeline",
    keys: ["I"],
    run: () => {
      const { to } = editor.get().range;
      const from = playhead.get();
      setRange({ from, to: to !== null && to <= from ? null : to });
    },
  },
  rangeEnd: {
    label: "End the range here",
    group: "Timeline",
    keys: ["O"],
    run: () => {
      const { from } = editor.get().range;
      const to = playhead.get();
      setRange({ to, from: from !== null && from >= to ? null : from });
    },
  },
  clearRange: {
    label: "Clear the range",
    group: "Timeline",
    keys: ["X"],
    run: () => setRange({ from: null, to: null }),
  },
  zoomIn: {
    label: "Zoom in",
    group: "Timeline",
    keys: ["=", "+"],
    run: () => zoomBy(ZOOM_STEP),
    repeats: true,
  },
  zoomOut: {
    label: "Zoom out",
    group: "Timeline",
    keys: ["-"],
    run: () => zoomBy(1 / ZOOM_STEP),
    repeats: true,
  },
  fit: {
    label: "Fit the whole video",
    group: "Timeline",
    keys: ["Shift+Z"],
    run: () => setView({ zoom: null, scroll: 0 }),
  },

  selectTool: {
    label: "Select",
    group: "Tools",
    keys: ["V"],
    run: () => pickTool("select"),
  },
  cutTool: {
    label: "Cut clips",
    group: "Tools",
    keys: ["C"],
    run: () => pickTool("cut"),
  },
  slipTool: {
    label: "Slip what a clip shows",
    group: "Tools",
    keys: ["Y"],
    run: () => pickTool("slip"),
  },
  snapping: {
    label: "Snap",
    group: "Tools",
    keys: ["S"],
    run: () =>
      updateSettings((settings) => ({
        ...settings,
        snapping: !settingsNow().snapping,
      })),
  },
  markUp: {
    label: "Mark up the frame",
    group: "Tools",
    keys: ["P"],
    run: toggleMarking,
  },
  note: {
    label: "Write a note on the frame",
    group: "Tools",
    keys: ["N"],
    run: addNote,
  },
  saveVersion: {
    label: "Save a version",
    group: "Tools",
    keys: ["Ctrl+S"],
    run: () => void keepVersion(),
  },
  compare: {
    label: "Switch to the compared version and back",
    group: "Tools",
    keys: ["`"],
    run: switchSides,
  },
  escape: {
    label: "Let go, then clear, then step out",
    group: "Tools",
    keys: ["Escape"],
    run: () => {
      const { tool, selection, trail } = editor.get();
      cancelDrag();
      if (expanded.get()) {
        toggleExpanded();
        return;
      }
      if (stepOutOfMarking()) {
        return;
      }
      if (versionsStore.get().comparing) {
        stopComparing();
        return;
      }
      if (tool !== "select") {
        pickTool("select");
      } else if (selection) {
        clearSelection();
      } else if (trail.length > 0) {
        stepOut();
      }
    },
  },

  videos: {
    label: "Go to another video",
    group: "Panes",
    keys: ["Ctrl+O"],
    run: () => {
      // They open from the top bar.
      expanded.set(false);
      overlay.set((open) =>
        open === null ? "videos" : open === "videos" ? null : open,
      );
    },
    anywhere: true,
  },
  overviewMode: {
    label: "Overview mode",
    group: "Panes",
    keys: ["1"],
    run: () => setWorkspaceMode("overview"),
  },
  planMode: {
    label: "Plan mode",
    group: "Panes",
    keys: ["2"],
    run: () => setWorkspaceMode("plan"),
  },
  timelineMode: {
    label: "Timeline mode",
    group: "Panes",
    keys: ["3"],
    run: () => setWorkspaceMode("timeline"),
  },
  filesPane: {
    label: "Files",
    group: "Panes",
    keys: ["["],
    run: () => togglePane("files"),
  },
  chatPane: {
    label: "Chat",
    group: "Panes",
    keys: ["]"],
    run: () => togglePane("chat"),
  },
  inspectorPane: {
    label: "Inspector",
    group: "Panes",
    keys: ["\\"],
    run: () => {
      if (workspaceMode.get() !== "timeline") {
        setWorkspaceMode("timeline");
        openPane("inspector");
        return;
      }
      togglePane("inspector");
    },
  },
  versionHistory: {
    label: "Version history",
    group: "Panes",
    keys: ["H"],
    run: toggleHistory,
  },
  chat: {
    label: "Write in the chat",
    group: "Panes",
    keys: ["/"],
    run: goToChat,
  },
  shortcuts: {
    label: "Keyboard shortcuts",
    group: "Panes",
    keys: ["?"],
    run: () => overlay.set("shortcuts"),
  },
} satisfies Record<string, Command>;

export type CommandName = keyof typeof COMMANDS;

/** Run the command `press` is for. While something else has the keys, only one that works anywhere is. */
function runFor(press: Press, repeated: boolean, isTaken = false): boolean {
  const command = (Object.values(COMMANDS) as Command[]).find(({ keys }) =>
    keys.some((each) => isPress(press, each)),
  );
  if (!command || (isTaken && !command.anywhere)) {
    return false;
  }
  if (!repeated || command.repeats) {
    command.run();
  }
  return true;
}

/** Has the keyboard run the commands, but for keys that belong to where they are typed. */
export function useCommandKeys() {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) {
        return;
      }
      const isButton =
        event.target instanceof HTMLElement &&
        event.target.closest("button, a, [role=slider], [role=tab]") !== null;
      // The arrows and Enter work a focused control. Space plays wherever the focus is, as in every editor.
      if (
        isButton &&
        (event.key.startsWith("Arrow") || event.key === "Enter")
      ) {
        return;
      }
      const isTaken = isTyping(event.target) || !video.get();
      if (runFor(event, event.repeat, isTaken)) {
        event.preventDefault();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    onStageKey((press) => runFor(press, false));
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
