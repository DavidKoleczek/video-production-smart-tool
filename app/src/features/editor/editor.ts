import type { Sequence, VideoViewState } from "@/connection/api";
import { callTool, saveOnLeave } from "@/connection/api";
import type { Cut } from "@/features/plan/types";
import { onFlush, video } from "@/features/video/video";
import { createStore, useStore } from "@/lib/store";
import { hold as heldClips, type Held } from "@/timeline/edits";

export type Tool = "select" | "cut" | "slip";

/** What is picked in the editor: some clips, or one of anything else. An asset's id is its path. */
export type Selection = {
  kind: "clips" | "transition" | "track" | "marker" | "asset";
  ids: string[];
} | null;

export type Range = { from: number | null; to: number | null };

type Editor = {
  /** The sequence on the timeline, and those it was stepped into from, the outermost first. */
  sequence: string;
  trail: string[];
  selection: Selection;
  tool: Tool;
  range: Range;
  loop: boolean;
  /** The only part the monitor plays; null for all of it. */
  cut: Cut | null;
  /** Pixels a second on the timeline; null to fit it all. */
  zoom: number | null;
  /** Seconds at the timeline's left edge. */
  scroll: number;
  /** The file the monitor shows in place of the video: one of its own, a reference, or an export. */
  source: string | null;
  /** The folders of the video's files that are closed. */
  closedFolders: ReadonlySet<string>;
};

const START: Editor = {
  sequence: "main",
  trail: [],
  selection: null,
  tool: "select",
  range: { from: null, to: null },
  loop: false,
  cut: null,
  zoom: null,
  scroll: 0,
  source: null,
  closedFolders: new Set(),
};

export const editor = createStore<Editor>(START);
/** Where the playhead is, in seconds. On its own, since it changes with every frame that plays. */
export const playhead = createStore(0);
export const clipboard = createStore<Held | null>(null);

let owner: string | null = null;

const change = (next: Partial<Editor>) =>
  editor.set((current) => ({ ...current, ...next }));

/** The selection without what is no longer there; the same one when all of it is. */
function pruned(selection: Selection, sequence: Sequence): Selection {
  if (!selection || selection.kind === "asset") {
    return selection;
  }
  const { kind, ids } = selection;
  const there = (id: string) =>
    kind === "clips"
      ? id in sequence.clips
      : kind === "transition"
        ? id in sequence.transitions
        : kind === "marker"
          ? id in sequence.markers
          : sequence.tracks.some((track) => track.id === id);
  const left = ids.filter(there);
  return left.length === ids.length
    ? selection
    : left.length > 0
      ? { kind, ids: left }
      : null;
}

// The editor starts where the person left the video, and drops what a change of the document took away. One left in a
// nested sequence starts on the whole video, since a part of it would look like all there is.
video.subscribe(() => {
  const open = video.get();
  if ((open?.id ?? null) !== owner) {
    owner = open?.id ?? null;
    const main = open?.document.main ?? "main";
    const view = open?.view.sequence === main ? open.view : null;
    editor.set({
      ...START,
      sequence: main,
      range: { from: view?.range_in ?? null, to: view?.range_out ?? null },
      zoom: view?.zoom ?? null,
      scroll: view?.scroll ?? 0,
      closedFolders: new Set(open?.view.closed_folders),
    });
    playhead.set(view?.playhead ?? 0);
    return;
  }
  if (!open) {
    return;
  }
  const current = editor.get();
  const sequence = open.document.sequences[current.sequence];
  if (!sequence) {
    const outer = current.trail.findLast((id) => id in open.document.sequences);
    change({
      sequence: outer ?? open.document.main,
      trail: [],
      selection: null,
    });
    return;
  }
  const selection = pruned(current.selection, sequence);
  if (selection !== current.selection) {
    change({ selection });
  }
});

export function select(kind: NonNullable<Selection>["kind"], ids: string[]) {
  change({
    selection: ids.length > 0 ? { kind, ids } : null,
    source: kind === "asset" ? (ids[0] ?? null) : null,
  });
}

export const clearSelection = () => change({ selection: null });
export const pickTool = (tool: Tool) => change({ tool });
export const setRange = (range: Partial<Range>) =>
  editor.set((current) => ({
    ...current,
    range: { ...current.range, ...range },
  }));
export const setLoop = (loop: boolean) => change({ loop });
export const setCut = (cut: Cut | null) => change({ cut });
export const setClosedFolders = (folders: Iterable<string>) =>
  change({ closedFolders: new Set(folders) });
export const setView = (view: { zoom?: number | null; scroll?: number }) =>
  change(view);
/** Have the monitor show an export, which is none of the files that can be picked. */
export const showExported = (path: string) =>
  change({ selection: null, source: path });
/** Have the monitor show the video again rather than a file. */
export const showVideoAgain = () => change({ source: null });

/** Put a nested sequence on the timeline, to edit what is in it. */
export function stepInto(sequence: string) {
  const current = editor.get();
  if (sequence === current.sequence) {
    return;
  }
  change({
    sequence,
    trail: [...current.trail, current.sequence],
    selection: null,
    source: null,
    range: { from: null, to: null },
    cut: null,
    zoom: null,
    scroll: 0,
  });
  playhead.set(0);
}

/** Go back out to `sequence`, one of the trail; the one just outside when left out. */
export function stepOut(sequence?: string) {
  const { trail } = editor.get();
  const to = sequence ?? trail.at(-1);
  if (to === undefined) {
    return;
  }
  change({
    sequence: to,
    trail: trail.slice(0, trail.indexOf(to)),
    selection: null,
    range: { from: null, to: null },
    cut: null,
    zoom: null,
    scroll: 0,
  });
  playhead.set(0);
}

/** The clips that are picked, by their ids; none when something else is. */
export function selectedClips(): string[] {
  const { selection } = editor.get();
  return selection?.kind === "clips" ? selection.ids : [];
}

const NONE: string[] = [];

export function useSelectedClips(): string[] {
  return useStore(editor, ({ selection }) =>
    selection?.kind === "clips" ? selection.ids : NONE,
  );
}

/** The sequence on the timeline as it shows, with a drag under way; for a component inside an open video. */
export function useSequence(): Sequence {
  const id = useStore(editor, (current) => current.sequence);
  return useStore(
    video,
    (open) =>
      open!.document.sequences[id] ??
      open!.document.sequences[open!.document.main],
  );
}

export function sequenceNow(): Sequence | null {
  const document = video.get()?.document;
  return document?.sequences[editor.get().sequence] ?? null;
}

export function copyClips(ids: string[]) {
  const sequence = sequenceNow();
  if (sequence && ids.length > 0) {
    clipboard.set(heldClips(sequence, ids));
  }
}

const VIEW_DELAY_MS = 800;
let viewTimer: ReturnType<typeof setTimeout> | undefined;

function viewNow(): VideoViewState {
  const { sequence, zoom, scroll, range, closedFolders } = editor.get();
  return {
    sequence,
    playhead: playhead.get(),
    zoom,
    scroll,
    range_in: range.from,
    range_out: range.to,
    closed_folders: [...closedFolders],
  };
}

/** Save where the person is now, when that waits to be. */
async function saveView(): Promise<void> {
  const id = video.get()?.id;
  if (viewTimer === undefined || !id) {
    return;
  }
  clearTimeout(viewTimer);
  viewTimer = undefined;
  await callTool("save_view", { video: id, view: viewNow() }).catch(
    // Only where the person was looking, which is not worth a word.
    () => {},
  );
}

function keepView() {
  clearTimeout(viewTimer);
  viewTimer = video.get()
    ? setTimeout(() => void saveView(), VIEW_DELAY_MS)
    : undefined;
}

editor.subscribe(keepView);
playhead.subscribe(keepView);
onFlush(saveView);

window.addEventListener("pagehide", () => {
  const id = video.get()?.id;
  if (viewTimer !== undefined && id) {
    saveOnLeave("save_view", { video: id, view: viewNow() });
  }
});
