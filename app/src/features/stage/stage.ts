import type { Asset, Component, VideoDocument } from "@/connection/api";
import { assetsStore } from "@/features/assets/assets";
import { componentsStore } from "@/features/library/components";
import {
  editor,
  playhead,
  sequenceNow,
  setCut,
  showVideoAgain,
} from "@/features/editor/editor";
import type { Cut } from "@/features/plan/types";
import { versionsStore } from "@/features/versions/versions";
import { opening, video } from "@/features/video/video";
import { createStore } from "@/lib/store";
import type {
  Box,
  Cue,
  FromStage,
  StageProblem,
  ToStage,
} from "@/stage/protocol";
import { frameAt, frameLength, lengthOf, onFrame } from "@/timeline/time";

type Stage = {
  ready: boolean;
  loading: boolean;
  playing: boolean;
  /** 1 is normal; below 0 is backward. */
  rate: number;
  /** Where each clip on screen is, from the bottom to the top, as of what was drawn last. */
  boxes: { clip: string; box: Box }[];
  problems: StageProblem[];
  cues: Cue[];
  /** Whether it stopped answering, as when a component never comes to an end. */
  stuck: boolean;
};

const START: Stage = {
  ready: false,
  loading: false,
  playing: false,
  rate: 1,
  boxes: [],
  problems: [],
  cues: [],
  stuck: false,
};

export const stage = createStore<Stage>(START);
/** The loudest of the last moment played, on the left and the right. */
export const levels = createStore({ left: 0, right: 0 });
export const volume = createStore(1);
/** How fast the person has the video and its files play, which is no part of them. */
export const speed = createStore(1);

const FASTEST = 8;
const ASK_EVERY_MS = 2000;
// A long file or a heavy scene can hold it up for a while without anything being wrong.
const STUCK_AFTER_MS = 6000;

/** Counts the times the stage was opened again, for its frame to be made anew with. */
export const openings = createStore(0);

let target: { frame: HTMLIFrameElement; origin: string } | null = null;
let onKey: (press: Extract<FromStage, { type: "key" }>) => void = () => {};
let showing: number | null = null;
// The moment shown in place of the playhead's, as while an edge is dragged.
let peeking: number | null = null;
let pendingPlay: Extract<ToStage, { type: "play" }> | null = null;
let lastShown: {
  document: VideoDocument;
  sequence: string;
  components: ReadonlyMap<string, Component>;
  files: string;
  code: string;
  assets: ReadonlyMap<string, Asset>;
} | null = null;

const change = (next: Partial<Stage>) =>
  stage.set((current) => ({ ...current, ...next }));

function send(message: ToStage) {
  target?.frame.contentWindow?.postMessage(message, target.origin);
}

/** Draw in `frame`, whose page is at `url`. Returns what lets go of it. */
export function attachStage(frame: HTMLIFrameElement, url: string): () => void {
  target = { frame, origin: new URL(url).origin };
  const listen = (event: MessageEvent<FromStage>) => {
    if (
      event.source === frame.contentWindow &&
      event.origin === target?.origin
    ) {
      take(event.data);
    }
  };
  window.addEventListener("message", listen);
  answered = Date.now();
  const asking = setInterval(ask, ASK_EVERY_MS);
  return () => {
    clearInterval(asking);
    window.removeEventListener("message", listen);
    target = null;
    lastShown = null;
    pendingPlay = null;
    stage.set(START);
  };
}

let answered = 0;

function ask() {
  // The browser slows both pages down while nobody sees them, so silence then means nothing.
  if (!stage.get().ready || document.visibilityState === "hidden") {
    answered = Date.now();
    return;
  }
  if (Date.now() - answered > STUCK_AFTER_MS && !stage.get().stuck) {
    change({ stuck: true, playing: false, rate: 1 });
  }
  send({ type: "there" });
}

/** Open the stage again, as after it got stuck. */
export const reopenStage = () => openings.set((count) => count + 1);

function take(message: FromStage) {
  answered = Date.now();
  if (stage.get().stuck) {
    change({ stuck: false });
  }
  switch (message.type) {
    case "ready":
      lastShown = null;
      change({ ready: true });
      showNow();
      send({ type: "volume", volume: volume.get() });
      if (!pendingPlay) {
        send({ type: "seek", time: playhead.get() });
      }
      break;
    case "time":
      // One sent before a pause may come after it.
      if (stage.get().playing) {
        playhead.set(message.time);
        if (!message.playing) {
          change({ playing: false, rate: 1 });
          levels.set({ left: 0, right: 0 });
        }
      }
      break;
    case "drawn":
      change({ boxes: message.boxes });
      break;
    case "problems":
      change({ problems: message.problems });
      break;
    case "cues":
      change({ cues: message.cues });
      break;
    case "levels":
      levels.set({ left: message.left, right: message.right });
      break;
    case "loading":
      change({ loading: message.loading });
      break;
    case "key":
      onKey(message);
      break;
  }
}

/** Have keys pressed while the stage has the focus go to `listener`, as those pressed in the app do. */
export function onStageKey(listener: typeof onKey) {
  onKey = listener;
}

function showNow() {
  showing = null;
  const open = video.get();
  const { comparing } = versionsStore.get();
  if (!open || !stage.get().ready) {
    return;
  }
  const { components, code } = componentsStore.get();
  // Before the library is read, every title would show as missing for a moment.
  if (components.size === 0) {
    return;
  }
  const document =
    comparing?.showing === "version" ? comparing.document : open.document;
  const { sequence } = editor.get();
  const shownSequence =
    sequence in document.sequences ? sequence : document.main;
  const { assets } = assetsStore.get();
  if (
    lastShown &&
    lastShown.document === document &&
    lastShown.sequence === shownSequence &&
    lastShown.components === components &&
    lastShown.files === open.files &&
    lastShown.code === code &&
    lastShown.assets === assets
  ) {
    return;
  }
  lastShown = {
    document,
    sequence: shownSequence,
    components,
    files: open.files,
    code,
    assets,
  };
  send({
    type: "show",
    document,
    sequence: shownSequence,
    components: [...components.values()],
    files: open.files,
    modified: Object.fromEntries(
      [...assets].map(([path, { modified }]) => [path, modified]),
    ),
    media: Object.fromEntries(
      [...assets].map(([path, { has_audio, duration, size_bytes }]) => [
        path,
        { hasAudio: has_audio, duration, sizeBytes: size_bytes },
      ]),
    ),
    code,
  });
  if (pendingPlay) {
    const queued = pendingPlay;
    pendingPlay = null;
    send(queued);
  }
}

/** Send what there is to draw, once a frame however often it changes. */
function show() {
  showing ??= requestAnimationFrame(showNow);
}

video.subscribe(show);
componentsStore.subscribe(show);
assetsStore.subscribe(show);
versionsStore.subscribe(show);
let sequence = editor.get().sequence;
editor.subscribe(() => {
  if (editor.get().sequence !== sequence) {
    sequence = editor.get().sequence;
    pause();
    show();
    send({ type: "seek", time: playhead.get() });
  }
});

// The one that is open shows until another is read, but plays no more once that is asked for.
opening.subscribe(() => {
  if (opening.get().id !== video.get()?.id) {
    pause();
  }
});

const fpsNow = () => video.get()?.document.fps ?? 30;

/** How long what is on the timeline plays. */
export const lengthNow = () => lengthOf(sequenceNow() ?? undefined);

/** The frame nearest `time` of those that play. */
function bounded(time: number): number {
  const { cut } = editor.get();
  const fps = fpsNow();
  const at = onFrame(Math.max(0, time), fps);
  return cut
    ? Math.max(cut.from, Math.min(at, onFrame(cut.to - frameLength(fps), fps)))
    : at;
}

function start(from: number, rate: number) {
  const { range, loop, cut } = editor.get();
  const span = {
    from: cut?.from ?? range.from ?? 0,
    to: cut?.to ?? range.to ?? lengthNow(),
  };
  const loops = loop && rate > 0 && span.to > span.from;
  const inside = from >= span.from && from < span.to;
  const at = loops && !inside ? span.from : from;
  const message: Extract<ToStage, { type: "play" }> = {
    type: "play",
    from: at,
    rate,
    until: cut && (rate > 0 ? cut.to : cut.from),
    loop: loops ? span : null,
  };
  showVideoAgain();
  playhead.set(at);
  change({ playing: true, rate });
  if (stage.get().ready && lastShown !== null) {
    pendingPlay = null;
    send(message);
  } else {
    pendingPlay = message;
  }
}

/** Play from the playhead, or from the start when it is at the end. */
export function play(rate = speed.get()) {
  const { from, to } = editor.get().cut ?? { from: 0, to: lengthNow() };
  if (to === 0) {
    return;
  }
  const fps = fpsNow();
  const at = playhead.get();
  const isEnd = frameAt(at, fps) >= frameAt(to, fps) - 1;
  start(rate > 0 && isEnd ? from : at, rate);
}

/** Have only `cut` play, or all of the video again when it is null. What plays goes on. */
export function limitTo(cut: Cut | null) {
  if (cut === editor.get().cut) {
    return;
  }
  setCut(cut);
  const { playing, rate } = stage.get();
  const at = bounded(playhead.get());
  if (playing) {
    start(at, rate);
  } else if (at !== playhead.get()) {
    playhead.set(at);
    send({ type: "seek", time: at });
  }
}

export function pause() {
  pendingPlay = null;
  if (stage.get().playing) {
    send({ type: "pause" });
    change({ playing: false, rate: 1 });
    levels.set({ left: 0, right: 0 });
    seek(playhead.get());
  }
}

export function togglePlaying() {
  if (stage.get().playing) {
    pause();
  } else {
    play();
  }
}

/** Play faster each time it is asked for the same way, or turn around at the speed that is set, as J and L do. */
export function shuttle(way: 1 | -1) {
  const { playing, rate } = stage.get();
  const faster = playing && Math.sign(rate) === way;
  play(way * (faster ? Math.min(FASTEST, Math.abs(rate) * 2) : speed.get()));
}

/** Counts the times the playhead was put somewhere, which may be where it is, for what brings it into view. */
export const sought = createStore(0);

/**
 * Put the playhead at the frame nearest `time`, and go on playing from there when it plays. Going outside the cut that
 * plays has all of the video play again.
 */
export function seek(time: number) {
  const at = onFrame(Math.max(0, time), fpsNow());
  const { cut } = editor.get();
  if (cut && (at < cut.from || at >= cut.to)) {
    setCut(null);
  }
  peeking = null;
  if (editor.get().source !== null) {
    showVideoAgain();
  }
  if (stage.get().playing) {
    start(Math.min(at, lengthNow()), stage.get().rate);
    return;
  }
  pendingPlay = null;
  playhead.set(at);
  sought.set((count) => count + 1);
  send({ type: "seek", time: at });
}

/** Put the playhead at `time`, or as near to it as the cut that plays goes. */
export const seekInside = (time: number) => seek(bounded(time));

/** Move the playhead by `frames`, stopping first. */
export function step(frames: number) {
  pause();
  seekInside(playhead.get() + frames * frameLength(fpsNow()));
}

/** Draw `time` while the playhead stays where it is; null to draw the playhead's again. */
export function peek(time: number | null) {
  if (stage.get().playing || time === peeking) {
    return;
  }
  peeking = time;
  send({ type: "seek", time: time ?? playhead.get() });
}

/** Play at `next` from now on, also what plays now. */
export function setSpeed(next: number) {
  speed.set(next);
  const { playing, rate } = stage.get();
  if (playing && rate !== next) {
    start(playhead.get(), next);
  }
}

export function setVolume(next: number) {
  volume.set(next);
  send({ type: "volume", volume: next });
}
