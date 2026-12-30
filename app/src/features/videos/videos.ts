import { callTool, type VideoSummary } from "@/connection/api";
import { describe } from "@/connection/errors";
import { bring } from "@/features/assets/browse";
import { importAssets } from "@/features/assets/organize";
import { TOP } from "@/features/assets/tree";
import { loadModels } from "@/features/chat/agents";
import { sendWritten } from "@/features/chat/chats";
import { openPane } from "@/features/editor/ui";
import { changeDraft } from "@/features/feedback/draft";
import { composeInitialPrompt } from "@/features/plan/plan";
import { rememberMode } from "@/features/plan/store";
import type { WorkspaceMode } from "@/features/plan/types";
import { nextTo, startOf } from "@/features/videos/listing";
import { droppedOf, pathsOf, type NewFile } from "@/features/videos/incoming";
import { goToStart, goToVideo } from "@/features/videos/route";
import {
  closeVideo,
  edit,
  flushVideo,
  opening,
  openVideo,
  video,
} from "@/features/video/video";
import { createStore, useStore } from "@/lib/store";

type State = {
  /** Null until read. */
  videos: VideoSummary[] | null;
  /** The one the person had open last. */
  last: string | null;
  /** The one a copy is being made of. */
  copying: string | null;
  error: string | null;
};

const EMPTY: State = { videos: null, last: null, copying: null, error: null };
const store = createStore<State>(EMPTY);
/** The video the person is asked about deleting. */
export const deleting = createStore<VideoSummary | null>(null);
// Counts the workspaces shown, so what is read of the last one is dropped.
let place = 0;

const change = (next: Partial<State>) =>
  store.set((current) => ({ ...current, ...next }));

/** Read the workspace's videos again. */
export async function loadVideos(): Promise<void> {
  const at = place;
  try {
    const { videos, last } = await callTool("list_videos", {});
    if (at === place) {
      change({ videos, last, error: null });
    }
  } catch (cause) {
    if (at === place) {
      change({ error: describe(cause) });
    }
  }
}

/** Forget them, for a workspace shown next, which has its own. */
export function forgetVideos() {
  place += 1;
  store.set(EMPTY);
}

/** Read the videos, and go to the one the app opens on when there is any. */
export async function findStart(): Promise<void> {
  const at = place;
  await loadVideos();
  const { videos, last } = store.get();
  const start = videos && startOf({ videos, last });
  if (at === place && start) {
    goToVideo(start, true);
  }
}

export type NewVideo = {
  title: string;
  width: number;
  height: number;
  fps: number;
  prompt: string;
  /** Freeform target length text; appended directly to the user's prompt. */
  length: string;
  withPlan: boolean;
  startMode: WorkspaceMode;
  files: NewFile[];
};

/** Make a video, open it in the chosen mode, and send any initial prompt to an agent. */
export async function createVideo(wanted: NewVideo): Promise<void> {
  const { title, width, height, fps, withPlan, startMode, files } = wanted;
  const { id } = await callTool("create_video", {
    title,
    width,
    height,
    fps,
    plan: withPlan,
  });
  // Length is freeform text that is appended to the user's prompt rather than parsed into structured fields.
  const request = composeInitialPrompt(wanted.prompt, wanted.length);
  rememberMode(id, startMode);
  if (request || startMode !== "timeline") {
    openPane("chat");
  }
  if (window.innerWidth >= 1000) {
    openPane("files");
  }
  await openVideo(id);
  if (video.get()?.id !== id) {
    return;
  }
  goToVideo(id);
  void begin(id, request, files);
}

/** Bring in the files, and then send the request, whose agent finds them there. */
async function begin(id: string, request: string, files: NewFile[]) {
  if (!request && files.length === 0) {
    return;
  }
  if (request) {
    // It waits in the message, where it stays when the person leaves the video before the files are in.
    changeDraft({ text: request });
  }
  const paths = pathsOf(files);
  if (paths.length > 0) {
    await importAssets(paths);
  }
  const dropped = droppedOf(files);
  if (dropped.files.length > 0 && video.get()?.id === id) {
    await bring(dropped, TOP);
  }
  if (request && video.get()?.id === id) {
    await loadModels();
    if (video.get()?.id === id) {
      await sendWritten();
    }
  }
}

async function changing(make: () => Promise<unknown>): Promise<void> {
  const at = place;
  try {
    await make();
  } catch (cause) {
    if (at === place) {
      change({ error: describe(cause) });
    }
    return;
  }
  if (at === place) {
    await loadVideos();
  }
}

export const renameVideo = (id: string, title: string) =>
  changing(async () => {
    if (video.get()?.id === id) {
      edit("Rename video", (document) => ({ ...document, title }));
      await flushVideo();
      return;
    }
    const { document } = (await callTool("open_video", { video: id })).video;
    await callTool("save_video", {
      video: id,
      document: { ...document, title },
      base: document,
    });
  });

/** Copy a video; resolves with the id of the copy, or null when it could not be made. */
export async function duplicateVideo(id: string): Promise<string | null> {
  let copy: string | null = null;
  change({ copying: id });
  await changing(async () => {
    if (video.get()?.id === id) {
      await flushVideo();
    }
    copy = (await callTool("duplicate_video", { video: id })).id;
  });
  change({ copying: null });
  return copy;
}

/**
 * Put a video in the system's trash, where it can be taken back from. The one that is open is left first, so nothing is
 * read from its folder or written to it as it goes.
 */
export async function deleteVideo(id: string): Promise<void> {
  const next = nextTo(store.get().videos ?? [], id);
  const isOpen = opening.get().id === id;
  if (isOpen && next && (await openVideo(next))) {
    goToVideo(next, true);
  } else if (isOpen) {
    await flushVideo();
    closeVideo();
  }
  try {
    await callTool("delete_video", { video: id });
  } catch (cause) {
    if (opening.get().id === null) {
      void openVideo(id);
    }
    throw cause;
  }
  if (opening.get().id === null) {
    goToStart();
  }
  await loadVideos();
}

export const showVideo = (id: string) =>
  changing(() => callTool("show_video", { video: id }));

export const dismissVideosError = () => change({ error: null });

export function useVideos(): State {
  return useStore(store);
}
