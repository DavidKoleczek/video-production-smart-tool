import { useEffect, useRef, useState } from "react";

import { Tooltip } from "@/components/ui/tooltip";
import type { Store } from "@/lib/store";
import { cn } from "@/lib/utils";
import { parseTime, timecode } from "@/timeline/time";

/** A time as text, written into the page as it changes, so nothing renders for the frames that play. */
export function RunningTime({
  clock,
  fps,
  className,
}: {
  clock: Store<number>;
  fps: number;
  className?: string;
}) {
  const text = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const write = () => {
      const now = timecode(clock.get(), fps);
      if (text.current && text.current.textContent !== now) {
        text.current.textContent = now;
      }
    };
    write();
    return clock.subscribe(write);
  }, [clock, fps]);
  return <span ref={text} className={className} />;
}

const FACE =
  "h-7 w-28 rounded-sm border px-1.5 text-left mono-timecode outline-none";

/** Where playback is. A click types another time, as a timecode or in seconds. */
export function Timecode({
  clock,
  fps,
  onSeek,
  className,
}: {
  clock: Store<number>;
  fps: number;
  onSeek: (time: number) => void;
  className?: string;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  const face = useRef<HTMLButtonElement>(null);
  const isWrong =
    typed !== null && typed.trim() !== "" && parseTime(typed, fps) === null;
  if (typed === null) {
    return (
      <Tooltip content="Type a time, such as 0:04:12 or 4.5">
        <button
          ref={face}
          type="button"
          aria-label="Time. Type another to go there"
          onClick={() => setTyped(timecode(clock.get(), fps))}
          className={cn(
            FACE,
            "cursor-text border-transparent text-ink hover:border-line-control focus-visible:focus-ring",
            className,
          )}
        >
          <RunningTime clock={clock} fps={fps} />
        </button>
      </Tooltip>
    );
  }
  const close = (seek: boolean) => {
    const time = seek ? parseTime(typed, fps) : null;
    if (time !== null) {
      onSeek(time);
    }
    setTyped(null);
  };
  return (
    <input
      autoFocus
      aria-label="Go to time"
      aria-invalid={isWrong || undefined}
      value={typed}
      onChange={(event) => setTyped(event.target.value)}
      onFocus={(event) => event.target.select()}
      onBlur={() => close(false)}
      onKeyDown={(event) => {
        if (event.key === "Enter" && !isWrong) {
          close(true);
        } else if (event.key === "Escape") {
          event.stopPropagation();
          close(false);
        }
      }}
      className={cn(
        FACE,
        "bg-panel text-ink",
        isWrong ? "border-danger" : "border-ink",
        className,
      )}
    />
  );
}
