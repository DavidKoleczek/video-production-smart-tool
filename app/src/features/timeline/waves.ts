import type { Peaks } from "../../connection/api.gen.ts";

/** The part of a source that a stretch of pixels shows. */
export type Slice = {
  /** Where in the source the first pixel is, in its own seconds. */
  source: number;
  /** How many of its seconds a pixel is. */
  perPixel: number;
  /** How long it is, when it goes around again after its end. */
  loop: number | null;
};

/** The loudest of the source under each of `count` pixels, from 0 to 1. */
export function levelsOf(
  { rate, peaks }: Peaks,
  { source, perPixel, loop }: Slice,
  count: number,
): Float32Array {
  const levels = new Float32Array(count);
  for (let pixel = 0; pixel < count; pixel += 1) {
    let at = source + pixel * perPixel;
    if (loop) {
      at = ((at % loop) + loop) % loop;
    }
    const first = Math.floor(at * rate);
    // Fewer peaks than pixels has each one drawn over several.
    const last = Math.max(first + 1, Math.floor((at + perPixel) * rate));
    let loudest = 0;
    for (
      let index = Math.max(0, first);
      index < last && index < peaks.length;
      index += 1
    ) {
      loudest = Math.max(loudest, peaks[index]);
    }
    levels[pixel] = loudest;
  }
  return levels;
}

/** One picture of a filmstrip: where it is drawn, from the clip's start, and the moment of the source it shows. */
export type Tile = { x: number; source: number };

/**
 * The pictures from `from` to `to`, in pixels from the clip's start. Each has a fixed place in the source, so trimming
 * uncovers and covers them where they are rather than moving them along with the edge.
 */
export function tilesOf(
  { source, perPixel, loop }: Slice,
  width: number,
  from: number,
  to: number,
): Tile[] {
  const start = perPixel > 0 ? source / perPixel : 0;
  const tiles: Tile[] = [];
  for (
    let index = Math.floor((start + from) / width);
    index * width < start + to;
    index += 1
  ) {
    const at = index * width * perPixel;
    tiles.push({
      x: index * width - start,
      source: loop ? ((at % loop) + loop) % loop : at,
    });
  }
  return tiles;
}
