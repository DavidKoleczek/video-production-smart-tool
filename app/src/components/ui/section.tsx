import type { ReactNode } from "react";

import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";

/** A part of a pane that opens and closes under its title, with whatever sits at the right of its header. */
export function Section({
  title,
  changed = false,
  badge,
  summary,
  open,
  onOpenChange,
  aside,
  className,
  children,
}: {
  title: string;
  /** True when a value inside differs from its default, shown as a quiet dot beside the title. */
  changed?: boolean;
  /** Quiet count or state shown beside the title whether open or closed. */
  badge?: ReactNode;
  /** Short readout shown at the right of the header while the section is closed. */
  summary?: ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  aside?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={cn("border-b border-line", className)}>
      <header className="flex h-8 items-center gap-1.5 pr-2 pl-3">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => onOpenChange(!open)}
          className="-ml-1 flex h-full min-w-0 flex-1 cursor-default items-center gap-1.5 rounded-sm px-1 text-left text-label text-ink transition-colors hover:bg-hover/60 focus-visible:focus-ring focus-visible:outline-none"
        >
          <Icon
            name="chevron"
            className={cn(
              "size-3.5 shrink-0 text-ink-muted transition-transform",
              !open && "-rotate-90",
            )}
          />
          <span className="truncate">{title}</span>
          {changed && (
            <span
              aria-hidden
              className="size-1.5 shrink-0 rounded-full bg-accent-ink"
            />
          )}
          {badge !== undefined && badge !== null && (
            <span className="shrink-0 mono-annotation text-ink-muted">
              {badge}
            </span>
          )}
          {!open && summary !== undefined && summary !== null && (
            <span className="min-w-0 flex-1 truncate text-right mono-annotation text-ink-muted">
              {summary}
            </span>
          )}
        </button>
        {aside}
      </header>
      {open && <div className="px-3 pb-3">{children}</div>}
    </section>
  );
}
