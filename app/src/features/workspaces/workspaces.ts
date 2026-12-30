import { useEffect } from "react";

import {
  callTool,
  onWorkspaceLost,
  showWorkspace,
  type AppWorkspaces,
} from "@/connection/api";
import { describe } from "@/connection/errors";
import { closeVideo, flushVideo } from "@/features/video/video";
import { goToStart } from "@/features/videos/route";
import { forgetVideos } from "@/features/videos/videos";
import { createStore, useStore } from "@/lib/store";

// How often the page asks for a workspace while it has none, so one opened from a session comes up.
const POLL_MS = 1000;

type State = {
  /** Null until read. */
  workspaces: AppWorkspaces | null;
  /** The workspace the page shows: the app's, null before one is picked or once its folder is gone. */
  shown: string | null;
  error: string | null;
  /** Whether a switch the person asked for is on its way. */
  switching: boolean;
};

const store = createStore<State>({
  workspaces: null,
  shown: null,
  error: null,
  switching: false,
});
// Switches go one at a time, so the workspace shown is the one the server answered the last with.
let switching: Promise<unknown> = Promise.resolve();
let pending = 0;

function set(next: Partial<Omit<State, "shown">>) {
  const current = store.get();
  const workspaces = next.workspaces ?? current.workspaces;
  const shown = workspaces?.current ?? null;
  if (shown !== current.shown) {
    // Before the workspace renders, so nothing of the last one shows in it.
    if (current.shown !== null) {
      closeVideo();
      forgetVideos();
      // The address names a video of the last one.
      goToStart();
    }
    showWorkspace(shown);
  }
  store.set({ ...current, ...next, shown });
}

/** Read the workspace the app shows, and those opened in it, again. */
export async function refreshWorkspaces(): Promise<void> {
  try {
    set({ workspaces: await callTool("read_app_workspaces", {}) });
  } catch (cause) {
    set({ error: `Could not read the workspaces. ${describe(cause)}` });
  }
}

// A call found the app on another workspace, as after a switch from another page or a session, or on one gone.
onWorkspaceLost(() => void refreshWorkspaces());

/** Switch the app to the workspace at `path`, after any switch already on its way; resolves with whether it did. */
export function openWorkspace(path: string): Promise<boolean> {
  pending += 1;
  set({ switching: true, error: null });
  const asking = switching
    // Each call names the workspace as it is sent, so what waits to be saved goes to the one it was made in.
    .then(flushVideo)
    .then((isSaved) => {
      if (!isSaved) {
        throw new Error("Your last change to this video isn't saved yet.");
      }
      return callTool("open_app_workspace", { path });
    })
    .then(
      (workspaces) => {
        pending -= 1;
        set({ workspaces, switching: pending > 0 });
        return true;
      },
      (cause: unknown) => {
        pending -= 1;
        set({ error: describe(cause), switching: pending > 0 });
        return false;
      },
    );
  switching = asking;
  return asking;
}

/**
 * Ask the person for a workspace in their folder dialog, and switch to it; resolves with whether it did. With `isNew`
 * the dialog is for a new one, whose folder they pick or make there.
 */
export async function chooseWorkspace(isNew = false): Promise<boolean> {
  set({ error: null });
  try {
    const { path } = await callTool("choose_app_workspace", { is_new: isNew });
    return path !== null && (await openWorkspace(path));
  } catch (cause) {
    set({ error: describe(cause) });
    return false;
  }
}

/** Drop the workspace at `path` from those offered, leaving its folder as it is. */
export async function forgetRecent(path: string): Promise<void> {
  try {
    set({
      workspaces: await callTool("forget_app_workspace", { path }),
      error: null,
    });
  } catch (cause) {
    set({ error: describe(cause) });
  }
}

/** The workspace the page shows, and those to switch to. */
export function useWorkspaces(): State {
  return useStore(store);
}

/** While `waiting`, read the workspaces again every second, so one opened from a session or another page comes up. */
export function useWorkspaceWait(waiting: boolean) {
  useEffect(() => {
    if (!waiting) {
      return;
    }
    const timer = setInterval(() => void refreshWorkspaces(), POLL_MS);
    return () => clearInterval(timer);
  }, [waiting]);
}
