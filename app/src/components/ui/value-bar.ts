export type BarGeometry = {
  /** Percentage offset from the left edge (0-100). */
  left: number;
  /** Percentage width of the fill (0-100). */
  width: number;
  /** Percentage position of the origin tick, or null for unipolar bars. */
  originAt: number | null;
  /** Percentage position of the active value edge (0-100). */
  edgeAt: number;
  /** Which side of the fill carries the value edge. */
  side: "left" | "right" | "none";
};

/** Fill and tick positions for a bounded ValueField bar; ranges crossing zero anchor at zero by default. */
export function barGeometry(
  value: number,
  softMin: number,
  softMax: number,
  origin?: number,
): BarGeometry {
  const span = softMax - softMin;
  if (!Number.isFinite(span) || span <= 0) {
    return { left: 0, width: 0, originAt: null, edgeAt: 0, side: "none" };
  }
  const at = (n: number) =>
    Math.min(1, Math.max(0, (n - softMin) / span)) * 100;
  const anchor =
    origin !== undefined
      ? Math.min(softMax, Math.max(softMin, origin))
      : softMin < 0 && softMax > 0
        ? 0
        : null;
  const v = at(value);
  if (anchor === null) {
    return {
      left: 0,
      width: v,
      originAt: null,
      edgeAt: v,
      side: v > 0 ? "right" : "none",
    };
  }
  const o = at(anchor);
  if (v > o) {
    return { left: o, width: v - o, originAt: o, edgeAt: v, side: "right" };
  }
  if (v < o) {
    return { left: v, width: o - v, originAt: o, edgeAt: v, side: "left" };
  }
  return { left: o, width: 0, originAt: o, edgeAt: o, side: "none" };
}
