import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Tooltip } from "@/components/ui/tooltip";
import type { Mark } from "@/connection/api";
import { pin } from "@/features/chat/chats";
import { COMMANDS } from "@/features/editor/commands";
import { goToChat } from "@/features/editor/ui";
import type { Place } from "@/features/feedback/frames";
import { momentReference } from "@/features/feedback/references";
import {
  addMark,
  changeMark,
  letGoOfMark,
  marking,
  marksHere,
  openNote,
  pickMark,
  pickShape,
  takeBackMark,
} from "@/features/feedback/marks";
import { SHAPES, type Shape } from "@/features/feedback/shapes";
import {
  drawnOn,
  markBounds,
  markFrom,
  markPath,
  movedMark,
  noteSpot,
  numberPlace,
  spot,
} from "@/features/monitor/drawing";
import type { Size } from "@/features/monitor/Outline";
import type { FrameBox } from "@/features/monitor/view";
import { pause, stage } from "@/features/stage/stage";
import { keysLabel } from "@/lib/keys";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

// A mark's line, the white under it that has it show on any picture, and how near the pointer takes hold of it.
const LINE = 3;
const HALO = 6;
const REACH = 14;
// How far the pointer goes with a mark held before that moves it rather than opens its note.
const SLACK = 4;
// How far outside a mark the line around the one that is picked is.
const AROUND = 7;
// A number's badge, with what each digit after the first adds, and how wide the note beside it gets.
const NUMBER = { side: 20, digit: 7 };
const LABEL = { most: 224, least: 140 };

type Gesture =
  | { kind: "draw"; path: [number, number][] }
  | {
      kind: "move";
      place: Place;
      mark: Mark;
      from: [number, number];
      begun: boolean;
    };

function MarkLine({
  mark,
  frame,
  onPress,
}: {
  mark: Mark;
  frame: FrameBox;
  /** Picks the mark up, when it can be. */
  onPress?: (event: PointerEvent) => void;
}) {
  const round = mark.shape === "sketch";
  const line = {
    d: markPath(mark, frame.width, frame.height),
    fill: "none",
    strokeLinecap: round ? ("round" as const) : ("square" as const),
    strokeLinejoin: round ? ("round" as const) : ("miter" as const),
  };
  return (
    <>
      <path {...line} stroke="white" strokeWidth={HALO} opacity={0.9} />
      <path {...line} strokeWidth={LINE} className="stroke-mark" />
      {onPress && (
        <path
          {...line}
          data-mark
          stroke="transparent"
          strokeWidth={REACH}
          onPointerDown={onPress}
          className="pointer-events-auto cursor-move"
        />
      )}
    </>
  );
}

/** The number of the mark at `index` of `marks`, with what is written at it beside it. */
function MarkLabel({
  marks,
  index,
  number,
  frame,
  area,
  picked,
  open,
  onPress,
  onOpen,
}: {
  marks: Mark[];
  index: number;
  number: number;
  frame: FrameBox;
  area: Size;
  picked: boolean;
  /** Whether its note is being written, which then stands beside the mark. */
  open: boolean;
  onPress?: (event: PointerEvent) => void;
  onOpen: () => void;
}) {
  const mark = marks[index];
  const isNote = mark.shape === "note";
  const across = NUMBER.side + (String(number).length - 1) * NUMBER.digit;
  const [x, y] = isNote
    ? noteSpot(marks, index)
    : numberPlace(mark, frame.width, frame.height, {
        across,
        down: NUMBER.side,
      });
  const left = frame.left + x;
  const before = left - 8;
  const after = area.width - left - across - 8;
  // Beside an arrow to the right it would cover the arrow.
  const isAhead =
    mark.shape === "arrow" && mark.points[1][0] > mark.points[0][0];
  const isAfter = isAhead ? before < LABEL.least : after >= LABEL.least;
  const note = mark.note.trim();
  return (
    <button
      type="button"
      data-mark
      tabIndex={onPress ? 0 : -1}
      aria-label={`${isNote ? "Note" : "Mark"} ${number}${note && `: ${note}`}`}
      title={note || undefined}
      onPointerDown={onPress}
      onKeyDown={(event: KeyboardEvent) => {
        if (event.key === "Enter" && onPress) {
          event.preventDefault();
          onOpen();
        }
      }}
      className={cn(
        "absolute flex h-5 gap-0.5 rounded-sm focus-visible:focus-ring focus-visible:outline-none",
        onPress && "pointer-events-auto",
        onPress && (isNote ? "cursor-default" : "cursor-move"),
        // One that is drawn has a line around all of it instead.
        isNote && picked && "outline-1 outline-offset-3 outline-on-mark",
        !isAfter && "flex-row-reverse",
      )}
      style={{
        top: frame.top + y,
        ...(isAfter ? { left } : { right: area.width - left - across }),
      }}
    >
      <span
        className="grid shrink-0 place-items-center rounded-sm bg-mark mono-value text-on-mark outline outline-on-mark/90"
        style={{ width: across }}
      >
        {number}
      </span>
      {note && !open && (
        <span
          className="truncate rounded-sm bg-raised px-1.5 text-caption leading-5 text-ink outline outline-line-control"
          style={{
            maxWidth: Math.min(LABEL.most, isAfter ? after : before),
          }}
        >
          {note}
        </span>
      )}
    </button>
  );
}

/** The marks on the frame that shows, each to pick up, move, and write at, and while marking, where to draw more. */
export function Marks({ frame, area }: { frame: FrameBox; area: Size }) {
  const { active, shape, picked, noting } = useStore(marking);
  const here = useStore(marksHere);
  const playing = useStore(stage, (state) => state.playing);
  const [path, setPath] = useState<[number, number][] | null>(null);
  const layer = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const shown = playing ? null : here;
  const aspect = frame.width / frame.height;

  const spotOf = (event: PointerEvent): [number, number] => {
    const { left, top } = layer.current!.getBoundingClientRect();
    return [
      (event.clientX - left - frame.left) / frame.width,
      (event.clientY - top - frame.top) / frame.height,
    ];
  };

  const drop = () => {
    const current = gesture.current;
    gesture.current = null;
    setPath(null);
    if (current?.kind === "move" && current.begun) {
      const { points } = current.mark;
      changeMark(current.place, (mark) => ({ ...mark, points }));
    }
  };
  const letGo = useRef(drop);
  useEffect(() => {
    letGo.current = drop;
  });
  useEffect(() => {
    // Heard before the app's own Escape, which would stop marking as well.
    const onEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape" && gesture.current) {
        event.preventDefault();
        event.stopPropagation();
        letGo.current();
      }
    };
    // A press anywhere but on a mark or its note is about something else.
    const onPress = ({ target }: globalThis.PointerEvent) => {
      if (!(target instanceof Element && target.closest("[data-mark]"))) {
        letGoOfMark();
      }
    };
    window.addEventListener("keydown", onEscape, true);
    window.addEventListener("pointerdown", onPress, true);
    return () => {
      window.removeEventListener("keydown", onEscape, true);
      window.removeEventListener("pointerdown", onPress, true);
    };
  }, []);

  const draw = (event: PointerEvent) => {
    if (event.button !== 0) {
      return;
    }
    pause();
    layer.current!.setPointerCapture(event.pointerId);
    const start = [spot(spotOf(event))];
    gesture.current = { kind: "draw", path: start };
    setPath(start);
  };
  const press = (place: Place, mark: Mark) => (event: PointerEvent) => {
    if (event.button !== 0) {
      return;
    }
    event.stopPropagation();
    // Leaves the cursor in the note that is open, and takes it from any other field, for the keys to be about the mark.
    event.preventDefault();
    if (!noting && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    layer.current!.setPointerCapture(event.pointerId);
    const from: [number, number] = [event.clientX, event.clientY];
    gesture.current = { kind: "move", place, mark, from, begun: false };
    pickMark(place);
  };
  const onPointerMove = (event: PointerEvent) => {
    const current = gesture.current;
    if (current?.kind === "draw") {
      current.path = drawnOn(shape, current.path, spotOf(event));
      setPath(current.path);
    } else if (current) {
      const dx = event.clientX - current.from[0];
      const dy = event.clientY - current.from[1];
      // A note is about all of the frame, and has nowhere else to go.
      current.begun ||=
        current.mark.shape !== "note" && Math.hypot(dx, dy) >= SLACK;
      if (current.begun) {
        const { points } = movedMark(current.mark, [
          dx / frame.width,
          dy / frame.height,
        ]);
        changeMark(current.place, (mark) => ({ ...mark, points }));
      }
    }
  };
  const onPointerUp = () => {
    const current = gesture.current;
    gesture.current = null;
    setPath(null);
    if (current?.kind === "draw") {
      addMark(markFrom(shape, current.path, aspect));
    } else if (current && !current.begun) {
      openNote(current.place);
    }
  };

  const isPicked = (mark: number) =>
    picked !== null && picked.frame === shown?.frame && picked.mark === mark;
  const pressOn = (mark: Mark, index: number) =>
    shown?.frame == null
      ? undefined
      : press({ frame: shown.frame, mark: index }, mark);
  // Not the circle of a click until the button is let go, or one shows as each drag starts.
  const drawing =
    path && path.length > 1 ? markFrom(shape, path, aspect) : null;

  return (
    <div
      ref={layer}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={drop}
      onLostPointerCapture={drop}
      // A press on a mark would take the focus from its note after all.
      onMouseDown={(event) => event.preventDefault()}
      className="pointer-events-none absolute inset-0"
    >
      {active && (
        <div
          role="img"
          aria-label="Drag on the picture to mark it"
          onPointerDown={draw}
          className="pointer-events-auto absolute inset-0 cursor-crosshair touch-none"
        />
      )}
      <svg aria-hidden className="absolute inset-0 size-full">
        <g transform={`translate(${frame.left} ${frame.top})`}>
          {shown?.marks.map(
            (mark, index) =>
              mark.shape !== "note" && (
                <MarkLine
                  key={index}
                  mark={mark}
                  frame={frame}
                  onPress={pressOn(mark, index)}
                />
              ),
          )}
          {drawing && <MarkLine mark={drawing} frame={frame} />}
        </g>
      </svg>
      {shown?.marks.map(
        (mark, index) =>
          isPicked(index) &&
          mark.shape !== "note" && (
            <Around key={index} mark={mark} frame={frame} />
          ),
      )}
      {shown?.marks.map((mark, index) => (
        <MarkLabel
          key={index}
          marks={shown.marks}
          index={index}
          number={shown.first + index}
          frame={frame}
          area={area}
          picked={isPicked(index)}
          open={noting && isPicked(index)}
          onPress={pressOn(mark, index)}
          onOpen={() => openNote({ frame: shown.frame!, mark: index })}
        />
      ))}
    </div>
  );
}

/** Around the mark that is picked, which the keys act on. */
function Around({ mark, frame }: { mark: Mark; frame: FrameBox }) {
  const { left, top, right, bottom } = markBounds(mark);
  return (
    <span
      className="absolute border border-dashed border-on-mark outline outline-on-pastel/60 outline-dashed"
      style={{
        left: frame.left + left * frame.width - AROUND,
        top: frame.top + top * frame.height - AROUND,
        width: (right - left) * frame.width + 2 * AROUND,
        height: (bottom - top) * frame.height + 2 * AROUND,
      }}
    />
  );
}

/** Turns marking on, and while it is, has what a drag draws and what takes a mark back. A note needs no drawing. */
export function MarkTool() {
  const { active, shape } = useStore(marking);
  const here = useStore(marksHere);
  const { label, keys, run } = COMMANDS.markUp;
  const { note } = COMMANDS;
  return (
    <div className="flex items-center gap-0.5">
      <Tooltip content={label} keys={keysLabel(keys[0])}>
        <Button
          size="sm"
          aria-label="Mark up"
          aria-pressed={active}
          onClick={run}
          className="@max-xs:px-1"
        >
          <Icon name="mark" />
          <span className={cn(active && "@max-md:hidden")}>Mark up</span>
        </Button>
      </Tooltip>
      <Tooltip content={note.label} keys={keysLabel(note.keys[0])}>
        <Button
          size="sm"
          aria-label={note.label}
          onClick={note.run}
          className="@max-xs:px-1"
        >
          <Icon name="text" />
          <span className={cn(active && "@max-md:hidden")}>Note</span>
        </Button>
      </Tooltip>
      {!active && (
        <Tooltip content="Add this moment to your message">
          <Button
            size="sm"
            icon
            aria-label="Add this moment to your message"
            onClick={() => {
              pause();
              pin([momentReference()]);
              goToChat();
            }}
          >
            <Icon name="clock" />
          </Button>
        </Tooltip>
      )}
      {active && (
        <>
          <span
            aria-hidden
            className="mx-1 h-4 w-px bg-line-control @max-xs:hidden"
          />
          {(Object.keys(SHAPES) as Shape[]).map((each) => (
            <Tooltip key={each} content={SHAPES[each].label}>
              <Button
                size="sm"
                icon
                aria-label={SHAPES[each].label}
                aria-pressed={shape === each}
                onClick={() => pickShape(each)}
              >
                <Icon name={SHAPES[each].icon} />
              </Button>
            </Tooltip>
          ))}
          <span
            aria-hidden
            className="mx-1 h-4 w-px bg-line-control @max-xs:hidden"
          />
          <Tooltip content="Take back the last mark here">
            <Button
              size="sm"
              icon
              aria-label="Take back the last mark here"
              disabled={here?.frame == null}
              onClick={takeBackMark}
            >
              <Icon name="undo" />
            </Button>
          </Tooltip>
        </>
      )}
    </div>
  );
}
