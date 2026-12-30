import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { Tooltip } from "@/components/ui/tooltip";
import { ValueField } from "@/components/ui/value-field";
import { levels, setVolume, volume } from "@/features/stage/stage";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

/** How loud the person hears the video, which is no part of it. */
export function Volume() {
  const now = useStore(volume);
  const [before, setBefore] = useState(1);
  const label = now === 0 ? "Listening volume, muted" : "Listening volume";
  return (
    <Popover>
      <Tooltip content={label}>
        <PopoverTrigger
          render={
            <Button
              size="sm"
              icon
              aria-label={label}
              className="@max-xs:hidden"
            />
          }
        >
          <Icon name={now === 0 ? "speaker-off" : "speaker"} />
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent label="Listening volume" align="center" className="w-56">
        <div className="flex flex-col gap-2 p-2">
          <ValueField
            label="Volume"
            value={Math.round(now * 100)}
            min={0}
            max={100}
            unit="%"
            onChange={(next) => setVolume(next / 100)}
          />
          <Switch
            checked={now === 0}
            onChange={(muted) => {
              if (muted) {
                setBefore(now);
              }
              setVolume(muted ? 0 : before || 1);
            }}
          >
            Mute
          </Switch>
          <p className="text-caption text-ink-muted">
            Only for listening here. The video keeps its own levels.
          </p>
        </div>
      </PopoverContent>
    </Popover>
  );
}

const QUIETEST_DB = -48;
// How far a bar falls each second, so a peak is seen after it is heard.
const FALL_PER_SECOND = 1.6;
const CLIPPED_MS = 1200;

/** How much of the bar a sample's level fills, by how loud it sounds. */
function lengthOf(level: number): number {
  return level <= 0
    ? 0
    : Math.min(1, Math.max(0, 1 - (20 * Math.log10(level)) / QUIETEST_DB));
}

/** How loud the video is now, on the left and the right. Drawn into the page, since it changes with every frame. */
export function Meter() {
  const bars = useRef<(HTMLSpanElement | null)[]>([]);
  const [clipped, setClipped] = useState(false);

  useEffect(() => {
    const shown = [0, 0];
    let last = 0;
    let frame = 0;
    let over: ReturnType<typeof setTimeout> | undefined;
    const draw = (now: number) => {
      const { left, right } = levels.get();
      const fall = last === 0 ? 0 : ((now - last) / 1000) * FALL_PER_SECOND;
      last = now;
      [left, right].forEach((level, side) => {
        shown[side] = Math.max(lengthOf(level), shown[side] - fall, 0);
        const bar = bars.current[side];
        if (bar) {
          bar.style.scale = `${shown[side]} 1`;
        }
      });
      const goes = left > 0 || right > 0 || shown[0] > 0 || shown[1] > 0;
      frame = goes ? requestAnimationFrame(draw) : 0;
      last = goes ? last : 0;
    };
    const stop = levels.subscribe(() => {
      const { left, right } = levels.get();
      if (Math.max(left, right) >= 1) {
        setClipped(true);
        clearTimeout(over);
        over = setTimeout(() => setClipped(false), CLIPPED_MS);
      }
      frame ||= requestAnimationFrame(draw);
    });
    return () => {
      stop();
      cancelAnimationFrame(frame);
      clearTimeout(over);
    };
  }, []);

  return (
    <div className="relative w-14 @max-md:hidden">
      <div aria-hidden className="flex flex-col gap-0.5">
        {[0, 1].map((side) => (
          <span key={side} className="block h-1 overflow-hidden bg-ink/12">
            <span
              ref={(element) => {
                bars.current[side] = element;
              }}
              className={cn(
                "block h-full origin-left scale-x-0",
                clipped ? "bg-danger" : "bg-ink-muted",
              )}
            />
          </span>
        ))}
      </div>
      <span
        role="status"
        className="absolute inset-x-0 top-full pt-0.5 text-center text-caption text-danger"
      >
        {clipped ? "Too loud" : ""}
      </span>
    </div>
  );
}
