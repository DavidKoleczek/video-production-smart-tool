import { useId, type KeyboardEvent } from "react";

import { Input } from "@/components/ui/field";
import { Segmented } from "@/components/ui/segmented";
import { RATE_PROBLEM, RATES, readRate } from "@/features/videos/rates";
import { cn } from "@/lib/utils";

/** Frames a second: the usual rates to press, and a field for any other, which says when a video can't have it. */
export function RateField({
  text,
  onType,
  onPick = onType,
  onBlur,
  onKeyDown,
  size = "md",
}: {
  /** The rate as it is written, right or not. */
  text: string;
  onType: (text: string) => void;
  /** Takes one of the usual rates as it is pressed; `onType` does when left out. */
  onPick?: (text: string) => void;
  onBlur?: () => void;
  onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
  size?: "sm" | "md";
}) {
  const id = useId();
  const rate = readRate(text);
  return (
    <div>
      <div
        className={cn(
          "flex items-center justify-between gap-2",
          size === "sm" ? "h-5" : "mb-1.5",
        )}
      >
        <label
          htmlFor={id}
          className={cn("text-label", size === "sm" && "text-ink-muted")}
        >
          Frame rate
        </label>
        {rate === null && (
          <span
            role="alert"
            id={`${id}-problem`}
            className="text-caption text-danger"
          >
            {RATE_PROBLEM}
          </span>
        )}
      </div>
      <div className={cn("flex", size === "sm" ? "gap-1.5" : "gap-2")}>
        <Segmented
          label="Usual frame rates"
          full
          size={size}
          value={RATES.find((each) => Number(each) === rate) ?? null}
          onChange={onPick}
          options={RATES.map((value) => ({ value, label: value }))}
          className="flex-1"
        />
        <div
          className={cn("relative shrink-0", size === "sm" ? "w-20" : "w-24")}
        >
          <Input
            id={id}
            value={text}
            inputMode="decimal"
            autoComplete="off"
            spellCheck={false}
            aria-invalid={rate === null}
            aria-describedby={rate === null ? `${id}-problem` : undefined}
            onChange={(event) => onType(event.target.value)}
            onFocus={(event) => event.target.select()}
            onBlur={onBlur}
            onKeyDown={onKeyDown}
            className={cn("h-full pr-7 mono-value", size === "sm" && "pl-1.5")}
          />
          <span
            aria-hidden
            className="pointer-events-none absolute inset-y-0 right-1.5 flex items-center text-label text-ink-muted"
          >
            fps
          </span>
        </div>
      </div>
    </div>
  );
}
