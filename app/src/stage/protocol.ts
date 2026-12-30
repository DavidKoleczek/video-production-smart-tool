import type { Component, VideoDocument } from "../connection/api.gen.ts";

/** Known metadata for a video's asset so the stage avoids probing silent videos as sound. */
export type MediaInfo = {
  hasAudio: boolean;
  duration: number | null;
  sizeBytes: number;
};

/** What the app tells the stage. The stage is on an origin of its own, so the two only ever send each other these. */
export type ToStage =
  /** What to draw from now on, and where its files are. */
  | {
      type: "show";
      document: VideoDocument;
      /** The sequence on screen: the main one, or a nested one that was stepped into. */
      sequence: string;
      components: Component[];
      /** The URL the video's own files are under, with no slash at the end. */
      files: string;
      /** Changes when a component's code does, so it is loaded again. */
      code: string;
      /** When each of the video's files was last written, by its path, so one replaced since is read again. */
      modified?: Record<string, string>;
      /** Known audio/size/duration metadata per asset path. */
      media?: Record<string, MediaInfo>;
    }
  /** Draw one moment, and stay on it. */
  | { type: "seek"; time: number }
  | {
      type: "play";
      from: number;
      /** 1 is normal. Below 0 plays backward, which has no sound. */
      rate: number;
      /** Where it stops, on the last frame before it when it plays forward; the sequence's end when null. */
      until: number | null;
      loop: { from: number; to: number } | null;
      /** Leaves the sound out, so playing does not wait for it to start. */
      silent?: boolean;
    }
  | { type: "pause" }
  /** The person's own listening level, from 0 to 1, which is not part of the video. */
  | { type: "volume"; volume: number }
  /** Asks for a `here`, which does not come while a component keeps the page from doing anything else. */
  | { type: "there" };

/** Where something is drawn, in canvas pixels, before it is turned by `rotation` degrees around its center. */
export type Box = {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
};

export type StageProblem = {
  /** The clip or transition it is about, by its id. */
  id: string;
  message: string;
};

export type Cue = {
  /** The clip that declares it. */
  clip: string;
  id: string;
  label: string;
  /** Seconds from the clip's start. */
  at: number;
};

/** What the stage tells the app. */
export type FromStage =
  /** It can be sent a video. */
  | { type: "ready" }
  /** It is asked whether it is there, and is. */
  | { type: "here" }
  /** While it plays, once a frame; `playing` is false in the last one, at the end. */
  | { type: "time"; time: number; playing: boolean }
  /** After it drew a moment it was asked for: where each clip on screen is, from the bottom to the top. */
  | { type: "drawn"; time: number; boxes: { clip: string; box: Box }[] }
  /** Everything it cannot draw now, each time that changes. */
  | { type: "problems"; problems: StageProblem[] }
  | { type: "cues"; cues: Cue[] }
  /** While it plays: the loudest sample of the last moment, from 0 to 1 and above, on the left and the right. */
  | { type: "levels"; left: number; right: number }
  /** Whether something on screen is still loading. */
  | { type: "loading"; loading: boolean }
  /** A key pressed while the stage had the focus, for the app's shortcuts. */
  | {
      type: "key";
      key: string;
      code: string;
      ctrlKey: boolean;
      shiftKey: boolean;
      altKey: boolean;
      metaKey: boolean;
    };
