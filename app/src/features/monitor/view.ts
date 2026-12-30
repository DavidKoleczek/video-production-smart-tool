import { createStore } from "@/lib/store";

/** How large the frame shows: as fits the monitor, or so many of the screen's pixels for each of the video's. */
export type Zoom = "fit" | 0.5 | 1;

type View = {
  zoom: Zoom;
  /** Whether what is safe to put words in is outlined. */
  safe: boolean;
  /** What a pixel of the video is on the page, in CSS pixels, as it shows now. */
  scale: number;
};

export const view = createStore<View>({
  zoom: "fit",
  safe: false,
  scale: 1,
});

export const changeView = (next: Partial<View>) =>
  view.set((current) => ({ ...current, ...next }));

/** Of each edge, what a television may cut off or a player cover, by the current broadcast standard. */
export const SAFE_INSET = 0.05;

/** Where the frame is in what scrolls under the monitor, and what a pixel of the video is there. */
export type FrameBox = {
  left: number;
  top: number;
  width: number;
  height: number;
  scale: number;
};

// Between letting go of a stage that is stuck and making another. Chrome has one process for both, and only ends it, with
// what holds it up, some time after the last of its frames is gone: 3 seconds apart is too soon, and 10 is not.
export const APART_MS = 10_000;
