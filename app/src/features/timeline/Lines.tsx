import { useLayoutEffect, useRef } from "react";

import { playhead } from "@/features/editor/editor";
import { pixel, useAlong } from "@/features/timeline/along";
import {
  feedback,
  hover,
  rulerHover,
  shown,
  view,
} from "@/features/timeline/state";
import { editor } from "@/features/editor/editor";
import { useStore } from "@/lib/store";
import { timecode } from "@/timeline/time";

/** The lines through the ruler and every row, and the playhead over them all. */
export function Lines() {
  const layer = useRef<HTMLDivElement>(null);
  useAlong(layer);
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 z-30 overflow-clip"
    >
      <div
        ref={layer}
        className="absolute inset-y-0 left-0 will-change-transform"
      >
        <SnapLine />
        <HoverLine />
      </div>
      <Playhead />
    </div>
  );
}

/** What is dragged is exactly on this moment. */
function SnapLine() {
  const at = useStore(feedback, (current) => current.snapped);
  const scale = useStore(view, (current) => current.scale);
  return (
    at !== null && (
      <span
        className="absolute inset-y-0 w-px bg-accent-ink"
        style={{ left: pixel(at, scale) }}
      />
    )
  );
}

/** The time under the pointer, on the ruler or with the cut tool. */
function HoverLine() {
  const onRuler = useStore(rulerHover);
  const cutting = useStore(hover, (current) => current?.time ?? null);
  const tool = useStore(editor, (current) => current.tool);
  const scale = useStore(view, (current) => current.scale);
  const fps = useStore(shown, (current) => current.fps);
  const at = onRuler ?? (tool === "cut" ? cutting : null);
  if (at === null) {
    return null;
  }
  return (
    <span className="absolute inset-y-0" style={{ left: pixel(at, scale) }}>
      {onRuler !== null && (
        <span className="absolute inset-y-0 w-px bg-line-control opacity-60" />
      )}
      <span className="absolute top-0.5 left-0 -translate-x-1/2 border border-line-control bg-panel px-1 mono-annotation text-ink">
        {timecode(at, fps)}
      </span>
    </span>
  );
}

/** Moved by hand, since it moves with every frame that plays and nothing else here does. */
function Playhead() {
  const root = useRef<HTMLDivElement>(null);
  const flag = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    let text = "";
    let half = 0;
    const place = () => {
      const { scale, from, width } = view.get();
      const time = playhead.get();
      const x = pixel(time, scale) - pixel(from, scale);
      const isIn = x >= 0 && x <= width;
      const line = root.current!;
      line.style.visibility = isIn ? "visible" : "hidden";
      if (!isIn) {
        return;
      }
      line.style.transform = `translate3d(${x}px, 0, 0)`;
      const next = timecode(time, shown.get().fps);
      const label = flag.current!;
      if (next !== text) {
        const isWider = next.length !== text.length;
        text = next;
        label.textContent = next;
        if (isWider) {
          half = label.offsetWidth / 2;
        }
      }
      // Whole at either end of the view as well, where half of it would be cut off.
      const shift =
        Math.min(Math.max(0, half - x), half) -
        Math.min(Math.max(0, x + half - width), half);
      label.style.transform = `translate3d(${Math.round(shift - half)}px, 0, 0)`;
    };
    place();
    const stops = [playhead, view, shown].map((store) =>
      store.subscribe(place),
    );
    return () => stops.forEach((stop) => stop());
  }, []);

  return (
    <div
      ref={root}
      className="absolute inset-y-0 left-0 w-0.5 border-l border-accent bg-on-pastel"
    >
      <span
        ref={flag}
        className="absolute top-0.5 left-0 h-4.5 bg-accent px-1.5 py-0.5 mono-annotation whitespace-nowrap text-on-accent"
      />
    </div>
  );
}
