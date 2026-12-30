import { useState, type KeyboardEvent } from "react";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Kbd } from "@/components/ui/kbd";
import { Tooltip } from "@/components/ui/tooltip";
import type { Mark } from "@/connection/api";
import {
  changeMark,
  closeNote,
  marking,
  marksHere,
  removePicked,
} from "@/features/feedback/marks";
import {
  markBounds,
  notePlace,
  noteSpot,
  type NotePlace,
  type Part,
} from "@/features/monitor/drawing";
import type { FrameBox } from "@/features/monitor/view";
import { stage } from "@/features/stage/stage";
import type { Size } from "@/lib/canvas";
import { useStore } from "@/lib/store";

// A number is this large, which is all there is to be beside for a note with nothing drawn.
const NUMBER = 20;

/** Where the mark at `index` is on a frame drawn as `frame`, in pixels from the frame's top left. */
function placeOf(marks: Mark[], index: number, frame: FrameBox): Part {
  if (marks[index].shape === "note") {
    const [left, top] = noteSpot(marks, index);
    return { left, top, right: left + NUMBER, bottom: top + NUMBER };
  }
  const { left, top, right, bottom } = markBounds(marks[index]);
  return {
    left: left * frame.width,
    top: top * frame.height,
    right: right * frame.width,
    bottom: bottom * frame.height,
  };
}

/** The note that is open, over the monitor beside its mark. */
export function MarkNote({
  frame,
  size,
  scrolled,
}: {
  frame: FrameBox;
  /** The size of the monitor's view, which the note stays in. */
  size: Size;
  /** How far what is under it is scrolled. */
  scrolled: { x: number; y: number };
}) {
  const { picked, noting } = useStore(marking);
  const here = useStore(marksHere);
  const playing = useStore(stage, (state) => state.playing);
  const mark =
    noting && !playing && picked && picked.frame === here?.frame
      ? here.marks[picked.mark]
      : undefined;
  if (!picked || !here || !mark) {
    return null;
  }
  const { left, top, right, bottom } = placeOf(here.marks, picked.mark, frame);
  const x = frame.left - scrolled.x;
  const y = frame.top - scrolled.y;
  const place = notePlace(
    {
      left: x + left,
      top: y + top,
      right: x + right,
      bottom: y + bottom,
    },
    size,
  );
  return (
    <Note
      key={`${picked.frame} ${picked.mark}`}
      mark={mark}
      number={here.first + picked.mark}
      place={place}
      onChange={(note) => changeMark(picked, (each) => ({ ...each, note }))}
    />
  );
}

function Note({
  mark,
  number,
  place,
  onChange,
}: {
  mark: Mark;
  number: number;
  place: NotePlace;
  onChange: (note: string) => void;
}) {
  // The keys that delete the mark that is picked still do until something is written, so one just drawn goes as fast.
  const [untouched, setUntouched] = useState(mark.note === "");
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) {
      return;
    }
    if ((event.key === "Enter" && !event.shiftKey) || event.key === "Escape") {
      event.preventDefault();
      closeNote();
    } else if (
      untouched &&
      (event.key === "Delete" || event.key === "Backspace")
    ) {
      event.preventDefault();
      removePicked();
    }
  };
  return (
    <div
      data-mark
      role="group"
      aria-label={`Note on mark ${number}`}
      style={place}
      className="absolute z-10 flex flex-col gap-1 rounded-lg bg-raised p-1.5 shadow-popover"
    >
      <textarea
        autoFocus
        value={mark.note}
        onFocus={({ currentTarget: field }) =>
          field.setSelectionRange(field.value.length, field.value.length)
        }
        onChange={(event) => {
          setUntouched(false);
          onChange(event.target.value);
        }}
        onKeyDown={onKeyDown}
        placeholder="What should change here?"
        aria-label={`What should change at mark ${number}`}
        className="block field-sizing-content max-h-40 min-h-11 w-full resize-none bg-transparent px-1.5 py-0.5 text-body text-ink outline-none placeholder:text-ink-muted"
      />
      <div className="flex shrink-0 items-center gap-1.5">
        <Tooltip content="Delete this mark">
          <Button
            size="sm"
            icon
            aria-label="Delete this mark"
            onClick={removePicked}
          >
            <Icon name="delete" />
          </Button>
        </Tooltip>
        <span className="flex-1" />
        <Kbd>Enter</Kbd>
        <Button variant="primary" size="sm" onClick={closeNote}>
          Done
        </Button>
      </div>
    </div>
  );
}
