import { Tooltip } from "@/components/ui/tooltip";
import type { Reference } from "@/connection/api";
import { numbersLabel } from "@/features/feedback/frames";
import { MarksThumb } from "@/features/feedback/MarksThumb";
import { RemoveButton } from "@/features/feedback/ReferenceChips";
import { useHinting } from "@/features/feedback/useHinting";
import { useDocument } from "@/features/video/video";
import { cn } from "@/lib/utils";
import { timecode } from "@/timeline/time";

/** The number of a mark, as it is on the frame, wherever else the mark is spoken of. */
export function MarkNumber({
  children,
  className,
}: {
  children: string | number;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-grid h-4 min-w-4 shrink-0 place-items-center rounded-sm bg-mark px-1 mono-annotation tracking-normal text-on-mark",
        className,
      )}
    >
      {children}
    </span>
  );
}

/** A frame that is marked: what was drawn on it, the numbers of its marks from `first` on, and when it is. */
export function FrameChip({
  frame,
  first,
  numbered = true,
  onPress,
  onRemove,
}: {
  frame: Reference;
  first: number;
  /** Whether it shows those numbers, for where nothing under it does. */
  numbered?: boolean;
  onPress: () => void;
  onRemove?: () => void;
}) {
  const { fps } = useDocument();
  const { enter, leave } = useHinting([frame]);
  const { marks, start, label } = frame;
  const time = start === null ? label : timecode(start, fps);
  const numbers = numbersLabel(first, marks.length);
  return (
    <span
      onPointerEnter={enter}
      onPointerLeave={leave}
      className={cn(
        "inline-flex h-6 max-w-full min-w-0 items-stretch overflow-hidden rounded-sm border bg-panel text-ink",
        onRemove ? "border-line-control" : "border-line",
      )}
    >
      <Tooltip side="top" content="Click to go to it">
        <button
          type="button"
          aria-label={`${marks.length > 1 ? "Marks" : "Mark"} ${numbers} at ${time}`}
          onClick={onPress}
          className="flex min-w-0 cursor-default items-center gap-1.5 pr-1.5 hover:bg-hover focus-visible:focus-ring focus-visible:outline-none focus-visible:ring-inset"
        >
          <MarksThumb marks={marks} className="h-full border-0 border-r" />
          {numbered && <MarkNumber>{numbers}</MarkNumber>}
          <span className="mono-annotation">{time}</span>
        </button>
      </Tooltip>
      {onRemove && (
        <RemoveButton
          name={`the marks at ${time}`}
          onClick={() => {
            leave();
            onRemove();
          }}
        />
      )}
    </span>
  );
}
