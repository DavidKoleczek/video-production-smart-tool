import type { Clip } from "../connection/api.gen.ts";
import { numberAt } from "../timeline/animate.ts";
import type { Rect } from "./contract.ts";
import type { Box } from "./protocol.ts";

export type Size = { width: number; height: number };

/** A clip's layout at a moment. Its center is in canvas pixels. */
export type Placement = {
  x: number;
  y: number;
  scale: number;
  rotation: number;
  opacity: number;
};

export function whole({ width, height }: Size): Rect {
  return { x: 0, y: 0, width, height };
}

/** Where a picture lies on the canvas before its clip's layout. Only one that is contained shows all of itself. */
export function fitted(
  picture: Size,
  canvas: Size,
  fit: Clip["layout"]["fit"],
): Rect {
  if (fit !== "contain" || picture.width <= 0 || picture.height <= 0) {
    return whole(canvas);
  }
  const scale = Math.min(
    canvas.width / picture.width,
    canvas.height / picture.height,
  );
  const width = picture.width * scale;
  const height = picture.height * scale;
  return {
    x: (canvas.width - width) / 2,
    y: (canvas.height - height) / 2,
    width,
    height,
  };
}

/** What is left of `rect` with fractions of it cut off its top, right, bottom, and left. */
export function cropped(
  rect: Rect,
  [top, right, bottom, left]: Clip["layout"]["crop"],
): Rect {
  return {
    x: rect.x + rect.width * left,
    y: rect.y + rect.height * top,
    width: Math.max(0, rect.width * (1 - left - right)),
    height: Math.max(0, rect.height * (1 - top - bottom)),
  };
}

export function placementAt(
  { layout }: Clip,
  t: number,
  canvas: Size,
): Placement {
  return {
    x: numberAt(layout.x, t) * canvas.width,
    y: numberAt(layout.y, t) * canvas.height,
    scale: numberAt(layout.scale, t),
    rotation: numberAt(layout.rotation, t),
    opacity: numberAt(layout.opacity, t),
  };
}

/** Where a rectangle of a clip's own picture ends up on the canvas once its layout moved, scaled, and turned it. */
export function placed(
  rect: Rect,
  { x, y, scale, rotation }: Placement,
  canvas: Size,
): Box {
  const across = (rect.x + rect.width / 2 - canvas.width / 2) * scale;
  const down = (rect.y + rect.height / 2 - canvas.height / 2) * scale;
  const angle = (rotation * Math.PI) / 180;
  const width = rect.width * Math.abs(scale);
  const height = rect.height * Math.abs(scale);
  return {
    x: x + across * Math.cos(angle) - down * Math.sin(angle) - width / 2,
    y: y + across * Math.sin(angle) + down * Math.cos(angle) - height / 2,
    width,
    height,
    rotation,
  };
}
