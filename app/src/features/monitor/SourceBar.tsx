import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";

import type { Asset, Peaks } from "@/connection/api";
import { peaksOf } from "@/features/assets/assets";
import { markPart, type Part } from "@/features/monitor/sources";
import { blankContext, useSize } from "@/lib/canvas";
import type { Store } from "@/lib/store";
import { cn } from "@/lib/utils";
import { timecode } from "@/timeline/time";

// How near an end of the part the pointer takes hold of it.
const GRAB = 6;
const BAR = 2;
const GAP = 1;

/** Draw how loud a file is over its length, the marked part in ink and the rest faint. */
function draw(
  canvas: HTMLCanvasElement,
  size: { width: number; height: number },
  { rate, peaks }: Peaks,
  length: number,
  [from, to]: [number, number],
) {
  const context = blankContext(canvas, size);
  const style = getComputedStyle(canvas);
  const ink = style.getPropertyValue("--ink-muted");
  const faint = style.getPropertyValue("--line-control");
  const middle = size.height / 2;
  for (let x = 0; x < size.width; x += BAR + GAP) {
    const start = (x / size.width) * length;
    const end = ((x + BAR + GAP) / size.width) * length;
    let loudest = 0;
    for (
      let index = Math.floor(start * rate);
      index < Math.min(peaks.length, Math.ceil(end * rate));
      index += 1
    ) {
      loudest = Math.max(loudest, peaks[index]);
    }
    const height = Math.max(1, Math.min(1, loudest) * (size.height - 4));
    const isIn = start >= from && start < to;
    context.fillStyle = isIn ? ink : faint;
    context.globalAlpha = isIn ? 1 : 0.5;
    context.fillRect(x, middle - height / 2, BAR, height);
  }
}

/** A file from its start to its end: how loud it is, the part that is marked, and where it plays. */
export function SourceBar({
  asset,
  length,
  clock,
  part,
  fps,
  onSeek,
  className,
}: {
  asset: Asset;
  length: number;
  clock: Store<number>;
  part: Part;
  fps: number;
  onSeek: (time: number) => void;
  className?: string;
}) {
  const [peaks, setPeaks] = useState<Peaks | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const needle = useRef<HTMLDivElement>(null);
  const holding = useRef<"from" | "to" | "time" | null>(null);
  const size = useSize(box);
  const theme = useTheme();
  const from = part.from ?? 0;
  const to = part.to ?? length;
  const isMarked = part.from !== null || part.to !== null;

  useEffect(() => {
    let isGone = false;
    if (asset.has_audio || asset.kind === "audio") {
      void peaksOf(asset).then((read) => {
        if (!isGone) {
          setPeaks(read);
        }
      });
    }
    return () => {
      isGone = true;
    };
  }, [asset]);

  useEffect(() => {
    if (peaks && canvas.current && size.width > 0) {
      draw(canvas.current, size, peaks, length, [from, to]);
    }
  }, [peaks, size, length, from, to, theme]);

  // Moved in the page rather than rendered, since it goes on with every frame that plays.
  useEffect(() => {
    const move = () => {
      if (needle.current) {
        needle.current.style.left = `${(clock.get() / length) * 100}%`;
      }
    };
    move();
    return clock.subscribe(move);
  }, [clock, length]);

  const timeAt = (event: PointerEvent) => {
    const { left, width } = box.current!.getBoundingClientRect();
    return Math.min(1, Math.max(0, (event.clientX - left) / width)) * length;
  };
  const go = (event: PointerEvent) => {
    const time = timeAt(event);
    if (holding.current === "from" || holding.current === "to") {
      markPart(asset.path, holding.current, time, fps);
    }
    onSeek(time);
  };
  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0) {
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    const near = (time: number | null) =>
      time !== null &&
      Math.abs((time - timeAt(event)) / length) * size.width <= GRAB;
    holding.current = near(part.from) ? "from" : near(part.to) ? "to" : "time";
    go(event);
  };
  const end = () => {
    holding.current = null;
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const way =
      event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (way !== 0) {
      event.preventDefault();
      event.stopPropagation();
      onSeek(clock.get() + way * (event.shiftKey ? 1 : 1 / fps));
    }
  };

  const at = (time: number) => `${(time / length) * 100}%`;
  return (
    <div
      ref={box}
      role="slider"
      tabIndex={0}
      aria-label="Position in the file"
      aria-valuemin={0}
      aria-valuemax={length}
      aria-valuenow={0}
      aria-valuetext={
        isMarked
          ? `Marked from ${timecode(from, fps)} to ${timecode(to, fps)}`
          : "All of it"
      }
      onPointerDown={onPointerDown}
      onPointerMove={(event) => holding.current && go(event)}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
      onKeyDown={onKeyDown}
      className={cn(
        "relative cursor-pointer touch-none rounded-sm bg-panel focus-visible:focus-ring focus-visible:outline-none",
        className,
      )}
    >
      {isMarked && (
        <div
          aria-hidden
          className="absolute inset-y-0 border-x-2 border-accent-ink bg-accent-soft"
          style={{ left: at(from), width: at(to - from) }}
        />
      )}
      <canvas
        ref={canvas}
        aria-hidden
        className="pointer-events-none absolute inset-0 size-full"
      />
      <div
        ref={needle}
        aria-hidden
        className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-accent"
      />
    </div>
  );
}

/** The theme in effect, for what is drawn on a canvas, which does not follow it by itself. */
function useTheme(): string | undefined {
  const [theme, setTheme] = useState(document.documentElement.dataset.theme);
  useEffect(() => {
    const watcher = new MutationObserver(() =>
      setTheme(document.documentElement.dataset.theme),
    );
    watcher.observe(document.documentElement, {
      attributeFilter: ["data-theme"],
    });
    return () => watcher.disconnect();
  }, []);
  return theme;
}
