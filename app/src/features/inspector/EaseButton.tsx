import type { KeyboardEvent, PointerEvent } from "react";

import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { CURVES, type Ease } from "@/timeline/animate";

type Curve = [number, number, number, number];

const NAMED: { ease: Extract<Ease, string>; label: string }[] = [
  { ease: "linear", label: "Linear" },
  { ease: "in", label: "Ease in" },
  { ease: "out", label: "Ease out" },
  { ease: "in-out", label: "Ease in-out" },
  { ease: "hold", label: "Hold" },
];

const labelOf = (ease: Ease): string =>
  NAMED.find((each) => each.ease === ease)?.label ?? "Custom";

function curveOf(ease: Ease): Curve {
  return typeof ease === "string" ? (CURVES[ease] ?? [0, 0, 1, 1]) : ease;
}

/** An ease as a line across a square of `size`, from its bottom left to its top right. */
function pathOf(ease: Ease, size: number): string {
  if (ease === "hold") {
    return `M0,${size}H${size}V0`;
  }
  const [x1, y1, x2, y2] = curveOf(ease).map((value) => value * size);
  return `M0,${size}C${x1},${size - y1} ${x2},${size - y2} ${size},0`;
}

function Glyph({ ease }: { ease: Ease }) {
  return (
    <svg
      aria-hidden
      viewBox="-1.5 -1.5 13 13"
      className="size-3.5 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
    >
      <path d={pathOf(ease, 10)} />
    </svg>
  );
}

/** How a value goes from its key to the next, with the ways there are and a curve of its own. */
export function EaseButton({
  ease,
  label,
  onChange,
}: {
  ease: Ease;
  label: string;
  /** `live` while the curve is dragged, whose changes belong together. */
  onChange: (ease: Ease, live: boolean) => void;
}) {
  return (
    <Popover>
      <PopoverTrigger
        aria-label={`How ${label.toLowerCase()} goes to the next key: ${labelOf(ease)}`}
        className="flex h-5 shrink-0 cursor-default items-center gap-1 rounded-sm px-1.5 text-caption whitespace-nowrap hover:bg-hover hover:text-ink focus-visible:focus-ring focus-visible:outline-none aria-expanded:bg-hover aria-expanded:text-ink"
      >
        {labelOf(ease)}
        <Glyph ease={ease} />
      </PopoverTrigger>
      <PopoverContent label="How it goes to the next key" className="w-48 p-2">
        <CurveField ease={ease} onChange={(curve) => onChange(curve, true)} />
        <div
          role="radiogroup"
          aria-label="Ways to go"
          className="-mx-1 mt-1.5 flex flex-col"
        >
          {NAMED.map((each) => (
            <button
              key={each.ease}
              type="button"
              role="radio"
              aria-checked={each.ease === ease}
              onClick={() => onChange(each.ease, false)}
              className={cn(
                "flex h-6 cursor-default items-center gap-2 rounded-sm px-1.5 text-label focus-visible:focus-ring focus-visible:outline-none",
                each.ease === ease
                  ? "bg-accent-soft text-ink"
                  : "text-ink-muted hover:bg-hover hover:text-ink",
              )}
            >
              <Glyph ease={each.ease} />
              {each.label}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

const SIDE = 128;
// Room above and below for a curve that goes past its end and comes back.
const OVER = 32;
const NUDGE = 0.05;

const rounded = (value: number) => Number(value.toFixed(2));

/** The curve itself, with its two handles to drag. Any way of going becomes a custom one as soon as they move. */
function CurveField({
  ease,
  onChange,
}: {
  ease: Ease;
  onChange: (curve: Curve) => void;
}) {
  const curve = curveOf(ease);
  const most = 1 + OVER / SIDE;

  const set = (handle: 0 | 1, x: number, y: number) => {
    const next: Curve = [...curve];
    next[handle * 2] = rounded(Math.min(1, Math.max(0, x)));
    next[handle * 2 + 1] = rounded(Math.min(most, Math.max(1 - most, y)));
    onChange(next);
  };
  const drag = (event: PointerEvent<SVGElement>, handle: 0 | 1) => {
    const { currentTarget, pointerId } = event;
    if (currentTarget.hasPointerCapture(pointerId)) {
      const { left, top } =
        currentTarget.ownerSVGElement!.getBoundingClientRect();
      set(
        handle,
        (event.clientX - left) / SIDE,
        1 - (event.clientY - top - OVER) / SIDE,
      );
    }
  };
  const nudge = (event: KeyboardEvent, handle: 0 | 1) => {
    const by = {
      ArrowLeft: [-NUDGE, 0],
      ArrowRight: [NUDGE, 0],
      ArrowUp: [0, NUDGE],
      ArrowDown: [0, -NUDGE],
    }[event.key];
    if (by) {
      event.preventDefault();
      event.stopPropagation();
      set(handle, curve[handle * 2] + by[0], curve[handle * 2 + 1] + by[1]);
    }
  };

  const handles: { x: number; y: number; from: [number, number] }[] = [
    { x: curve[0] * SIDE, y: (1 - curve[1]) * SIDE, from: [0, SIDE] },
    { x: curve[2] * SIDE, y: (1 - curve[3]) * SIDE, from: [SIDE, 0] },
  ];
  const isHeld = ease === "hold";
  return (
    <svg
      viewBox={`0 ${-OVER} ${SIDE} ${SIDE + 2 * OVER}`}
      width={SIDE}
      height={SIDE + 2 * OVER}
      className="mx-auto block touch-none overflow-visible"
    >
      <rect width={SIDE} height={SIDE} className="fill-field stroke-line" />
      <path
        d={pathOf(ease, SIDE)}
        fill="none"
        strokeWidth={1.5}
        className="stroke-ink"
      />
      {!isHeld &&
        handles.map(({ x, y, from }, index) => (
          <g key={index}>
            <path
              d={`M${from.join()}L${x},${y}`}
              className="stroke-accent-ink"
            />
            <rect
              x={x - 4}
              y={y - 4}
              width={8}
              height={8}
              className="fill-panel stroke-accent-ink"
            />
            <rect
              role="slider"
              tabIndex={0}
              aria-label={index === 0 ? "How it starts" : "How it ends"}
              aria-valuenow={curve[index * 2]}
              aria-valuetext={`${curve[index * 2]}, ${curve[index * 2 + 1]}`}
              x={x - 10}
              y={y - 10}
              width={20}
              height={20}
              fill="transparent"
              className="cursor-move"
              onPointerDown={(event) =>
                event.currentTarget.setPointerCapture(event.pointerId)
              }
              onPointerMove={(event) => drag(event, index as 0 | 1)}
              onKeyDown={(event) => nudge(event, index as 0 | 1)}
            />
          </g>
        ))}
    </svg>
  );
}
