import type { JsonValue, VideoDocument } from "../connection/api.gen.ts";
import type { Frame, Rect } from "./contract.ts";
import type { FrameSource, VideoPool } from "./frames.ts";
import type { Library } from "./library.ts";
import type { Problems } from "./problems.ts";

/** What everything drawn shares. */
export type Kit = {
  document: VideoDocument;
  library: Library;
  problems: Problems;
  videos: VideoPool;
  playing: boolean;
  /** Replaces `<video>` seeking for video clips when set, as during frame-by-frame export. */
  videoFrames?: (url: string, name: string, frame: number) => FrameSource;
};

/** The moment a component is told to draw. */
export function frameOf(
  { document, playing }: Kit,
  t: number,
  duration: number,
  params: Record<string, JsonValue>,
  box?: Rect | null,
): Frame {
  const { width, height } = document.canvas;
  return {
    t,
    duration,
    progress: duration > 0 ? Math.min(1, Math.max(0, t / duration)) : 0,
    params,
    width,
    height,
    fps: document.fps,
    playing,
    ...(box === undefined ? {} : { box }),
  };
}
