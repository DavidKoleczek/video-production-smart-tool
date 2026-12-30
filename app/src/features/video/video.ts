import {
  callTool,
  saveOnLeave,
  type Drafts,
  type OpenVideo,
  type Problem,
  type VideoDocument,
  type VideoViewState,
} from "@/connection/api";
import { describe, isMissing } from "@/connection/errors";
import { isOnline, onOnlineChange } from "@/connection/online";
import { onChanged, startWatching, stopWatching } from "@/features/video/watch";
import { poll } from "@/lib/poll";
import { createStore, useStore } from "@/lib/store";
import { isSame, merge } from "@/timeline/merge";

const SAVE_DELAY_MS = 300;
// Changes to one thing within this long of each other, as while a slider is dragged, are undone together.
const TOGETHER_MS = 1200;
const MOST_STEPS = 300;
export const OUTSIDE = "Changed outside the app";

export type Step = {
  label: string;
  before: VideoDocument;
  after: VideoDocument;
};

/** The video that is open. */
export type OpenedVideo = {
  id: string;
  directory: string;
  /** Where the page that draws it is, and what that page and this one read its files under. */
  stage: string;
  files: string;
  media: string;
  /** Where the person left it, as it was when it opened. */
  view: VideoViewState;
  /** What they were writing in its chats, as it was then. */
  drafts: Drafts;
  /** The document as it shows, with a drag that is under way. */
  document: VideoDocument;
  problems: Problem[];
  undo: Step[];
  redo: Step[];
  saving: boolean;
  /** Why the last change could not be saved. */
  error: string | null;
};

type Opening = {
  /** The id of the video being opened, or open. */
  id: string | null;
  /** Why it could not be opened, and whether that is since there is none. */
  problem: { message: string; isMissing: boolean } | null;
};

const NOTHING: Opening = { id: null, problem: null };

export const video = createStore<OpenedVideo | null>(null);
export const opening = createStore<Opening>(NOTHING);

// The document without the drag under way: what is saved, and what steps are made of.
let kept: VideoDocument | null = null;
// The document the server has, which a save says it was made from.
let server: VideoDocument | null = null;
let revision = "";
let timer: ReturnType<typeof setTimeout> | undefined;
let saving: Promise<void> = Promise.resolve();
let lastEdit: { key: string; at: number } | null = null;
// Counts the videos opened, so an answer about one that was closed is dropped.
let place = 0;
// Counts the times one was asked for, so only the last is opened.
let asked = 0;
let stopWaiting = () => {};
// How many changes on disk that the document follows are under way.
let following = 0;
// What a change on disk is called that the person made from here.
let making: string | null = null;

function change(next: Partial<OpenedVideo>) {
  video.set((current) => (current ? { ...current, ...next } : current));
}

/**
 * Open a video in place of the one that is open, which shows until the other is read. Resolves with whether it could be
 * left: one with changes that cannot be saved stays open, since they would be lost.
 */
export async function openVideo(id: string): Promise<boolean> {
  const { id: last, problem } = opening.get();
  if (last === id && !problem) {
    return true;
  }
  stopWaiting();
  const at = (asked += 1);
  if (video.get()?.id === id) {
    // Come back to before another took its place.
    opening.set({ id, problem: null });
    return true;
  }
  // Why it could not be opened stays until that is known to have changed.
  opening.set({ id, problem: last === id ? problem : null });
  let opened: OpenVideo | null = null;
  let failure: unknown = null;
  try {
    opened = await callTool("open_video", { video: id });
  } catch (cause) {
    failure = cause;
  }
  if (at !== asked) {
    return true;
  }
  const isSaved = await flushVideo();
  if (at !== asked) {
    return true;
  }
  if (!isSaved) {
    opening.set({ id: video.get()?.id ?? null, problem: null });
    return false;
  }
  closeVideo();
  if (opened) {
    show(id, opened);
  } else {
    fail(id, failure);
  }
  return true;
}

function show(id: string, opened: OpenVideo) {
  const { document, directory, problems } = opened.video;
  kept = document;
  server = document;
  revision = opened.video.revision;
  opening.set({ id, problem: null });
  video.set({
    id,
    directory,
    stage: opened.stage,
    files: opened.files,
    media: opened.media,
    view: opened.view,
    drafts: opened.drafts,
    document,
    problems,
    undo: [],
    redo: [],
    saving: false,
    error: null,
  });
  startWatching(id, (cause) => {
    closeVideo();
    fail(id, cause);
  });
}

/** Say why a video is not open, and open it once its file is there or is another. */
function fail(id: string, cause: unknown) {
  opening.set({
    id,
    problem: { message: describe(cause), isMissing: isMissing(cause) },
  });
  let seen: string | null | undefined;
  stopWaiting = poll(async () => {
    const now = await callTool("read_changes", { video: id }).then(
      (changes) => changes.document,
      () => null,
    );
    if (seen !== undefined && now !== null && now !== seen) {
      void openVideo(id);
    }
    seen = now;
  });
}

// The app started again has the page that draws somewhere else, which a page may only frame when it was opened with it.
onOnlineChange(async () => {
  const current = video.get();
  if (!current || !isOnline()) {
    return;
  }
  const opened = await callTool("open_video", { video: current.id }).catch(
    () => null,
  );
  if (opened && opened.stage !== current.stage && (await flushVideo())) {
    window.location.reload();
  }
});

/** Forget the video that is open. What waits to be saved is dropped, so flush it first. */
export function closeVideo() {
  place += 1;
  asked += 1;
  stopWaiting();
  clearTimeout(timer);
  stopWatching();
  kept = null;
  server = null;
  lastEdit = null;
  saving = Promise.resolve();
  video.set(null);
  opening.set(NOTHING);
}

function queueSave() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    saving = saving.then(save);
  }, SAVE_DELAY_MS);
}

/** Take in a document that has what others changed since `known`, keeping what was changed here meanwhile. */
function takeIn(known: VideoDocument, theirs: VideoDocument) {
  if (!kept || isSame(known, theirs)) {
    return;
  }
  const before = kept;
  kept = merge(known, before, theirs);
  if (following > 0) {
    change({ document: kept });
    return;
  }
  const { undo } = video.get()!;
  change({
    document: kept,
    undo: [...undo, { label: making ?? OUTSIDE, before, after: kept }].slice(
      -MOST_STEPS,
    ),
    redo: [],
  });
}

async function save(): Promise<void> {
  const current = video.get();
  if (!current || !kept || !server || kept === server) {
    return;
  }
  const at = place;
  const sent = kept;
  change({ saving: true });
  try {
    const saved = await callTool("save_video", {
      video: current.id,
      document: sent,
      base: server,
    });
    if (at !== place) {
      return;
    }
    revision = saved.revision;
    takeIn(sent, saved.document);
    server = isSame(sent, saved.document) ? sent : saved.document;
    change({
      saving: kept !== server && !isSame(kept, server),
      problems: saved.problems,
      error: null,
    });
    if (kept !== server) {
      queueSave();
    }
  } catch (cause) {
    if (at === place) {
      change({
        saving: false,
        error: `Your last change isn't saved. ${describe(cause)}`,
      });
    }
  }
}

const others: (() => Promise<void>)[] = [];

/** Have `flush` save what else of the video waits to be, whenever that has to be with the server. */
export function onFlush(flush: () => Promise<void>) {
  others.push(flush);
}

/** Save what waits to be saved now, and wait until the server has it; resolves with whether it has the document. */
export async function flushVideo(): Promise<boolean> {
  clearTimeout(timer);
  saving = saving.then(save);
  await Promise.all([saving, ...others.map((flush) => flush())]);
  return kept === server || isSame(kept, server);
}

/** Cancel any queued save and wait for an in-flight save to finish, before discarding edits on disk. */
export async function settleSaves(): Promise<void> {
  clearTimeout(timer);
  await saving;
}

/** The document as it is kept, for a change that is worked out from it. */
export function documentNow(): VideoDocument | null {
  return kept;
}

/** The revision of the document the server has, which a message about it is kept with. */
export const revisionNow = (): string => revision;

let isHeld: () => boolean = () => false;
let onHeld: () => void = () => {};

/**
 * Have nothing here change the document while `held` says so, as while another version shows in its place. `refused` is
 * told of each change that is not made.
 */
export function holdWhile(held: () => boolean, refused: () => void) {
  isHeld = held;
  onHeld = refused;
}

/** Whether a change may be made now; when it may not, the person is told. */
function mayChange(): boolean {
  if (isHeld()) {
    onHeld();
    return false;
  }
  return true;
}

/**
 * Change the document as one step to undo. Changes with the same `key` right after each other, as from a slider, are
 * one step.
 */
export function edit(
  label: string,
  make: (document: VideoDocument) => VideoDocument,
  key: string | null = null,
) {
  const current = video.get();
  if (!current || !kept || !mayChange()) {
    return;
  }
  const before = kept;
  const after = make(before);
  if (after === before || isSame(after, before)) {
    // Puts back what a drag showed.
    change({ document: before });
    return;
  }
  kept = after;
  const now = Date.now();
  const last = current.undo.at(-1);
  const together =
    key !== null &&
    last !== undefined &&
    lastEdit?.key === key &&
    now - lastEdit.at < TOGETHER_MS;
  lastEdit = key === null ? null : { key, at: now };
  change({
    document: after,
    undo: together
      ? isSame(last.before, after)
        ? // Put back to where it started, as by Escape while a slider is dragged, there is nothing to undo.
          current.undo.slice(0, -1)
        : [...current.undo.slice(0, -1), { ...last, after }]
      : [...current.undo, { label, before, after }].slice(-MOST_STEPS),
    redo: [],
    saving: true,
  });
  queueSave();
}

/** Show the document as `make` has it while a drag goes on, worked out afresh each time from what is kept. */
export function drag(make: (document: VideoDocument) => VideoDocument) {
  if (kept && !isHeld()) {
    change({ document: make(kept) });
  }
}

/** Keep what a drag shows, as one step to undo. */
export function drop(label: string) {
  const shown = video.get()?.document;
  if (shown) {
    edit(label, () => shown);
  }
}

/** Put back what was there before the drag. */
export function cancelDrag() {
  if (kept) {
    change({ document: kept });
  }
}

/**
 * Undone against what is there now rather than put back whole, so what an agent changed since the step stays as it is.
 */
export function undo() {
  const current = video.get();
  const step = current?.undo.at(-1);
  if (!current || !kept || !step || !mayChange()) {
    return;
  }
  kept = merge(step.after, step.before, kept);
  lastEdit = null;
  change({
    document: kept,
    undo: current.undo.slice(0, -1),
    redo: [...current.redo, step],
    saving: true,
  });
  queueSave();
}

export function redo() {
  const current = video.get();
  const step = current?.redo.at(-1);
  if (!current || !kept || !step || !mayChange()) {
    return;
  }
  kept = merge(step.before, step.after, kept);
  lastEdit = null;
  change({
    document: kept,
    undo: [...current.undo, step],
    redo: current.redo.slice(0, -1),
    saving: true,
  });
  queueSave();
}

/**
 * Make a change on disk that the document follows, such as a file's move, and take that in. It is no step to undo, which
 * would leave the document with a path that is no longer there.
 */
export async function followed(make: () => Promise<unknown>): Promise<void> {
  await flushVideo();
  following += 1;
  try {
    await make();
    await rereadVideo();
  } finally {
    following -= 1;
  }
}

/** Have the server make a change to the open video's document, and take that in as the step `label` to undo. */
export async function made(
  label: string,
  make: (id: string) => Promise<unknown>,
): Promise<void> {
  const id = video.get()?.id;
  if (!id || !mayChange()) {
    return;
  }
  await flushVideo();
  making = label;
  try {
    await make(id);
    await rereadVideo();
  } catch (cause) {
    if (video.get()?.id === id) {
      change({ error: describe(cause) });
    }
  } finally {
    making = null;
  }
}

/** Read the document again, as after something outside the app changed the file. */
export async function rereadVideo(): Promise<void> {
  const current = video.get();
  if (!current) {
    return;
  }
  const at = place;
  await flushVideo();
  try {
    const { video: read } = await callTool("open_video", { video: current.id });
    if (at !== place || !server || read.revision === revision) {
      return;
    }
    const known = server;
    server = read.document;
    revision = read.revision;
    takeIn(known, read.document);
    change({ problems: read.problems });
  } catch (cause) {
    if (at === place) {
      change({
        error: `The video changed outside the app and couldn't be read. ${describe(cause)}`,
      });
    }
  }
}

/** Replace the open document with what the server now holds, clearing undo history, as after restoring or discarding. */
export async function replaceVideo(): Promise<void> {
  const current = video.get();
  if (!current) {
    return;
  }
  const at = place;
  clearTimeout(timer);
  const { video: read } = await callTool("open_video", { video: current.id });
  if (at !== place) {
    return;
  }
  kept = read.document;
  server = read.document;
  revision = read.revision;
  lastEdit = null;
  change({
    document: read.document,
    problems: read.problems,
    undo: [],
    redo: [],
    saving: false,
    error: null,
  });
}

onChanged("document", async (seen) => {
  if (seen !== revision) {
    await rereadVideo();
  }
});

// A change made just before the page goes away is saved now rather than lost with the timer.
window.addEventListener("pagehide", () => {
  const current = video.get();
  if (current && kept && server && kept !== server) {
    saveOnLeave("save_video", {
      video: current.id,
      document: kept,
      base: server,
    });
  }
});

/** The document as it shows; for a component inside an open video. */
export function useDocument(): VideoDocument {
  return useStore(video, (open) => open!.document);
}

export function useOpenedVideo(): OpenedVideo {
  return useStore(video)!;
}
