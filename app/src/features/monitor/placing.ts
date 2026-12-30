import type { Rect } from "../../stage/contract.ts";
import type { Box } from "../../stage/protocol.ts";

export type Point = { x: number; y: number };

/** Where a clip's picture sits: its center in fractions of the canvas, as `Layout` has it, and how it is turned. */
export type Place = { x: number; y: number; scale: number; rotation: number };

/** What a drag did to a clip, all of it around the middle of its box. */
export type Shift = { dx: number; dy: number; ratio: number; degrees: number };

export const STILL: Shift = { dx: 0, dy: 0, ratio: 1, degrees: 0 };

const LEAST_SCALE = 0.01;
const QUARTER = 90;

const radians = (degrees: number) => (degrees * Math.PI) / 180;
const rounded = (value: number, places: number) =>
  Number(value.toFixed(places));

function turned({ x, y }: Point, degrees: number): Point {
  const cos = Math.cos(radians(degrees));
  const sin = Math.sin(radians(degrees));
  return { x: x * cos - y * sin, y: x * sin + y * cos };
}

export function centerOf({ x, y, width, height }: Rect): Point {
  return { x: x + width / 2, y: y + height / 2 };
}

/** The corners of a box as it is turned, clockwise from its top left. */
export function cornersOf(box: Box): Point[] {
  const center = centerOf(box);
  const across = box.width / 2;
  const down = box.height / 2;
  return [
    { x: -across, y: -down },
    { x: across, y: -down },
    { x: across, y: down },
    { x: -across, y: down },
  ].map((corner) => {
    const at = turned(corner, box.rotation);
    return { x: center.x + at.x, y: center.y + at.y };
  });
}

/** The upright rectangle around a turned box. */
export function boundsOf(box: Box): Rect {
  const corners = cornersOf(box);
  const xs = corners.map(({ x }) => x);
  const ys = corners.map(({ y }) => y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

export function holdsPoint(box: Box, point: Point): boolean {
  const center = centerOf(box);
  const at = turned(
    { x: point.x - center.x, y: point.y - center.y },
    -box.rotation,
  );
  return Math.abs(at.x) <= box.width / 2 && Math.abs(at.y) <= box.height / 2;
}

/** The clip on top under `point`, of boxes listed from the bottom to the top. */
export function clipUnder(
  boxes: { clip: string; box: Box }[],
  point: Point,
): string | null {
  return boxes.findLast(({ box }) => holdsPoint(box, point))?.clip ?? null;
}

export function shiftedBox(box: Box, { dx, dy, ratio, degrees }: Shift): Box {
  const center = centerOf(box);
  const width = box.width * ratio;
  const height = box.height * ratio;
  return {
    x: center.x + dx - width / 2,
    y: center.y + dy - height / 2,
    width,
    height,
    rotation: box.rotation + degrees,
  };
}

/**
 * `place` once its box was moved, scaled, and turned about its own middle. A title's words are seldom in the middle of
 * the clip that draws them, so its center moves as well for the words to stay where they are.
 */
export function shiftedPlace(
  place: Place,
  box: Box,
  { dx, dy, ratio, degrees }: Shift,
  canvas: { width: number; height: number },
): Place {
  const pivot = centerOf(box);
  const arm = turned(
    {
      x: (place.x * canvas.width - pivot.x) * ratio,
      y: (place.y * canvas.height - pivot.y) * ratio,
    },
    degrees,
  );
  return {
    x: rounded((pivot.x + arm.x + dx) / canvas.width, 5),
    y: rounded((pivot.y + arm.y + dy) / canvas.height, 5),
    scale: rounded(Math.max(LEAST_SCALE, place.scale * ratio), 4),
    rotation: rounded(place.rotation + degrees, 2),
  };
}

export type Lines = { x: number[]; y: number[] };
export type Guides = { x: number | null; y: number | null };

/** What a moved clip lines up with: the canvas's edges and middle, an inset of it, and the boxes beside it. */
export function linesOf(
  canvas: { width: number; height: number },
  inset: number,
  others: Box[],
): Lines {
  const along = (size: number) =>
    inset > 0
      ? [0, size * inset, size / 2, size * (1 - inset), size]
      : [0, size / 2, size];
  const bounds = others.map(boundsOf);
  return {
    x: [
      ...along(canvas.width),
      ...bounds.flatMap(({ x, width }) => [x, x + width / 2, x + width]),
    ],
    y: [
      ...along(canvas.height),
      ...bounds.flatMap(({ y, height }) => [y, y + height / 2, y + height]),
    ],
  };
}

/** How far to go on from `edges` to the nearest of `lines` within `reach`, and the line that is. */
function nearest(
  edges: number[],
  lines: number[],
  reach: number,
): { by: number; line: number | null } {
  let best = { by: 0, line: null as number | null, off: reach };
  for (const edge of edges) {
    for (const line of lines) {
      const off = Math.abs(line - edge);
      if (off < best.off) {
        best = { by: line - edge, line, off };
      }
    }
  }
  return { by: best.by, line: best.line };
}

/** A move of `bounds`, brought to the lines it comes within `reach` of, on the axes it may move along. */
export function snappedMove(
  bounds: Rect,
  by: Point,
  lines: Lines,
  reach: number,
  axis: "x" | "y" | null,
): { by: Point; guides: Guides } {
  const at = (start: number, size: number, moved: number) => [
    start + moved,
    start + size / 2 + moved,
    start + size + moved,
  ];
  const x =
    axis === "y"
      ? { by: 0, line: null }
      : nearest(at(bounds.x, bounds.width, by.x), lines.x, reach);
  const y =
    axis === "x"
      ? { by: 0, line: null }
      : nearest(at(bounds.y, bounds.height, by.y), lines.y, reach);
  return {
    by: { x: by.x + x.by, y: by.y + y.by },
    guides: { x: x.line, y: y.line },
  };
}

/** How much larger a box is with the corner taken at `from` brought to `to`, along the line from its middle. */
export function ratioOf(center: Point, from: Point, to: Point): number {
  const arm = { x: from.x - center.x, y: from.y - center.y };
  const length = arm.x ** 2 + arm.y ** 2;
  if (length === 0) {
    return 1;
  }
  const along = (to.x - center.x) * arm.x + (to.y - center.y) * arm.y;
  return Math.max(LEAST_SCALE, along / length);
}

/** `value` moved to the nearest multiple of `size`, when it comes within `reach` of it. */
export function near(value: number, size: number, reach: number): number {
  const at = Math.round(value / size) * size;
  return Math.abs(value - at) <= reach ? at : value;
}

/** How far a clip that was at `rotation` turns as the pointer goes from `from` to `to` around `center`. */
export function turnOf(
  center: Point,
  from: Point,
  to: Point,
  rotation: number,
  snap: { step: number | null; reach: number },
): number {
  const angle = (point: Point) =>
    (Math.atan2(point.y - center.y, point.x - center.x) * 180) / Math.PI;
  // The short way around, so passing the left side does not spin it.
  const turn = ((((angle(to) - angle(from) + 180) % 360) + 360) % 360) - 180;
  const wanted = rotation + turn;
  const landed =
    snap.step === null
      ? near(wanted, QUARTER, snap.reach)
      : Math.round(wanted / snap.step) * snap.step;
  return landed - rotation;
}

const CURSORS = ["ns-resize", "nesw-resize", "ew-resize", "nwse-resize"];

/** The cursor for a handle that pulls away from `center`, whichever way the box is turned. */
export function cursorFor(center: Point, handle: Point): string {
  const angle =
    (Math.atan2(handle.x - center.x, center.y - handle.y) * 180) / Math.PI;
  return CURSORS[((Math.round(angle / 45) % 4) + 4) % 4];
}

/** `handle`, brought toward `center` as far as it takes to be inside `area`, so one out of view can still be taken. */
export function reachable(center: Point, handle: Point, area: Rect): Point {
  const share = (from: number, to: number, least: number, most: number) =>
    to < least
      ? (least - from) / (to - from)
      : to > most
        ? (most - from) / (to - from)
        : 1;
  const along = Math.min(
    share(center.x, handle.x, area.x, area.x + area.width),
    share(center.y, handle.y, area.y, area.y + area.height),
  );
  // A middle that is out of view itself has nothing in view toward it.
  return along <= 0
    ? handle
    : {
        x: center.x + (handle.x - center.x) * along,
        y: center.y + (handle.y - center.y) * along,
      };
}
