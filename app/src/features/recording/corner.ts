import type { Asset, Layout } from "../../connection/api.gen.ts";

type Size = { width: number; height: number };

// How large a camera is over what it was recorded with, and how far from the edges, as a part of the canvas.
const SCALE = 0.25;
const MARGIN = 0.03;

/** Where a picture sits small in the bottom right of the canvas, as far from both edges. */
export function inCorner(
  { width, height }: Pick<Asset, "width" | "height">,
  canvas: Size,
): Pick<Layout, "x" | "y" | "scale"> {
  const size = {
    width: width ?? canvas.width,
    height: height ?? canvas.height,
  };
  // At a scale of 1 it is as large as fits in the canvas.
  const fitted = Math.min(
    canvas.width / size.width,
    canvas.height / size.height,
  );
  const margin = MARGIN * Math.min(canvas.width, canvas.height);
  const center = (side: keyof Size) => {
    const half = (size[side] * fitted * SCALE) / 2;
    return Number((1 - (half + margin) / canvas[side]).toFixed(4));
  };
  return { x: center("width"), y: center("height"), scale: SCALE };
}
