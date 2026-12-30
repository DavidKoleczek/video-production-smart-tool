import type { PointerEvent, ReactNode } from "react";

import type { Way } from "@/features/monitor/gesture";
import {
  boundsOf,
  centerOf,
  cornersOf,
  cursorFor,
  reachable,
  type Guides,
  type Point,
} from "@/features/monitor/placing";
import { SAFE_INSET, type FrameBox } from "@/features/monitor/view";
import type { Box } from "@/stage/protocol";

const HANDLE = 6;
// What takes the pointer around a handle, which is larger than what shows.
const GRIP = 18;
const TURN_AWAY = 18;
// How near the edge of the view a handle goes, with room for all of it.
const MARGIN = 8;

export type Size = { width: number; height: number };

/** A line that shows on any picture: the accent, over a dark edge. */
function Line({ d, quiet = false }: { d: string; quiet?: boolean }) {
  return (
    <>
      <path d={d} fill="none" strokeWidth={3} className="stroke-on-accent/40" />
      <path
        d={d}
        fill="none"
        strokeWidth={1}
        className={quiet ? "stroke-accent/60" : "stroke-accent"}
      />
    </>
  );
}

const onPage = (frame: FrameBox, { x, y }: Point): Point => ({
  x: frame.left + x * frame.scale,
  y: frame.top + y * frame.scale,
});

/** Around a clip as it is turned, with handles to scale and turn it when it takes them. */
export function Outline({
  box,
  frame,
  area,
  quiet = false,
  only,
  onStart,
}: {
  box: Box;
  frame: FrameBox;
  /** What scrolls under the monitor, which handles are kept inside. */
  area: Size;
  /** For one that only says what a click would pick. */
  quiet?: boolean;
  /** What is being done to it, whose handles are then the only ones that show. */
  only?: Way;
  onStart?: (event: PointerEvent, way: Way) => void;
}) {
  const center = onPage(frame, centerOf(box));
  const corners = cornersOf(box).map((corner) => onPage(frame, corner));
  const line = corners.map(({ x, y }) => `${x},${y}`).join("L");
  if (!onStart || only === "move") {
    return <Line d={`M${line}z`} quiet={quiet} />;
  }
  const inView = {
    x: MARGIN,
    y: MARGIN,
    width: area.width - 2 * MARGIN,
    height: area.height - 2 * MARGIN,
  };
  const bottom = {
    x: (corners[2].x + corners[3].x) / 2,
    y: (corners[2].y + corners[3].y) / 2,
  };
  const down = ((box.rotation + 90) * Math.PI) / 180;
  const turn = reachable(
    center,
    {
      x: bottom.x + TURN_AWAY * Math.cos(down),
      y: bottom.y + TURN_AWAY * Math.sin(down),
    },
    inView,
  );
  return (
    <>
      <Line d={`M${line}z`} />
      {only !== "scale" && (
        <Line d={`M${bottom.x},${bottom.y}L${turn.x},${turn.y}`} />
      )}
      <g
        visibility={only === "scale" ? "hidden" : undefined}
        style={{ cursor: "grab" }}
        className="pointer-events-auto"
        onPointerDown={(event) => onStart(event, "turn")}
      >
        <circle cx={turn.x} cy={turn.y} r={GRIP / 2} fill="transparent" />
        <circle
          cx={turn.x}
          cy={turn.y}
          r={HANDLE / 2 + 1}
          strokeWidth={1}
          className="fill-accent stroke-on-accent"
        />
      </g>
      {corners.map((corner, index) => {
        const { x, y } = reachable(center, corner, inView);
        return (
          <g
            key={index}
            visibility={only === "turn" ? "hidden" : undefined}
            style={{ cursor: cursorFor(center, corner) }}
            className="pointer-events-auto"
            onPointerDown={(event) => onStart(event, "scale")}
          >
            <rect
              x={x - GRIP / 2}
              y={y - GRIP / 2}
              width={GRIP}
              height={GRIP}
              fill="transparent"
            />
            <rect
              x={x - HANDLE / 2}
              y={y - HANDLE / 2}
              width={HANDLE}
              height={HANDLE}
              strokeWidth={1}
              className="fill-accent stroke-on-accent"
            />
          </g>
        );
      })}
    </>
  );
}

/** What a moved clip has lined up with, across the whole frame. */
export function SnapLines({
  guides,
  frame,
}: {
  guides: Guides;
  frame: FrameBox;
}) {
  const at = onPage(frame, { x: guides.x ?? 0, y: guides.y ?? 0 });
  return (
    <>
      {guides.x !== null && (
        <Line d={`M${at.x},${frame.top}v${frame.height}`} />
      )}
      {guides.y !== null && (
        <Line d={`M${frame.left},${at.y}h${frame.width}`} />
      )}
    </>
  );
}

/** The part of the frame that is safe to put words in. */
export function SafeArea({ frame }: { frame: FrameBox }) {
  const x = frame.left + frame.width * SAFE_INSET;
  const y = frame.top + frame.height * SAFE_INSET;
  const width = frame.width * (1 - 2 * SAFE_INSET);
  const height = frame.height * (1 - 2 * SAFE_INSET);
  return <Line d={`M${x},${y}h${width}v${height}h${-width}z`} quiet />;
}

/** The numbers of a drag, under what is dragged, or over it when a handle is below. */
export function Readout({
  box,
  frame,
  area,
  above = false,
  children,
}: {
  box: Box;
  frame: FrameBox;
  area: Size;
  above?: boolean;
  children: ReactNode;
}) {
  const { x, y, width, height } = boundsOf(box);
  const at = onPage(frame, { x: x + width / 2, y: above ? y : y + height });
  return (
    <span
      className="pointer-events-none absolute -translate-x-1/2 bg-accent px-1.5 py-px mono-annotation whitespace-pre text-on-accent"
      style={{
        left: Math.min(area.width - 60, Math.max(60, at.x)),
        top: Math.min(area.height - 20, Math.max(4, at.y + (above ? -22 : 6))),
      }}
    >
      {children}
    </span>
  );
}
