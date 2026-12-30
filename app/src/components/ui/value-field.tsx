import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";

import { barGeometry } from "@/components/ui/value-bar";
import { cn } from "@/lib/utils";

// How far the pointer moves before a press is a drag rather than a click to type.
const DRAG_START = 3;
const FINE = 0.1;
const COARSE = 10;
// How far the pointer goes for one step of a value with no range to go across.
const STEP_PIXELS = 2;
// What stands for no end where a number has to.
const ENDLESS = 1e6;

/** Units that sit against the number, such as 80% or 2x; any other follows a space, such as 12 px. */
const TIGHT_UNIT = /^[%x°]/;

type Drag = {
  x: number;
  /** Where the value was, for Escape to put it back. */
  from: number;
  /** Where the drag has it, before it is moved to a step. */
  at: number;
  dragged: boolean;
};

/**
 * A number in a field: drag it sideways to change it, click to type it, or step it with the arrow keys. Shift drags
 * finely and steps by ten; Alt-click resets when a reset handler is given. The fill shows where the value sits in its
 * range, anchored at zero for bipolar ranges.
 */
export function ValueField({
  label,
  value,
  onChange,
  onDone,
  onReset,
  min,
  max,
  softMin = min,
  softMax = max,
  origin,
  step = 1,
  precision,
  unit,
  bar = true,
  mixed = false,
  disabled = false,
  format,
  parse,
  className,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  /** Called once a change is over: as a drag ends, and right after one that was typed or stepped. */
  onDone?: () => void;
  /** Called on Alt-click to restore the field's default value. */
  onReset?: () => void;
  /** The least and the most it can be, infinite for a value with no end. */
  min: number;
  max: number;
  /** What a drag goes across and the fill is of, where that is less than all it can be. */
  softMin?: number;
  softMax?: number;
  /** Where a bipolar fill bar anchors; defaults to 0 when the soft range crosses zero. */
  origin?: number;
  step?: number;
  /** Decimals a typed number keeps, where that is finer than a step. */
  precision?: number;
  unit?: string;
  /** Off for a value whose range says nothing, such as a size in pixels. */
  bar?: boolean;
  /** Whether it stands for several that differ, so it shows no number until it is given one. */
  mixed?: boolean;
  disabled?: boolean;
  /** Another way to write the value, such as a timecode, and to read it back; null for what is not one. */
  format?: (value: number) => string;
  parse?: (text: string) => number | null;
  className?: string;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const press = useRef<Drag | null>(null);
  const field = useRef<HTMLDivElement>(null);
  /** Put back what a drag changed, as by Escape or when the pointer was lost. */
  const cancel = () => {
    const drag = press.current;
    press.current = null;
    setDragging(false);
    if (drag?.dragged) {
      onChange(drag.from);
      onDone?.();
    }
  };
  const letGo = useRef(cancel);
  useEffect(() => {
    letGo.current = cancel;
  });
  const set = (next: number) => {
    onChange(next);
    onDone?.();
  };

  // Heard before anything else hears it, since Escape would also clear the selection.
  useEffect(() => {
    const onEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape" && press.current?.dragged) {
        event.preventDefault();
        event.stopPropagation();
        letGo.current();
      }
    };
    window.addEventListener("keydown", onEscape, true);
    return () => window.removeEventListener("keydown", onEscape, true);
  }, []);

  const isBounded =
    Number.isFinite(softMin) && Number.isFinite(softMax) && softMax > softMin;
  const text = format ? format(value) : String(value);
  const within = (next: number) => Math.min(max, Math.max(min, next));

  const snapped = (next: number) => {
    const base = Number.isFinite(min) ? min : 0;
    const stepped = base + Math.round((next - base) / step) * step;
    // Rounded to the step's own precision, so 0.1 steps never show 0.30000000000000004.
    const places = (String(step).split(".")[1] ?? "").length;
    return within(Number(stepped.toFixed(places)));
  };

  const read = (from: string): number | null => {
    if (parse) {
      return parse(from);
    }
    // With its unit too, as it is written in the field.
    const number = from.trim().replace(/\s*[a-z%°]+$/i, "");
    return number !== "" && Number.isFinite(Number(number))
      ? Number(number)
      : null;
  };

  const commit = () => {
    // Left as it was, so nothing changes by a value that is written shorter than it is.
    const next = typed === null || typed === text ? null : read(typed);
    if (next !== null) {
      set(
        precision === undefined
          ? snapped(next)
          : within(Number(next.toFixed(precision))),
      );
    }
    setTyped(null);
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (disabled || typed !== null || event.button !== 0) {
      return;
    }
    if (event.altKey && onReset) {
      event.preventDefault();
      onReset();
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    press.current = {
      x: event.clientX,
      from: value,
      at: value,
      dragged: false,
    };
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const drag = press.current;
    if (!drag) {
      return;
    }
    const moved = event.clientX - drag.x;
    if (!drag.dragged && Math.abs(moved) < DRAG_START) {
      return;
    }
    if (!drag.dragged) {
      drag.dragged = true;
      setDragging(true);
    }
    drag.x = event.clientX;
    const rate = isBounded
      ? (softMax - softMin) / event.currentTarget.offsetWidth
      : step / STEP_PIXELS;
    // A value typed past the soft range can be dragged back into it, not further out.
    const low = Math.min(softMin, drag.from);
    const high = Math.max(softMax, drag.from);
    drag.at = Math.min(
      high,
      Math.max(low, drag.at + moved * rate * (event.shiftKey ? FINE : 1)),
    );
    const next = snapped(drag.at);
    if (next !== value) {
      onChange(next);
    }
  };

  const onPointerUp = () => {
    const drag = press.current;
    press.current = null;
    setDragging(false);
    if (drag?.dragged) {
      onDone?.();
    } else if (drag) {
      setTyped(mixed ? "" : text);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (disabled || typed !== null || event.ctrlKey || event.metaKey) {
      return;
    }
    const way =
      event.key === "ArrowRight" || event.key === "ArrowUp"
        ? 1
        : event.key === "ArrowLeft" || event.key === "ArrowDown"
          ? -1
          : 0;
    if (way !== 0) {
      event.preventDefault();
      set(snapped(value + way * step * (event.shiftKey ? COARSE : 1)));
    } else if (event.key === "Enter") {
      event.preventDefault();
      setTyped(mixed ? "" : text);
    }
  };

  const showBar = bar && isBounded && !mixed && typed === null;
  const geometry = showBar
    ? barGeometry(value, softMin, softMax, origin)
    : null;
  const written = unit
    ? `${text}${TIGHT_UNIT.test(unit) ? "" : " "}${unit}`
    : text;
  const hasEdge =
    geometry !== null &&
    geometry.side !== "none" &&
    geometry.edgeAt > 0.5 &&
    geometry.edgeAt < 99.5;
  return (
    <div
      ref={field}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={label}
      aria-valuenow={value}
      // Left out, they are taken for 0 and 100.
      aria-valuemin={Number.isFinite(min) ? min : Math.min(value, -ENDLESS)}
      aria-valuemax={Number.isFinite(max) ? max : Math.max(value, ENDLESS)}
      aria-valuetext={mixed ? "Mixed" : written}
      aria-disabled={disabled || undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={cancel}
      onLostPointerCapture={cancel}
      onKeyDown={onKeyDown}
      className={cn(
        "group/field relative flex h-7 min-w-0 touch-none items-center gap-2 overflow-hidden rounded-sm border px-2 transition-[border-color,background-color] select-none focus-visible:focus-ring focus-visible:outline-none",
        disabled
          ? "border-line bg-field"
          : typed !== null
            ? "cursor-text border-ink bg-panel"
            : dragging
              ? "cursor-ew-resize border-ink bg-field"
              : "cursor-ew-resize border-line-control bg-field hover:border-ink-muted",
        className,
      )}
    >
      {geometry && (
        <>
          {geometry.width > 0 && (
            <span
              aria-hidden
              className={cn(
                "pointer-events-none absolute inset-y-0",
                disabled ? "bg-hover" : "bg-accent-soft",
                !disabled &&
                  hasEdge &&
                  (geometry.side === "right" ? "border-r" : "border-l"),
                !disabled &&
                  hasEdge &&
                  (dragging
                    ? "border-accent-ink"
                    : "border-accent-ink/40 group-hover/field:border-accent-ink/80"),
              )}
              style={{
                left: `${geometry.left}%`,
                width: `${geometry.width}%`,
              }}
            />
          )}
          {geometry.originAt !== null && (
            <span
              aria-hidden
              className="pointer-events-none absolute inset-y-1 w-px bg-line-control/70"
              style={{ left: `${geometry.originAt}%` }}
            />
          )}
        </>
      )}
      <span
        className={cn(
          "relative truncate text-label",
          typed !== null ? "max-w-[45%] shrink-0" : "min-w-0 flex-1",
          disabled ? "text-ink-faint" : "text-ink-muted",
        )}
      >
        {label}
      </span>
      {typed === null ? (
        <span
          className={cn(
            "relative mono-value whitespace-nowrap",
            disabled || mixed ? "text-ink-faint" : "text-ink",
          )}
        >
          {mixed ? "Mixed" : written}
        </span>
      ) : (
        <input
          autoFocus
          aria-label={label}
          inputMode="decimal"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          onFocus={(event) => event.target.select()}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              commit();
              field.current?.focus();
            } else if (event.key === "Escape") {
              event.stopPropagation();
              setTyped(null);
              field.current?.focus();
            }
          }}
          className="relative h-full min-w-0 flex-1 bg-transparent text-right mono-value text-ink outline-none"
        />
      )}
    </div>
  );
}
