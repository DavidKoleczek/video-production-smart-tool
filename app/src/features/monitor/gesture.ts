import type { Boxes } from "@/features/monitor/direct";
import {
  boundsOf,
  centerOf,
  linesOf,
  near,
  ratioOf,
  snappedMove,
  STILL,
  turnOf,
  type Guides,
  type Place,
  type Point,
  type Shift,
} from "@/features/monitor/placing";
import { SAFE_INSET } from "@/features/monitor/view";
import type { Rect } from "@/stage/contract";
import type { Box } from "@/stage/protocol";

export type Way = "move" | "scale" | "turn" | "pan";

/** A press on the frame, from which each move of the pointer is worked out afresh. */
export type Gesture = {
  way: Way;
  /** Where it was pressed: on the page, and in the video's pixels. */
  page: Point;
  from: Point;
  /** How far the frame was scrolled, for a pan. */
  scroll: Point;
  /** Whether the pointer went far enough for it to be a drag. */
  begun: boolean;
  /** The clip that was pressed, and whether that press picked it. */
  hit: string | null;
  isNew: boolean;
  /** Where the clips it changes were, and the layout of the first of them. */
  boxes: Boxes;
  place: Place;
};

const SNAP_PIXELS = 6;
const SNAP_DEGREES = 2;
const SNAP_SCALE = 0.015;
const EVEN_DEGREES = 15;
const EVEN_SCALE = 0.05;

export const NO_GUIDES: Guides = { x: null, y: null };

function aroundAll(boxes: Box[]): Rect {
  const bounds = boxes.map(boundsOf);
  const x = Math.min(...bounds.map((each) => each.x));
  const y = Math.min(...bounds.map((each) => each.y));
  return {
    x,
    y,
    width: Math.max(...bounds.map((each) => each.x + each.width)) - x,
    height: Math.max(...bounds.map((each) => each.y + each.height)) - y,
  };
}

/** What a drag has done once the pointer is `at`, in the video's pixels. `even` is with Shift held. */
export function shiftOf(
  { way, from, boxes, place }: Gesture,
  at: Point,
  around: {
    canvas: { width: number; height: number };
    /** The clips beside those that are dragged. */
    others: Box[];
    /** What a pixel of the video is on the page. */
    scale: number;
    snaps: boolean;
    even: boolean;
  },
): { shift: Shift; guides: Guides } {
  const { canvas, others, scale, snaps, even } = around;
  const dragged = [...boxes.values()];
  if (way === "move") {
    const by = { x: at.x - from.x, y: at.y - from.y };
    const axis = !even ? null : Math.abs(by.x) >= Math.abs(by.y) ? "x" : "y";
    const moved = snappedMove(
      aroundAll(dragged),
      { x: axis === "y" ? 0 : by.x, y: axis === "x" ? 0 : by.y },
      linesOf(canvas, SAFE_INSET, others),
      snaps ? SNAP_PIXELS / scale : 0,
      axis,
    );
    return {
      shift: { ...STILL, dx: moved.by.x, dy: moved.by.y },
      guides: moved.guides,
    };
  }
  const center = centerOf(dragged[0]);
  if (way === "turn") {
    const degrees = turnOf(center, from, at, place.rotation, {
      step: even ? EVEN_DEGREES : null,
      reach: snaps ? SNAP_DEGREES : 0,
    });
    return { shift: { ...STILL, degrees }, guides: NO_GUIDES };
  }
  const wanted = place.scale * ratioOf(center, from, at);
  const landed = even
    ? Math.max(EVEN_SCALE, near(wanted, EVEN_SCALE, 1))
    : snaps && Math.abs(wanted - 1) < SNAP_SCALE
      ? 1
      : wanted;
  return {
    shift: { ...STILL, ratio: landed / place.scale },
    guides: NO_GUIDES,
  };
}
