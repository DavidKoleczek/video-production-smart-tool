import type { IconName } from "@/components/ui/icon";
import type { Mark } from "@/connection/api";

/** What a mark can be drawn as. A note is none of them. */
export type Shape = Exclude<Mark["shape"], "note">;

export const SHAPES: Record<Shape, { icon: IconName; label: string }> = {
  box: { icon: "box", label: "Box" },
  circle: { icon: "circle", label: "Circle" },
  arrow: { icon: "arrow", label: "Arrow" },
  sketch: { icon: "draw", label: "Sketch" },
};

/** What a mark is called where nothing is written at it. */
export const markName = ({ shape }: Mark): string =>
  shape === "note" ? "Note" : SHAPES[shape].label;
