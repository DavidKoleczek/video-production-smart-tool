import { Slider } from "@base-ui/react/slider";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Tooltip } from "@/components/ui/tooltip";
import { setSpeed, speed } from "@/features/stage/stage";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

const SLOWEST = 0.25;
const FASTEST = 3;
const STEP = 0.05;
const PRESETS = [0.25, 0.5, 1, 1.5, 2, 3];

/** One step slower or faster, without what adding fractions leaves behind. */
const stepped = (from: number, way: 1 | -1) =>
  Math.min(FASTEST, Math.max(SLOWEST, Number((from + way * STEP).toFixed(2))));

/** How fast the video, or a file in its place, plays here, which is no part of it. */
export function Speed() {
  const now = useStore(speed);
  const [isOpen, setOpen] = useState(false);
  // What plays starts again at each new speed, so a drag changes it only once it is over.
  const [dragged, setDragged] = useState<number | null>(null);
  const shown = dragged ?? now;
  const label = `Playback speed, ${now}x`;
  return (
    <Popover open={isOpen} onOpenChange={setOpen}>
      <Tooltip content="Playback speed">
        <PopoverTrigger
          render={
            <Button
              size="sm"
              aria-label={label}
              className={cn(
                "min-w-9 px-1 tabular-nums @max-3xs:hidden",
                now !== 1 && "text-accent-ink",
              )}
            />
          }
        >
          {now}x
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent label="Playback speed" align="center" className="w-60">
        <div className="flex flex-col gap-2 p-2">
          <output className="text-center mono-value">
            {shown.toFixed(2)}x
          </output>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              icon
              aria-label="Slower"
              disabled={now <= SLOWEST}
              onClick={() => setSpeed(stepped(now, -1))}
            >
              <Icon name="minus" />
            </Button>
            <Slider.Root
              value={shown}
              min={SLOWEST}
              max={FASTEST}
              step={STEP}
              onValueChange={(next) => setDragged(next)}
              onValueCommitted={(next) => {
                setDragged(null);
                setSpeed(next);
              }}
              className="flex-1"
            >
              <Slider.Control className="flex h-6 touch-none items-center px-1">
                <Slider.Track className="h-0.5 w-full bg-line-control">
                  <Slider.Indicator className="bg-accent" />
                  <Slider.Thumb
                    aria-label="Playback speed"
                    getAriaValueText={(_, value) => `${value}x`}
                    className="h-3 w-1.5 border border-ink bg-panel outline-none hover:bg-accent-soft has-focus-visible:focus-ring"
                  />
                </Slider.Track>
              </Slider.Control>
            </Slider.Root>
            <Button
              variant="secondary"
              size="sm"
              icon
              aria-label="Faster"
              disabled={now >= FASTEST}
              onClick={() => setSpeed(stepped(now, 1))}
            >
              <Icon name="add" />
            </Button>
          </div>
          <div className="grid grid-cols-6 gap-1">
            {PRESETS.map((preset) => (
              <Button
                key={preset}
                variant="secondary"
                size="sm"
                aria-label={`${preset}x`}
                aria-pressed={preset === now}
                onClick={() => {
                  setSpeed(preset);
                  setOpen(false);
                }}
                className="px-0 tabular-nums aria-pressed:border-accent-ink aria-pressed:bg-accent-soft"
              >
                {preset}
              </Button>
            ))}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
