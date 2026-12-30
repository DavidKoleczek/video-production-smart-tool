import { useRef, type KeyboardEvent, type PointerEvent } from "react";

import { cn } from "@/lib/utils";

const STEP = 16;

/**
 * The handle on the edge of a pane, which resizes it: a hairline at rest, accent ink while it is used. Double-click puts
 * the pane back to its own size, and arrow keys resize it when it is focused.
 */
export function Splitter({
  label,
  edge,
  size,
  least,
  most,
  onResize,
  onReset,
}: {
  label: string;
  /** The side of the pane it is on, which says the way that makes the pane larger. */
  edge: "left" | "right" | "top" | "bottom";
  size: number;
  least: number;
  most: number;
  onResize: (size: number) => void;
  onReset: () => void;
}) {
  const from = useRef<{ at: number; size: number } | null>(null);
  const isUpright = edge === "left" || edge === "right";
  const outward = edge === "right" || edge === "bottom" ? 1 : -1;
  const resize = (next: number) =>
    onResize(Math.round(Math.max(least, Math.min(most, next))));

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) {
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    from.current = { at: isUpright ? event.clientX : event.clientY, size };
  };
  const onPointerMove = (event: PointerEvent) => {
    if (from.current) {
      const at = isUpright ? event.clientX : event.clientY;
      resize(from.current.size + (at - from.current.at) * outward);
    }
  };
  const end = () => {
    from.current = null;
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const [less, more] = isUpright
      ? ["ArrowLeft", "ArrowRight"]
      : ["ArrowUp", "ArrowDown"];
    if (event.key === less || event.key === more) {
      event.preventDefault();
      event.stopPropagation();
      resize(size + (event.key === more ? STEP : -STEP) * outward);
    }
  };

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation={isUpright ? "vertical" : "horizontal"}
      aria-valuenow={size}
      aria-valuemin={least}
      aria-valuemax={most}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
      onDoubleClick={onReset}
      onKeyDown={onKeyDown}
      className={cn(
        "relative z-20 shrink-0 touch-none bg-line outline-none after:absolute hover:bg-accent-ink focus-visible:bg-accent-ink active:bg-accent-ink",
        isUpright
          ? "w-px cursor-col-resize after:inset-y-0 after:-left-1 after:w-2.25"
          : "h-px cursor-row-resize after:inset-x-0 after:-top-1 after:h-2.25",
      )}
    />
  );
}
