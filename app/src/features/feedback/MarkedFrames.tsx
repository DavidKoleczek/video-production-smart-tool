import { useEffect, useRef } from "react";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tooltip } from "@/components/ui/tooltip";
import type { Mark, Reference } from "@/connection/api";
import { draft, marked } from "@/features/feedback/draft";
import { MarkNumber } from "@/features/feedback/FrameChip";
import { numbersFrom, type Place } from "@/features/feedback/frames";
import {
  addToMessage,
  clearMarks,
  goToFrame,
  goToMark,
  marking,
  pickMark,
  removePicked,
} from "@/features/feedback/marks";
import { MarksThumb } from "@/features/feedback/MarksThumb";
import { markName } from "@/features/feedback/shapes";
import { useHinting } from "@/features/feedback/useHinting";
import { useDocument } from "@/features/video/video";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { timecode } from "@/timeline/time";

/**
 * The frames that are marked, down the side in the order they were, with what adds them all to the message being
 * written. They stay here for other chats as well, until a message with them is sent.
 */
export function MarkedFrames() {
  const frames = useStore(marked);
  const added = useStore(draft, (written) => written.frames);
  const isMarking = useStore(marking, (state) => state.active);
  const numbers = numbersFrom(frames);
  const isAdded = frames.every((each) => added.includes(each));

  // Here from when marking starts, so the picture does not move as the first mark is drawn on it.
  if (frames.length === 0 && !isMarking) {
    return null;
  }
  return (
    <section
      data-mark
      aria-label="Marks"
      className="flex w-52 shrink-0 flex-col border-r border-line bg-panel @max-3xl:w-36 @max-lg:w-24"
    >
      {frames.length === 0 ? (
        <p className="p-3 text-caption text-ink-muted">
          Drag on the picture to mark what to change
        </p>
      ) : (
        <>
          <ScrollArea className="flex-1">
            <ol className="flex flex-col gap-2 p-1.5">
              {frames.map((frame, index) => (
                <MarkedFrame
                  // Not its place among them, which another takes once it is gone.
                  key={`${frame.sequence} ${frame.start}`}
                  frame={frame}
                  index={index}
                  first={numbers[index]}
                  isAdded={added.includes(frame)}
                />
              ))}
            </ol>
          </ScrollArea>
          <div className="flex shrink-0 items-center gap-1 border-t border-line p-1.5">
            <Tooltip content="Delete every mark" side="top">
              <Button
                size="sm"
                icon
                aria-label="Delete every mark"
                onClick={clearMarks}
              >
                <Icon name="delete" />
              </Button>
            </Tooltip>
            <Button
              variant={isAdded ? "secondary" : "primary"}
              size="sm"
              disabled={isAdded}
              aria-label={isAdded ? "In your message" : "Add to message"}
              onClick={addToMessage}
              className="min-w-0 flex-1"
            >
              <Icon name={isAdded ? "check" : "chat"} />
              <span className="@max-3xl:hidden">
                {isAdded ? "In your message" : "Add to message"}
              </span>
              <span aria-hidden className="@3xl:hidden">
                {isAdded ? "Added" : "Add"}
              </span>
            </Button>
          </div>
        </>
      )}
    </section>
  );
}

function MarkedFrame({
  frame,
  index,
  first,
  isAdded,
}: {
  frame: Reference;
  index: number;
  first: number;
  /** Whether it is in the message being written. */
  isAdded: boolean;
}) {
  const { fps } = useDocument();
  const { enter, leave } = useHinting([frame]);
  const time = timecode(frame.start ?? 0, fps);
  return (
    <li onPointerEnter={enter} onPointerLeave={leave}>
      <button
        type="button"
        aria-label={`Go to ${time}${isAdded ? ", in your message" : ""}`}
        onClick={() => goToFrame(frame)}
        className="flex w-full min-w-0 cursor-default items-center gap-1.5 rounded-sm p-1 text-left hover:bg-hover focus-visible:focus-ring focus-visible:outline-none @max-lg:flex-col @max-lg:items-start"
      >
        <MarksThumb marks={frame.marks} className="h-6" />
        <span className="flex min-w-0 flex-1 items-center gap-1 self-stretch">
          <span className="flex-1 truncate mono-annotation">{time}</span>
          {isAdded && <Icon name="check" className="shrink-0 text-ink-muted" />}
        </span>
      </button>
      <ol>
        {frame.marks.map((mark, at) => (
          <MarkRow
            key={at}
            mark={mark}
            place={{ frame: index, mark: at }}
            number={first + at}
          />
        ))}
      </ol>
    </li>
  );
}

/** Goes to a mark to write at it, and deletes it. */
function MarkRow({
  mark,
  place,
  number,
}: {
  mark: Mark;
  place: Place;
  number: number;
}) {
  const isPicked = useStore(
    marking,
    ({ picked }) => picked?.frame === place.frame && picked.mark === place.mark,
  );
  const row = useRef<HTMLLIElement>(null);
  const note = mark.note.trim();
  const remove = () => {
    pickMark(place);
    removePicked();
  };

  useEffect(() => {
    if (isPicked) {
      row.current?.scrollIntoView({ block: "nearest" });
    }
  }, [isPicked]);

  return (
    <li
      ref={row}
      // Otherwise the key is about what is picked on the timeline.
      onKeyDown={(event) => {
        if (event.key === "Delete" || event.key === "Backspace") {
          event.preventDefault();
          remove();
        }
      }}
      className={cn(
        "group relative rounded-sm",
        isPicked ? "bg-accent-soft" : "hover:bg-hover",
      )}
    >
      <button
        type="button"
        aria-current={isPicked || undefined}
        title={note || undefined}
        onClick={() => goToMark(place)}
        className="flex w-full min-w-0 cursor-default items-start gap-1.5 rounded-sm p-1 text-left focus-visible:focus-ring focus-visible:outline-none"
      >
        <MarkNumber>{number}</MarkNumber>
        <span
          className={cn(
            "line-clamp-3 min-w-0 flex-1 text-caption wrap-break-word @max-lg:line-clamp-1",
            !note && "text-ink-muted",
          )}
        >
          {note || markName(mark)}
        </span>
      </button>
      <Button
        size="sm"
        icon
        aria-label={`Delete mark ${number}`}
        title="Delete this mark"
        onClick={remove}
        className="absolute top-0 right-0 bg-panel opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"
      >
        <Icon name="delete" />
      </Button>
    </li>
  );
}
