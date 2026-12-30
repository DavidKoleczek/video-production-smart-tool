import type { Mark } from "../../connection/api.gen.ts";

type Spot = [number, number];

// In fractions of the canvas: less than this is a click, and a sketch keeps no points closer to each other.
const MEANT = 0.012;
const APART = 0.003;
// How large the circle a click makes is, as a fraction of the canvas's height.
const CLICK_RADIUS = 0.06;

const rounded = (value: number) => Number(value.toFixed(4));
const inside = (value: number) => Math.min(1, Math.max(0, value));

/** A place on the frame, or the nearest on its edge to one that is not. */
export const spot = ([x, y]: Spot): Spot => [
  rounded(inside(x)),
  rounded(inside(y)),
];

/** The path of a drag with one more point, when that is far enough from the last to matter to `shape`. */
export function drawnOn(
  shape: Mark["shape"],
  path: Spot[],
  next: Spot,
): Spot[] {
  const at = spot(next);
  if (shape !== "sketch") {
    return [path[0], at];
  }
  const last = path[path.length - 1];
  return Math.hypot(at[0] - last[0], at[1] - last[1]) < APART
    ? path
    : [...path, at];
}

/** What a drag along `path` draws. One that went nowhere is a click, which puts a circle around the spot. */
export function markFrom(
  shape: Mark["shape"],
  path: Spot[],
  aspect: number,
): Mark {
  const first = path[0];
  const last = path[path.length - 1];
  const isClick =
    path.length < 3 &&
    Math.hypot(last[0] - first[0], last[1] - first[1]) < MEANT;
  if (isClick) {
    const across = CLICK_RADIUS / aspect;
    return {
      shape: "circle",
      points: [
        spot([first[0] - across, first[1] - CLICK_RADIUS]),
        spot([first[0] + across, first[1] + CLICK_RADIUS]),
      ],
      note: "",
    };
  }
  return {
    shape,
    points: shape === "sketch" ? path : [first, last],
    note: "",
  };
}

/** A mark as an SVG path on a frame drawn `width` by `height`, with an arrow's barbs `head` long. */
export function markPath(
  { shape, points }: Pick<Mark, "shape" | "points">,
  width: number,
  height: number,
  head = 14,
): string {
  const at = points.map(([x, y]) => [x * width, y * height]);
  if (shape === "sketch") {
    const line = at
      .map(([x, y], index) => `${index === 0 ? "M" : "L"}${x},${y}`)
      .join("");
    // A stroke of one point is a dot: a line of no length, which round caps still draw.
    return at.length === 1 ? `${line}h0` : line;
  }
  const [[x1, y1], [x2, y2]] = at;
  if (shape === "arrow") {
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const barb = (turn: number) =>
      `${x2 - head * Math.cos(angle + turn)},${y2 - head * Math.sin(angle + turn)}`;
    return `M${x1},${y1}L${x2},${y2}M${barb(0.45)}L${x2},${y2}L${barb(-0.45)}`;
  }
  const left = Math.min(x1, x2);
  const top = Math.min(y1, y2);
  const across = Math.abs(x2 - x1);
  const down = Math.abs(y2 - y1);
  if (shape === "box") {
    return `M${left},${top}h${across}v${down}h${-across}z`;
  }
  const rx = across / 2;
  const ry = down / 2;
  return `M${left},${top + ry}a${rx},${ry} 0 1,0 ${across},0a${rx},${ry} 0 1,0 ${-across},0z`;
}

/** An upright part of something, such as of the frame. */
export type Part = { left: number; top: number; right: number; bottom: number };

/** The part of the frame a mark covers, in fractions of it. */
export function markBounds({ points }: Pick<Mark, "points">): Part {
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  return {
    left: Math.min(...xs),
    top: Math.min(...ys),
    right: Math.max(...xs),
    bottom: Math.max(...ys),
  };
}

const within = (value: number, least: number, most: number) =>
  Math.max(least, Math.min(value, most));

/** A mark moved by fractions of the frame, stopped at its edges so the mark keeps its shape. */
export function movedMark(mark: Mark, [dx, dy]: Spot): Mark {
  const { left, top, right, bottom } = markBounds(mark);
  const x = within(dx, -left, 1 - right);
  const y = within(dy, -top, 1 - bottom);
  return {
    ...mark,
    points: mark.points.map(([px, py]) => spot([px + x, py + y])),
  };
}

// Half of a mark's line, with the white around it, which its number is clear of.
const EDGE = 3;

/**
 * The top left of a mark's number, `across` by `down`, on a frame drawn `width` by `height`: beyond an arrow's tail,
 * away from what it points at, off a circle's upper left, and above anything else, or in its corner where the frame
 * leaves no room above. It stays on the frame.
 */
export function numberPlace(
  { shape, points }: Pick<Mark, "shape" | "points">,
  width: number,
  height: number,
  { across, down }: { across: number; down: number },
): Spot {
  const { left, top, right, bottom } = markBounds({ points });
  let x = left * width - EDGE;
  let y = top * height - EDGE - down;
  if (shape === "arrow") {
    const [tail, head] = points.map(([px, py]) => [px * width, py * height]);
    const back = Math.atan2(tail[1] - head[1], tail[0] - head[0]);
    const reach = Math.hypot(across, down) / 2 + EDGE;
    x = tail[0] + reach * Math.cos(back) - across / 2;
    y = tail[1] + reach * Math.sin(back) - down / 2;
  } else if (shape === "circle") {
    // Its corner is on the outline, halfway round from the circle's top to its left.
    const inset = (1 - Math.SQRT1_2) / 2;
    x = (left + (right - left) * inset) * width - across;
    y = (top + (bottom - top) * inset) * height - down;
  } else if (y < 0) {
    y = top * height;
  }
  return [within(x, 0, width - across), within(y, 0, height - down)];
}

/**
 * The top left of the number of the note at `index`, in pixels from the frame's: in its corner, under those of the notes
 * before it.
 */
export function noteSpot(marks: Pick<Mark, "shape">[], index: number): Spot {
  const before = marks
    .slice(0, index)
    .filter(({ shape }) => shape === "note").length;
  return [AWAY, AWAY + before * (NUMBER_ROOM + EDGE)];
}

// About what an open note takes with two lines written, to tell on which side of its mark it fits.
const NOTE = { width: 264, height: 100 };
const AWAY = 8;
// What a mark's number takes over the mark.
const NUMBER_ROOM = 20;

/** Where an open note goes, by one of its upper or its lower edge, and how tall it may grow from there. */
export type NotePlace = {
  left: number;
  width: number;
  maxHeight: number;
  top?: number;
  bottom?: number;
};

/**
 * Where the note of a mark that covers `mark` goes in a view of `size`: below the mark, or else above, beside, or over
 * its foot. All of it is in the view, however little of the mark is.
 */
export function notePlace(
  mark: Part,
  size: { width: number; height: number },
): NotePlace {
  const width = Math.min(NOTE.width, size.width - 2 * AWAY);
  const height = Math.min(NOTE.height, size.height - 2 * AWAY);
  const left = within(mark.left, AWAY, size.width - AWAY - width);
  const under = Math.max(AWAY, mark.bottom + AWAY);
  if (size.height - AWAY - under >= height) {
    return { left, width, top: under, maxHeight: size.height - AWAY - under };
  }
  const over = Math.min(size.height - AWAY, mark.top - NUMBER_ROOM - AWAY);
  if (over - AWAY >= height) {
    return { left, width, bottom: size.height - over, maxHeight: over - AWAY };
  }
  const after = mark.right + AWAY;
  const before = mark.left - AWAY - width;
  if (after + width <= size.width - AWAY || before >= AWAY) {
    const top = within(mark.top, AWAY, size.height - AWAY - height);
    return {
      left: after + width <= size.width - AWAY ? after : before,
      width,
      top,
      maxHeight: size.height - AWAY - top,
    };
  }
  return { left, width, bottom: AWAY, maxHeight: size.height - 2 * AWAY };
}
