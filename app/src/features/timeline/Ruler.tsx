import { useRef, type PointerEvent } from "react";

import { editor } from "@/features/editor/editor";
import { pixel, useAlong } from "@/features/timeline/along";
import { ranging, scrubbing } from "@/features/timeline/marking";
import { atOf, follow } from "@/features/timeline/pointer";
import {
  drawn,
  isDragging,
  rulerHover,
  shown,
  stopFollowing,
  view,
} from "@/features/timeline/state";
import { spacingAt, ticksBetween } from "@/features/timeline/ticks";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

/** The time along the top. A press anywhere on it takes the playhead there. */
export function Ruler() {
  const layer = useRef<HTMLDivElement>(null);
  useAlong(layer);

  const onPointerDown = (event: PointerEvent) => {
    if (event.button === 0) {
      rulerHover.set(null);
      stopFollowing();
      follow(event.nativeEvent, {
        begin: scrubbing,
        atOnce: true,
        upright: false,
      });
    }
  };

  return (
    <div
      role="group"
      aria-label="Ruler"
      onPointerDown={onPointerDown}
      onPointerMove={(event) => {
        if (!isDragging()) {
          rulerHover.set(Math.max(0, atOf(event.nativeEvent).time));
        }
      }}
      onPointerLeave={() => rulerHover.set(null)}
      className="relative h-6 touch-none overflow-clip border-b border-line"
    >
      <div
        ref={layer}
        className="absolute inset-y-0 left-0 will-change-transform"
      >
        <RangeBand />
        <Ticks />
      </div>
    </div>
  );
}

function Ticks() {
  const fps = useStore(shown, (current) => current.fps);
  const scale = useStore(view, (current) => current.scale);
  const { from, to } = useStore(drawn);
  const ticks = ticksBetween(from, to, spacingAt(scale, fps), fps);
  return (
    <div aria-hidden className="pointer-events-none">
      <svg className="absolute top-0 left-0 h-6 w-px overflow-visible">
        <path
          d={ticks
            .map(({ time, label }) =>
              label === null
                ? `M${pixel(time, scale) + 0.5} 20v4`
                : `M${pixel(time, scale) + 0.5} 0v24`,
            )
            .join("")}
          className="fill-none stroke-line-control"
        />
      </svg>
      {ticks.map(
        ({ time, label }) =>
          label !== null && (
            <span
              key={time}
              className="absolute top-1 mono-annotation text-ink-muted"
              style={{ left: pixel(time, scale) + 5 }}
            >
              {label}
            </span>
          ),
      )}
    </div>
  );
}

/** The range that plays in a loop, or that the next thing is about, with ends to drag. */
function RangeBand() {
  const { from, to } = useStore(editor, (current) => current.range);
  const scale = useStore(view, (current) => current.scale);
  if (from === null && to === null) {
    return null;
  }
  const left = pixel(from ?? 0, scale);
  const press = (end: "from" | "to") => (event: PointerEvent) => {
    event.stopPropagation();
    follow(event.nativeEvent, {
      begin: (at) => ranging(at, end),
      upright: false,
    });
  };
  return (
    <div
      className="pointer-events-none absolute inset-y-0 bg-accent-soft"
      style={{ left, width: to === null ? 1e6 : pixel(to, scale) - left }}
    >
      {from !== null && (
        <RangeEnd
          label="Range start"
          side="left"
          onPointerDown={press("from")}
        />
      )}
      {to !== null && (
        <RangeEnd label="Range end" side="right" onPointerDown={press("to")} />
      )}
    </div>
  );
}

function RangeEnd({
  label,
  side,
  onPointerDown,
}: {
  label: string;
  side: "left" | "right";
  onPointerDown: (event: PointerEvent) => void;
}) {
  return (
    <span
      title={label}
      onPointerDown={onPointerDown}
      className={cn(
        "pointer-events-auto absolute inset-y-0 z-10 w-3 cursor-ew-resize after:absolute after:inset-y-0 after:w-0.75 after:bg-accent-ink",
        // A little of it is outside the range, where a hand that just misses the edge lands.
        side === "left" ? "-left-1 after:left-1" : "-right-1 after:right-1",
      )}
    />
  );
}
