import { useRef, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Icon, type IconName } from "@/components/ui/icon";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Tooltip } from "@/components/ui/tooltip";
import { FILLS } from "@/features/timeline/looks";
import { keysLabel } from "@/lib/keys";
import { cn } from "@/lib/utils";
import type { LabelColor } from "@/timeline/labels";

export type HeadTone = "neutral" | "accent" | "danger" | LabelColor;

function badgeClass(tone: HeadTone): { badge: string; icon: string } {
  if (tone === "neutral") {
    return {
      badge: "border-line bg-field text-ink",
      icon: "text-ink-muted",
    };
  }
  if (tone === "accent") {
    return {
      badge: "border-accent-ink/40 bg-accent-soft text-ink",
      icon: "text-accent-ink",
    };
  }
  if (tone === "danger") {
    return {
      badge: "border-danger/40 bg-danger-soft text-danger",
      icon: "text-danger",
    };
  }
  return {
    badge: cn(
      "border-line-control text-on-pastel dark:border-transparent",
      FILLS[tone],
    ),
    icon: "text-on-pastel",
  };
}

/**
 * What the inspector is about: its kind badge, location tag, prominent name, contextual subtitle, and quick actions.
 */
export function Head({
  icon,
  kind,
  tone = "neutral",
  tag,
  status,
  subtitle,
  onClear,
  aside,
  children,
}: {
  icon: IconName;
  /** Exact sentence-case kind of thing being inspected, such as "Video clip" or "Audio track". */
  kind: string;
  /** Pastel label color for clips and scenes, or neutral/accent/danger chrome. */
  tone?: HeadTone;
  /** Short mono locator, such as a track tag ("V1", "A1"). */
  tag?: string;
  /** Quiet state word shown beside the badge, such as "Off". */
  status?: string;
  /** One-line context under the name, such as source file and timing. */
  subtitle?: ReactNode;
  /** Clears the current selection back to the video settings. */
  onClear?: () => void;
  aside?: ReactNode;
  children: ReactNode;
}) {
  const styles = badgeClass(tone);
  return (
    <header className="flex shrink-0 flex-col gap-1 border-b border-line bg-panel px-3 py-2">
      <div className="flex min-h-5 items-center gap-1.5">
        <span
          className={cn(
            "inline-flex h-5 max-w-full shrink-0 items-center gap-1 rounded-sm border px-1.5 text-caption font-medium",
            styles.badge,
          )}
        >
          <Icon name={icon} className={cn("size-3", styles.icon)} />
          <span className="truncate">{kind}</span>
        </span>
        {tag && (
          <span className="shrink-0 rounded-sm border border-line bg-field px-1 py-px mono-annotation text-ink-muted">
            {tag}
          </span>
        )}
        {status && (
          <span className="truncate text-caption text-ink-muted">{status}</span>
        )}
        <span className="min-w-1 flex-1" />
        {onClear && (
          <Tooltip content="Back to video" keys={keysLabel("Escape")}>
            <Button
              size="sm"
              icon
              aria-label="Clear selection"
              onClick={onClear}
              className="-my-0.5 -mr-1 text-ink-muted hover:text-ink"
            >
              <Icon name="close" className="size-3.5" />
            </Button>
          </Tooltip>
        )}
      </div>
      <div className="flex min-w-0 items-center gap-1">
        <div className="flex min-w-0 flex-1 items-center">{children}</div>
        {aside && (
          <div className="flex shrink-0 items-center gap-0.5">{aside}</div>
        )}
      </div>
      {subtitle && (
        <p className="truncate text-caption text-ink-muted">{subtitle}</p>
      )}
    </header>
  );
}

/** A name to write over, styled as the inspector's heading with a clear rename affordance on hover. */
export function NameField({
  label,
  value,
  placeholder,
  onChange,
}: {
  label: string;
  value: string;
  /** What it is called without one of its own. */
  placeholder: string;
  onChange: (name: string) => void;
}) {
  const before = useRef<string | null>(null);
  return (
    <div className="group/name relative -ml-1.5 flex min-w-0 flex-1 items-center">
      <input
        aria-label={label}
        title="Click to rename"
        value={value}
        placeholder={placeholder}
        spellCheck={false}
        onFocus={() => {
          before.current = value;
        }}
        onBlur={() => {
          before.current = null;
        }}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.stopPropagation();
            event.currentTarget.blur();
          } else if (event.key === "Escape") {
            event.stopPropagation();
            if (before.current !== null && before.current !== value) {
              onChange(before.current);
            }
            event.currentTarget.blur();
          }
        }}
        className="h-7 w-full min-w-0 truncate rounded-sm border border-transparent bg-transparent pr-6 pl-1.5 text-title text-ink outline-none group-hover/name:border-line-control group-hover/name:bg-field/60 placeholder:text-ink focus:border-ink focus:bg-panel focus:pr-1.5 focus:placeholder:text-ink-faint focus-visible:focus-ring"
      />
      <Icon
        name="rename"
        className="pointer-events-none absolute right-1.5 size-3.5 text-ink-muted opacity-0 transition-opacity group-focus-within/name:opacity-0 group-hover/name:opacity-100"
      />
    </div>
  );
}

export function HeadTitle({ children }: { children: ReactNode }) {
  return <h2 className="truncate text-title text-ink">{children}</h2>;
}

const LABELS: { color: LabelColor; name: string; fill: string }[] = [
  { color: "blue", name: "Blue", fill: "bg-pastel-blue" },
  { color: "lilac", name: "Lilac", fill: "bg-pastel-lilac" },
  { color: "rose", name: "Rose", fill: "bg-pastel-rose" },
  { color: "peach", name: "Peach", fill: "bg-pastel-peach" },
  { color: "butter", name: "Butter", fill: "bg-pastel-butter" },
  { color: "mint", name: "Mint", fill: "bg-pastel-mint" },
  { color: "sage", name: "Sage", fill: "bg-pastel-sage" },
  { color: "stone", name: "Stone", fill: "bg-pastel-stone" },
];

/** The label something has on the timeline, and the others it can have. */
export function LabelButton({
  shown,
  own,
  hasOwn = own !== null,
  onChange,
}: {
  /** The color it shows with, or null when multiple selected items differ. */
  shown: LabelColor | null;
  /** The color explicitly set on all selected items; null when automatic or mixed. */
  own: LabelColor | null;
  /** Whether any selected item has a custom label that can be cleared. */
  hasOwn?: boolean;
  onChange: (color: LabelColor | null) => void;
}) {
  const now = shown ? LABELS.find(({ color }) => color === shown) : null;
  return (
    <Popover>
      <Tooltip content="Label color">
        <PopoverTrigger
          render={
            <Button
              size="sm"
              icon
              aria-label={`Label: ${now ? now.name : "Mixed"}`}
            />
          }
        >
          {now ? (
            <span
              className={cn(
                "block size-3.5 rounded-[2px] border border-line-control",
                now.fill,
              )}
            />
          ) : (
            <span className="grid size-3.5 grid-cols-2 grid-rows-2 overflow-hidden rounded-[2px] border border-line-control">
              <span className="bg-pastel-blue" />
              <span className="bg-pastel-lilac" />
              <span className="bg-pastel-mint" />
              <span className="bg-pastel-peach" />
            </span>
          )}
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent label="Label color" className="p-2">
        <div className="grid grid-cols-4 gap-1">
          {LABELS.map(({ color, name, fill }) => (
            <button
              key={color}
              type="button"
              title={name}
              aria-label={name}
              aria-pressed={own === color}
              onClick={() => onChange(color)}
              className="grid size-7 place-items-center rounded-sm border border-transparent hover:bg-hover focus-visible:focus-ring focus-visible:outline-none aria-pressed:border-accent-ink aria-pressed:bg-accent-soft"
            >
              <span
                className={cn(
                  "grid size-4 place-items-center rounded-[2px] border border-line-control",
                  fill,
                )}
              >
                {own === color && (
                  <Icon name="check" className="size-3 text-on-pastel" />
                )}
              </span>
            </button>
          ))}
        </div>
        <Button
          size="sm"
          disabled={!hasOwn}
          onClick={() => onChange(null)}
          className="mt-1.5 w-full"
        >
          Use its own
        </Button>
      </PopoverContent>
    </Popover>
  );
}
