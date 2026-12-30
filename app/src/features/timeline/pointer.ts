import {
  isDragging,
  release,
  scrollTo,
  setDragging,
  view,
} from "@/features/timeline/state";
import { hasControl } from "@/lib/keys";

// How far the pointer moves with the button down before it is dragging rather than clicking.
const SLACK = 4;
// How near an edge of the timeline the pointer scrolls it, and how fast at the edge itself, in pixels a second.
const SCROLL_ZONE = 50;
const SCROLL_MOST = 1200;
// Longer than this since the last time, it was not scrolling in between.
const SCROLL_PAUSE_MS = 60;

/** Where the pointer is, and the keys that are held with it. */
export type At = {
  /** Seconds from the start of the video, before it as well. */
  time: number;
  /** Pixels from the top of the rows. */
  y: number;
  clientX: number;
  clientY: number;
  ctrl: boolean;
  shift: boolean;
  alt: boolean;
};

/** A drag that is under way. */
export type Drag = {
  /** Called with where the pointer is each time that, the view, or a held key changes. */
  move: (at: At) => void;
  /** Keep what it did. */
  drop: (at: At) => void;
  /** Leave everything as it was. */
  cancel: () => void;
  /** Whether it is about what is in view, so the view stays however near an edge the pointer goes. */
  isStill?: boolean;
};

type Keys = Pick<
  PointerEvent,
  "clientX" | "clientY" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey"
>;

/** The parts of the page that pointers are measured against. */
type Surface = {
  /** What holds the pointer during a drag, and shows its cursor. */
  root: HTMLElement;
  /** What scrolls up and down, with the headers and the lanes in it. */
  scroller: HTMLElement;
  /** As large as every row together; its left edge is where the view starts. */
  lanes: HTMLElement;
};

let surface: Surface | null = null;

export function attachSurface(next: Surface | null) {
  surface = next;
}

export const surfaceNow = () => surface;

export function atOf(event: Keys): At {
  const { scale, from } = view.get();
  const box = surface?.lanes.getBoundingClientRect();
  return {
    time: from + (event.clientX - (box?.left ?? 0)) / scale,
    y: event.clientY - (box?.top ?? 0),
    clientX: event.clientX,
    clientY: event.clientY,
    ctrl: hasControl(event),
    shift: event.shiftKey,
    alt: event.altKey,
  };
}

/** How far to scroll for a pointer at `point` between two edges: more the nearer, and beyond, an edge it is. */
function pull(point: number, least: number, most: number): number {
  const zone = Math.min(SCROLL_ZONE, (most - least) / 4);
  const over =
    point < least + zone
      ? (point - least - zone) / zone
      : point > most - zone
        ? (point - most + zone) / zone
        : 0;
  const amount = Math.max(-1, Math.min(1, over));
  // Slow well into the zone, so it can be held there to go a little further.
  return amount * Math.abs(amount) * SCROLL_MOST;
}

let scrolledAt = 0;

/** Scroll toward where the pointer is held, when that is near an edge. */
export function scrollToward(
  { clientX, clientY }: Pick<At, "clientX" | "clientY">,
  isUpright = true,
) {
  if (!surface) {
    return;
  }
  const now = performance.now();
  const seconds = Math.min(SCROLL_PAUSE_MS, now - scrolledAt) / 1000;
  scrolledAt = now;
  const { scroller, lanes } = surface;
  const { left, right } = lanes.getBoundingClientRect();
  const across = pull(clientX, left, right);
  if (across !== 0) {
    const { from, scale } = view.get();
    scrollTo(from + (across * seconds) / scale);
  }
  const { top, bottom } = scroller.getBoundingClientRect();
  const down = pull(clientY, top, bottom);
  if (isUpright && down !== 0) {
    scroller.scrollTop += (down * seconds) / 2;
  }
}

/**
 * Follow the pointer from a press until it is let go. `begin` is called once it has moved enough to be a drag, and
 * `click` when it is let go before that. Escape, and a pointer that is lost, leave everything as it was.
 */
export function follow(
  press: PointerEvent,
  {
    begin,
    click,
    atOnce = false,
    upright = true,
  }: {
    begin: (from: At) => Drag | null;
    click?: (at: At) => void;
    /** Whether it is a drag from the press on. */
    atOnce?: boolean;
    /** Whether it scrolls up and down as well as along. */
    upright?: boolean;
  },
) {
  const root = surface?.root;
  if (!root || isDragging() || press.button !== 0) {
    return;
  }
  const from = atOf(press);
  let last = from;
  let drag: Drag | null = null;
  let begun = false;
  let dirty = false;
  let frame = 0;
  let seen = view.get();

  const start = () => {
    begun = true;
    drag = begin(from);
    if (!drag) {
      return;
    }
    setDragging(true);
    if (root.isConnected) {
      root.setPointerCapture(press.pointerId);
    }
    dirty = true;
    frame = requestAnimationFrame(tick);
  };

  // Once a frame however often the pointer reports, and while it is still at an edge that scrolls.
  const tick = () => {
    if (!drag?.isStill) {
      scrollToward(last, upright);
    }
    if (dirty || view.get() !== seen) {
      settle();
    }
    frame = requestAnimationFrame(tick);
  };

  const settle = () => {
    dirty = false;
    seen = view.get();
    last = atOf({
      clientX: last.clientX,
      clientY: last.clientY,
      ctrlKey: last.ctrl,
      metaKey: last.ctrl,
      shiftKey: last.shift,
      altKey: last.alt,
    });
    drag?.move(last);
  };

  const end = () => {
    cancelAnimationFrame(frame);
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", cancel);
    root.removeEventListener("lostpointercapture", cancel);
    window.removeEventListener("keydown", key, true);
    window.removeEventListener("keyup", key, true);
    const ended = drag;
    drag = null;
    if (ended) {
      setDragging(false);
      if (root.hasPointerCapture(press.pointerId)) {
        root.releasePointerCapture(press.pointerId);
      }
    }
    return ended;
  };

  const cancel = () => {
    const ended = end();
    if (ended) {
      ended.cancel();
      release();
    }
  };

  const move = (event: PointerEvent) => {
    if (event.pointerId !== press.pointerId) {
      return;
    }
    // The button was let go where the page did not hear of it.
    if ((event.buttons & 1) === 0) {
      cancel();
      return;
    }
    last = atOf(event);
    if (
      !begun &&
      Math.hypot(
        event.clientX - press.clientX,
        event.clientY - press.clientY,
      ) >= SLACK
    ) {
      start();
    }
    dirty = true;
  };

  const up = (event: PointerEvent) => {
    if (event.pointerId !== press.pointerId) {
      return;
    }
    last = atOf(event);
    if (drag) {
      settle();
    }
    const ended = end();
    if (ended) {
      ended.drop(last);
      release();
    } else if (!begun) {
      click?.(last);
    }
  };

  const key = (event: KeyboardEvent) => {
    last = {
      ...last,
      ctrl: hasControl(event),
      shift: event.shiftKey,
      alt: event.altKey,
    };
    dirty = true;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      cancel();
      return;
    }
    // Alt alone goes to the browser's own menu, and any other command would change what is being dragged.
    if (begun && event.key.toLowerCase() !== "s") {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", cancel);
  root.addEventListener("lostpointercapture", cancel);
  window.addEventListener("keydown", key, true);
  window.addEventListener("keyup", key, true);
  if (atOnce) {
    start();
  }
}
