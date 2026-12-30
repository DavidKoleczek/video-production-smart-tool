import type { Clip, Sequence, VideoDocument } from "@/connection/api";
import { assetsNow } from "@/features/assets/assets";
import { cutsOf, type Cut } from "@/features/editor/changes";
import { onZoom } from "@/features/editor/commands";
import { editor, playhead, setView } from "@/features/editor/editor";
import { sought, stage } from "@/features/stage/stage";
import { layoutOf, isSameLayout, type Layout } from "@/features/timeline/rows";
import {
  fitScale,
  heldFrom,
  PAGE_MARGIN,
  pageTo,
  scaleLimits,
  scaleOf,
  zoomedAt,
  type Extent,
} from "@/features/timeline/zooming";
import type { Hit } from "@/features/timeline/zones";
import { versionsStore } from "@/features/versions/versions";
import { video } from "@/features/video/video";
import { createStore } from "@/lib/store";
import type { Kind } from "@/timeline/edits";
import { DEEPEST, fileKind } from "@/timeline/evaluate";
import { lengthOf } from "@/timeline/time";

const NOTHING: Sequence = {
  name: null,
  tracks: [],
  clips: {},
  transitions: {},
  markers: {},
};

/** What the timeline shows: the open video, or while versions are compared the one of the two that is on. */
export type Shown = {
  document: VideoDocument | null;
  /** The id of the sequence. */
  id: string;
  sequence: Sequence;
  fps: number;
  /** Whether it is the version that the video is compared with, which can be looked at and not changed. */
  readOnly: boolean;
  /** The other of the two being compared; null when none are. */
  other: { document: VideoDocument; sequence: Sequence } | null;
};

function shownNow(): Shown {
  const open = video.get()?.document ?? null;
  const { comparing } = versionsStore.get();
  const isVersion = comparing?.showing === "version";
  const document = isVersion ? comparing.document : open;
  const other = comparing ? (isVersion ? open : comparing.document) : null;
  const wanted = editor.get().sequence;
  const id =
    document && !(wanted in document.sequences) ? document.main : wanted;
  return {
    document,
    id,
    sequence: document?.sequences[id] ?? NOTHING,
    fps: document?.fps ?? 30,
    readOnly: isVersion,
    other: other && {
      document: other,
      sequence: other.sequences[id] ?? NOTHING,
    },
  };
}

export const shown = createStore<Shown>(shownNow());
export const layout = createStore<Layout>(layoutOf(NOTHING));

/** The part of the video in view: its width in pixels, how many of them a second is, and the second at its left. */
export type View = { width: number; scale: number; from: number };

export const view = createStore<View>({ width: 0, scale: 1, from: 0 });
/** The stretch of time that is drawn, which is wider than the view and changes in steps as it scrolls. */
export const drawn = createStore({ from: 0, to: 0 });
/** What is under the pointer while nothing is dragged; null when it is elsewhere. */
export const hover = createStore<{
  hit: Hit;
  time: number;
  y: number;
  shift: boolean;
} | null>(null);
/** Where the pointer is on the ruler, in seconds. */
export const rulerHover = createStore<number | null>(null);

/** Something held over the timeline, following the pointer. */
export type Ghost = {
  id: string;
  clip: Clip;
  top: number;
  height: number;
  /** Whether it goes up and down as well; what is of the other kind than the clip that is held stays on its row. */
  isFree: boolean;
};

/** Something that has a place on the timeline and is not a clip yet. */
export type Placed = {
  id: string;
  track: string;
  kind: Kind;
  start: number;
  duration: number;
  name: string;
};

/** What the timeline shows of a drag that is under way. */
export type Feedback = {
  /** The clips shown as the places they will land in, while their ghosts follow the pointer. */
  landing: ReadonlySet<string>;
  ghosts: Ghost[];
  /** How far the ghosts are from where they were picked up. */
  by: { seconds: number; y: number };
  /** Clips from outside the timeline, shown where they would be. */
  arriving: ReadonlySet<string>;
  /** Files of the computer's, held where they would be put. */
  files: Placed[];
  /** The moment that what is dragged was drawn to. */
  snapped: number | null;
  /** Where everything after makes room. */
  insert: number | null;
  /** Words at the pointer, in pixels of the page. */
  bubble: { text: string; more?: string; x: number; y: number } | null;
  marquee: { from: number; to: number; top: number; bottom: number } | null;
  /** The clip being trimmed or slipped, whose unused source shows beyond it. */
  beyond: { id: string; start: boolean; end: boolean } | null;
  /** An edge being dragged, and whether it is as far as it goes. */
  edge: { at: number; clips: string[]; isStopped: boolean } | null;
  /** The clips an effect would go on. */
  onto: ReadonlySet<string>;
  /** Every cut a transition can go on, and the one it would. */
  cuts: Cut[];
  cut: Cut | null;
  /** The header being dragged, and where it would go. */
  track: { id: string; line: number } | null;
};

const NONE: ReadonlySet<string> = new Set();
export const QUIET: Feedback = {
  landing: NONE,
  ghosts: [],
  by: { seconds: 0, y: 0 },
  arriving: NONE,
  files: [],
  snapped: null,
  insert: null,
  bubble: null,
  marquee: null,
  beyond: null,
  edge: null,
  onto: NONE,
  cuts: [],
  cut: null,
  track: null,
};
export const feedback = createStore<Feedback>(QUIET);

export const show = (next: Partial<Feedback>) =>
  feedback.set((current) => ({ ...current, ...next }));

/** Files being copied into the video, shown where they were dropped until their clips are there. */
export const pending = createStore<Placed[]>([]);

let dragging = false;

/** Whether the pointer holds something, or takes the playhead along. */
export const isDragging = () => dragging;
export function setDragging(is: boolean) {
  dragging = is;
}

// While something is dragged, the rows and the scale stay as they were, or both would move under the pointer.
let held = false;

export function extentNow(): Extent {
  const { sequence, fps } = shown.get();
  return { width: view.get().width, length: lengthOf(sequence), fps };
}

function lookAgain() {
  const { zoom, scroll } = editor.get();
  const before = view.get();
  const extent = extentNow();
  const { least, most } = scaleLimits(extent);
  const scale =
    zoom !== null
      ? Math.min(most, Math.max(held ? 0 : least, zoom))
      : held
        ? before.scale
        : fitScale(extent);
  const from =
    zoom === null
      ? 0
      : held
        ? Math.max(0, scroll)
        : heldFrom(scroll, scale, extent);
  if (scale !== before.scale || from !== before.from) {
    view.set({ ...before, scale, from });
  }
  drawAround();
}

function drawAround() {
  const { width, scale, from } = view.get();
  const page = width / scale;
  const step = page / 2;
  const first = step > 0 ? Math.floor(from / step) * step : 0;
  const next = {
    from: Math.max(0, first - step / 2),
    to: first + page + step,
  };
  const { from: start, to: end } = drawn.get();
  if (next.from !== start || next.to !== end) {
    drawn.set(next);
  }
}

function layAgain() {
  if (!held) {
    const next = layoutOf(shown.get().sequence);
    if (!isSameLayout(next, layout.get())) {
      layout.set(next);
    }
  }
}

function readAgain() {
  const next = shownNow();
  const before = shown.get();
  if (
    next.document !== before.document ||
    next.id !== before.id ||
    next.readOnly !== before.readOnly ||
    next.other?.document !== before.other?.document
  ) {
    shown.set(next);
    layAgain();
  }
  lookAgain();
}

video.subscribe(readAgain);
versionsStore.subscribe(readAgain);
editor.subscribe(readAgain);

export function setWidth(width: number) {
  if (width !== view.get().width) {
    view.set((current) => ({ ...current, width }));
    lookAgain();
  }
}

/** Keep the rows and the scale as they are until `release`. */
export function holdStill() {
  held = true;
}

export function release() {
  held = false;
  readAgain();
  layAgain();
}

/** Have the zoom stay as it is rather than fit, as once a person works on the timeline by hand. */
export function pinZoom() {
  if (editor.get().zoom === null) {
    const { scale, from } = view.get();
    setView({ zoom: scale, scroll: from });
  }
}

export function scrollTo(from: number) {
  const { scale, from: before } = view.get();
  const next = held ? Math.max(0, from) : heldFrom(from, scale, extentNow());
  if (next !== before) {
    setView({ zoom: scale, scroll: next });
  }
}

/** Zoom by `factor` around `anchor`, in pixels from the left edge. */
export function zoomBy(factor: number, anchor?: number) {
  const now = view.get();
  const { scale, from } = zoomedAt(
    now,
    anchor ?? restingAnchor(),
    factor,
    extentNow(),
  );
  setView({ zoom: scale, scroll: from });
}

/** Where zooming holds on to without a pointer: the playhead when it is in view, or the middle. */
function restingAnchor(): number {
  const { width, scale, from } = view.get();
  const x = (playhead.get() - from) * scale;
  return x >= 0 && x <= width ? x : width / 2;
}

export function slideZoom(slider: number) {
  zoomBy(scaleOf(slider, extentNow()) / view.get().scale);
}

onZoom((factor) => zoomBy(factor));

/** Whether a clip can be heard, so it has a volume and fades. */
export function hasSound(clip: Clip, depth = 0): boolean {
  const { content } = clip;
  if (content.type === "generated") {
    return false;
  }
  if (content.type === "sequence") {
    const nested = shown.get().document?.sequences[content.sequence];
    return (
      depth < DEEPEST &&
      Object.values(nested?.clips ?? {}).some((each) =>
        hasSound(each, depth + 1),
      )
    );
  }
  const asset = assetsNow().get(content.asset);
  return asset?.has_audio ?? fileKind(content.asset) === "audio";
}

/** The moments on the timeline that components say matter. */
export function cueTimes(sequence: Sequence): number[] {
  return stage
    .get()
    .cues.flatMap(({ clip, at }) =>
      clip in sequence.clips ? sequence.clips[clip].start + at : [],
    );
}

export const cutsNow = () => cutsOf(shown.get().sequence, shown.get().fps);

// Set when playing starts and taken off when the person scrolls away, so the view does not pull them back.
let isFollowing = false;
let wasPlaying = false;

stage.subscribe(() => {
  const { playing } = stage.get();
  if (playing !== wasPlaying) {
    wasPlaying = playing;
    isFollowing = playing;
    if (playing) {
      keepInView();
    }
  }
});

export function stopFollowing() {
  isFollowing = false;
}

/** Turn the page when the playhead leaves it, or as it plays is about to. */
function keepInView() {
  const now = view.get();
  if (dragging || now.width === 0 || (wasPlaying && !isFollowing)) {
    return;
  }
  const ahead = wasPlaying ? PAGE_MARGIN : 0;
  const to = pageTo(playhead.get(), now, now.width, ahead);
  if (to !== null && editor.get().zoom !== null) {
    scrollTo(to);
  }
}

playhead.subscribe(keepInView);
sought.subscribe(keepInView);
