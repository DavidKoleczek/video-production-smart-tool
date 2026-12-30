import { useRef, type KeyboardEvent } from "react";

import { cn } from "@/lib/utils";

export type InspectorTab<Value extends string> = {
  id: Value;
  label: string;
  /** Quiet count shown beside the label, such as applied effects. */
  count?: number;
  /** Subtle indicator that an inactive tab contains non-default values. */
  changed?: boolean;
};

/**
 * Underline tab bar directly beneath the inspector header, switching between a clip's property categories with full
 * keyboard arrow navigation.
 */
export function InspectorTabs<Value extends string>({
  label,
  value,
  tabs,
  onChange,
}: {
  label: string;
  value: Value;
  tabs: InspectorTab<Value>[];
  onChange: (next: Value) => void;
}) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  const move = (index: number) => {
    const next = (index + tabs.length) % tabs.length;
    onChange(tabs[next].id);
    buttons.current[next]?.focus();
  };

  const onKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    if (event.key === "ArrowRight") {
      event.preventDefault();
      move(index + 1);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      move(index - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      move(0);
    } else if (event.key === "End") {
      event.preventDefault();
      move(tabs.length - 1);
    }
  };

  return (
    <div
      role="tablist"
      aria-label={label}
      className="flex h-8 shrink-0 items-stretch border-b border-line bg-panel px-2"
    >
      {tabs.map((tab, index) => {
        const active = tab.id === value;
        return (
          <button
            key={tab.id}
            ref={(element) => {
              buttons.current[index] = element;
            }}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(tab.id)}
            onKeyDown={(event) => onKeyDown(event, index)}
            className={cn(
              "relative flex min-w-0 flex-1 cursor-default items-center justify-center gap-1 rounded-sm px-1 text-label whitespace-nowrap transition-colors select-none focus-visible:focus-ring focus-visible:outline-none",
              active ? "text-ink" : "text-ink-muted hover:text-ink",
            )}
          >
            <span className="truncate">{tab.label}</span>
            {tab.count !== undefined && tab.count > 0 && (
              <span
                className={cn(
                  "shrink-0 rounded-sm px-1 py-px mono-annotation",
                  active
                    ? "bg-accent-soft text-accent-ink"
                    : "bg-field text-ink-muted",
                )}
              >
                {tab.count}
              </span>
            )}
            {!active && tab.changed && (
              <span
                aria-hidden
                className="size-1.5 shrink-0 rounded-full bg-accent-ink"
              />
            )}
            {active && (
              <span
                aria-hidden
                className="pointer-events-none absolute inset-x-1 bottom-0 h-0.5 bg-accent-ink"
              />
            )}
          </button>
        );
      })}
    </div>
  );
}
