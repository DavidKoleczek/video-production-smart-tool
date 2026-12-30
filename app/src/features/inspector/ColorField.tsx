import { useState } from "react";

import { Input } from "@/components/ui/field";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ValueField } from "@/components/ui/value-field";
import { colorsOf, isColor, parseColor } from "@/features/inspector/values";
import { video } from "@/features/video/video";
import { cn } from "@/lib/utils";

const MOST_RECENT = 14;
const OPAQUE = 255;

/** A color as it is over a checker, so one that lets things through looks it. */
function Swatch({ color, className }: { color: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "block shrink-0 rounded-sm border border-line-control",
        className,
      )}
      style={{
        background: `linear-gradient(${color}, ${color}), conic-gradient(var(--checker-a) 25%, var(--checker-b) 0 50%, var(--checker-a) 0 75%, var(--checker-b) 0) 0 0 / 8px 8px`,
      }}
    />
  );
}

/** A color: its swatch and hex, and behind them the system's picker, the hex to type, and the video's own colors. */
export function ColorField({
  label,
  value,
  onChange,
  disabled = false,
}: {
  label: string;
  /** Null for several that differ. */
  value: string | null;
  onChange: (color: string) => void;
  disabled?: boolean;
}) {
  const color = value !== null && isColor(value) ? value : null;
  return (
    <Popover>
      <PopoverTrigger
        disabled={disabled}
        aria-label={`${label}: ${color ?? value ?? "Mixed"}`}
        className="flex h-7 min-w-0 flex-1 cursor-default items-center gap-1.5 rounded-sm border border-line-control bg-field px-2 outline-none hover:border-ink-muted focus-visible:focus-ring disabled:border-line disabled:text-ink-faint aria-expanded:border-ink aria-expanded:bg-panel"
      >
        <span className="min-w-0 flex-1 truncate text-left text-label text-ink-muted">
          {label}
        </span>
        {color && <Swatch color={color} className="size-3.5" />}
        <span className={cn("mono-value", !color && "text-ink-faint")}>
          {color ? color.slice(1).toUpperCase() : (value ?? "Mixed")}
        </span>
      </PopoverTrigger>
      <PopoverContent label={label} className="w-56 p-2">
        <ColorPicker
          label={label}
          color={color ?? "#000000"}
          onChange={onChange}
        />
      </PopoverContent>
    </Popover>
  );
}

function ColorPicker({
  label,
  color,
  onChange,
}: {
  label: string;
  color: string;
  onChange: (color: string) => void;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  // Those there were as it opened, so they do not move about under the pointer as a color is picked.
  const [recent] = useState(() =>
    colorsOf(video.get()!.document).slice(0, MOST_RECENT),
  );
  const solid = color.slice(0, 7);
  const alpha = color.length === 9 ? parseInt(color.slice(7), 16) / OPAQUE : 1;
  const withAlpha = (next: string, share: number) =>
    share >= 1
      ? next
      : `${next}${Math.round(share * OPAQUE)
          .toString(16)
          .padStart(2, "0")}`;
  const isWrong = typed !== null && parseColor(typed) === null;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-1.5">
        <label className="relative block h-7 w-16 shrink-0 rounded-sm focus-within:focus-ring">
          <Swatch color={color} className="size-full" />
          <input
            type="color"
            aria-label={`Pick ${label.toLowerCase()}`}
            title="Pick a color"
            value={solid}
            onChange={(event) => onChange(withAlpha(event.target.value, alpha))}
            className="absolute inset-0 size-full cursor-pointer opacity-0"
          />
        </label>
        <Input
          aria-label={`${label} as hex`}
          aria-invalid={isWrong || undefined}
          spellCheck={false}
          value={typed ?? color}
          onFocus={(event) => event.target.select()}
          onChange={(event) => {
            setTyped(event.target.value);
            const next = parseColor(event.target.value);
            if (next) {
              onChange(next);
            }
          }}
          onBlur={() => setTyped(null)}
          className="mono-value"
        />
      </div>
      <ValueField
        label="Opacity"
        value={Math.round(alpha * 100)}
        min={0}
        max={100}
        unit="%"
        onChange={(next) => onChange(withAlpha(solid, next / 100))}
        className="h-7 px-2"
      />
      {recent.length > 0 && (
        <div>
          <p className="pb-1 text-caption text-ink-muted">In this video</p>
          <div className="grid grid-cols-7 gap-1">
            {recent.map((each) => (
              <button
                key={each}
                type="button"
                title={each}
                aria-label={each}
                aria-pressed={each === color}
                onClick={() => onChange(each)}
                className="rounded-sm focus-visible:focus-ring focus-visible:outline-none aria-pressed:focus-ring"
              >
                <Swatch color={each} className="h-5 w-full" />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
