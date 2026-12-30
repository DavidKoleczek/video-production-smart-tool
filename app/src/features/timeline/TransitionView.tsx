import { Icon } from "@/components/ui/icon";
import type { Transition } from "@/connection/api";
import { select } from "@/features/editor/editor";
import { openPane } from "@/features/editor/ui";
import { cn } from "@/lib/utils";
import { lengthLabel } from "@/timeline/time";

const HANDLE =
  "pointer-events-none absolute top-1/2 h-4 w-1 -translate-y-1/2 bg-accent-ink";

/** A transition over the cut it is on, as wide as it is long. */
export function TransitionView({
  id,
  name,
  duration,
  align,
  left,
  width,
  top,
  height,
  isPicked,
  problem,
}: {
  id: string;
  name: string;
  duration: number;
  align: Transition["align"];
  left: number;
  width: number;
  top: number;
  height: number;
  isPicked: boolean;
  problem: string | null;
}) {
  const isWide = width >= 72;
  return (
    <div
      data-transition={id}
      role="button"
      tabIndex={0}
      aria-pressed={isPicked}
      aria-label={`${name}, transition, ${lengthLabel(duration)}`}
      title={problem ?? name}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          select("transition", [id]);
          openPane("inspector");
        }
      }}
      className="absolute z-20"
      style={{ left, top, width, height }}
    >
      <div className="absolute inset-0 overflow-clip border border-line-control bg-panel text-ink">
        <svg
          aria-hidden
          viewBox="0 0 2 1"
          preserveAspectRatio="none"
          className="absolute inset-0 size-full fill-current opacity-15"
        >
          {align !== "start" && <path d="M0 0L1 0.5L0 1z" />}
          {align !== "end" && <path d="M2 0L1 0.5L2 1z" />}
          {align === "start" && <path d="M0 0v1l1-0.5z" />}
          {align === "end" && <path d="M2 0v1l-1-0.5z" />}
        </svg>
        <span
          className={cn(
            "absolute inset-0 flex items-center gap-1 px-1.5",
            !isWide && "justify-center px-0",
          )}
        >
          {width >= 14 && (
            <Icon
              name={problem ? "warning" : "transition"}
              className={width < 20 ? "size-3" : undefined}
            />
          )}
          {isWide && (
            <span className="min-w-0 truncate text-caption">{name}</span>
          )}
        </span>
      </div>
      {isPicked && (
        <>
          <span
            aria-hidden
            className="pointer-events-none absolute -inset-0.5 border border-accent-ink"
          />
          {align !== "start" && (
            <span aria-hidden className={cn(HANDLE, "-left-1")} />
          )}
          {align !== "end" && (
            <span aria-hidden className={cn(HANDLE, "-right-1")} />
          )}
        </>
      )}
    </div>
  );
}
