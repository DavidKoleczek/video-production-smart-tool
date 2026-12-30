import type { ReactNode } from "react";

import { Icon } from "@/components/ui/icon";
import { Tooltip } from "@/components/ui/tooltip";
import { KeyButton, KeyLine } from "@/features/inspector/KeyControls";
import { isChanged, resetSlots, type Slot } from "@/features/inspector/slots";
import { cn } from "@/lib/utils";
import { isAnimated } from "@/timeline/animate";

/** The shared 3-column inspector row grid: control, keyframe action, and reset action. */
export const ROW_GRID =
  "grid grid-cols-[minmax(0,1fr)_1.25rem_1.25rem] items-center gap-x-1";

/**
 * One value, or a few that belong together, on the grid every row of the inspector keeps to: the control, then a place
 * for its key and one for its reset, which stay empty rather than closing up when there is nothing to put there.
 */
export function Row({
  slots,
  label,
  keyed = false,
  wide = false,
  aside,
  children,
}: {
  slots: Slot[];
  label: string;
  /** Whether it can change over time. One that already does can be changed back even when it should not. */
  keyed?: boolean;
  /** For a control that takes the whole width, under its label. */
  wide?: boolean;
  /** What shows at the end of the label of a wide one. */
  aside?: ReactNode;
  children: ReactNode;
}) {
  const animated = slots.some(({ parts }) =>
    parts.some(({ value }) => isAnimated(value)),
  );
  const changed = slots.some(isChanged);
  return (
    <div>
      <div className={cn(ROW_GRID, wide && "gap-y-1")}>
        {wide ? (
          <div className="flex h-5 min-w-0 items-center justify-between gap-2 text-label text-ink-muted">
            <span className="truncate">{label}</span>
            {aside && (
              <span className="mono-annotation whitespace-nowrap">{aside}</span>
            )}
          </div>
        ) : (
          <div className="flex min-w-0 gap-1">{children}</div>
        )}
        {keyed || animated ? (
          <KeyButton slots={slots} label={label} />
        ) : (
          <span />
        )}
        {changed ? (
          <ResetButton label={label} onClick={() => resetSlots(slots, label)} />
        ) : (
          <span />
        )}
        {wide && <div className="col-span-3 min-w-0">{children}</div>}
      </div>
      {animated && <KeyLine slots={slots} label={label} />}
    </div>
  );
}

export function ResetButton({
  label,
  onClick,
  className,
}: {
  label: string;
  onClick: () => void;
  className?: string;
}) {
  return (
    <Tooltip content="Reset">
      <button
        type="button"
        aria-label={`Reset ${label.toLowerCase()}`}
        onClick={onClick}
        className={cn(
          "grid size-5 cursor-default place-items-center rounded-sm text-ink-muted hover:bg-hover hover:text-ink focus-visible:focus-ring focus-visible:outline-none",
          className,
        )}
      >
        <Icon name="reset" className="size-3.5" />
      </button>
    </Tooltip>
  );
}
