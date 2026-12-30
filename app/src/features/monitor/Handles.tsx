import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from "react";

import {
  clearSelection,
  select,
  sequenceNow,
  stepInto,
  useSelectedClips,
  useSequence,
} from "@/features/editor/editor";
import { focusText, hasText } from "@/features/inspector/focus";
import {
  dragShift,
  nudgeShift,
  openBoxes,
  placeOf,
  timeIn,
  type Boxes,
} from "@/features/monitor/direct";
import { shiftOf, type Gesture, type Way } from "@/features/monitor/gesture";
import {
  Outline,
  Readout,
  SafeArea,
  SnapLines,
  type Size,
} from "@/features/monitor/Outline";
import {
  clipUnder,
  shiftedBox,
  STILL,
  type Guides,
  type Point,
} from "@/features/monitor/placing";
import { view, type FrameBox } from "@/features/monitor/view";
import { settingsNow } from "@/features/settings/settings";
import { stage } from "@/features/stage/stage";
import { cancelDrag, drop, useDocument, video } from "@/features/video/video";
import { useStore } from "@/lib/store";

const DRAG_START = 4;
const FAR_NUDGE = 10;
const UNPLACED = { x: 0.5, y: 0.5, scale: 1, rotation: 0 };

/** What shows of a drag that is under way, worked out here so it keeps up with the pointer. */
type Moving = { way: Way; boxes: Boxes; guides: Guides; readout: string };

const LABELS = { move: "Move on the frame", scale: "Scale", turn: "Rotate" };

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** What a drag has set a clip to, as the inspector has it. */
function readoutOf(id: string, way: Way): string {
  const clip = sequenceNow()?.clips[id];
  if (!clip) {
    return "";
  }
  const { width, height } = video.get()!.document.canvas;
  const { x, y, scale, rotation } = placeOf(clip, timeIn(clip));
  return way === "scale"
    ? `${Number((scale * 100).toFixed(1))}%`
    : way === "turn"
      ? `${Number(rotation.toFixed(1))}°`
      : `X ${Math.round(x * width)}  Y ${Math.round(y * height)}`;
}

/**
 * What is over the frame to pick up clips by. The stage draws only the video, on an origin of its own, so it says where
 * each clip is and everything that shows here is drawn over it.
 */
export function Handles({
  frame,
  area,
  scrolled,
  scroll,
}: {
  frame: FrameBox;
  /** What scrolls under the monitor, with the frame in it. */
  area: Size;
  scrolled: () => Point;
  scroll: (to: Point) => void;
}) {
  const { canvas } = useDocument();
  const sequence = useSequence();
  const picked = useSelectedClips();
  const drawn = useStore(stage, (state) => state.boxes);
  const playing = useStore(stage, (state) => state.playing);
  const safe = useStore(view, (state) => state.safe);
  const [moving, setMoving] = useState<Moving | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);

  const open = playing ? [] : openBoxes(drawn, sequence);
  const boxesOf = (ids: string[]): Boxes =>
    new Map(
      open
        .filter(({ clip }) => ids.includes(clip))
        .map(({ clip, box }) => [clip, box]),
    );
  const pointAt = (event: { clientX: number; clientY: number }): Point => {
    const { left, top } = root.current!.getBoundingClientRect();
    return {
      x: (event.clientX - left - frame.left) / frame.scale,
      y: (event.clientY - top - frame.top) / frame.scale,
    };
  };

  /** Put back what the drag changed, as when the pointer was lost. */
  const cancel = () => {
    const current = gesture.current;
    gesture.current = null;
    if (current?.begun && current.way !== "pan") {
      cancelDrag();
    }
    setMoving(null);
  };
  const letGo = useRef(cancel);
  useEffect(() => {
    letGo.current = cancel;
  });
  // Heard before the app's own Escape, which would clear the selection as well.
  useEffect(() => {
    const onEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape" && gesture.current?.begun) {
        event.preventDefault();
        event.stopPropagation();
        letGo.current();
      }
    };
    window.addEventListener("keydown", onEscape, true);
    return () => window.removeEventListener("keydown", onEscape, true);
  }, []);

  const start = (event: PointerEvent, way: Way, hit: string | null) => {
    const isNew = hit !== null && !picked.includes(hit);
    const ids = isNew ? (event.shiftKey ? [...picked, hit] : [hit]) : picked;
    if (isNew) {
      select("clips", ids);
    }
    root.current!.setPointerCapture(event.pointerId);
    const boxes = boxesOf(ids);
    const first = sequence.clips[[...boxes.keys()][0]];
    gesture.current = {
      way,
      page: { x: event.clientX, y: event.clientY },
      from: pointAt(event),
      scroll: scrolled(),
      begun: false,
      hit,
      isNew,
      boxes,
      place: first ? placeOf(first, timeIn(first)) : UNPLACED,
    };
  };

  const onPointerDown = (event: PointerEvent) => {
    if (event.button === 1) {
      // Or the browser scrolls by itself from there on.
      event.preventDefault();
      start(event, "pan", null);
    } else if (event.button === 0) {
      const hit = clipUnder(open, pointAt(event));
      start(event, hit === null ? "pan" : "move", hit);
    }
  };

  const onPointerMove = (event: PointerEvent) => {
    const current = gesture.current;
    if (!current) {
      setHovered(clipUnder(open, pointAt(event)));
      return;
    }
    const x = event.clientX - current.page.x;
    const y = event.clientY - current.page.y;
    if (!current.begun && Math.hypot(x, y) < DRAG_START) {
      return;
    }
    current.begun = true;
    if (current.way === "pan") {
      scroll({ x: current.scroll.x - x, y: current.scroll.y - y });
      return;
    }
    if (current.boxes.size === 0) {
      return;
    }
    const { shift, guides } = shiftOf(current, pointAt(event), {
      canvas,
      others: open
        .filter(({ clip }) => !current.boxes.has(clip))
        .map(({ box }) => box),
      scale: frame.scale,
      snaps: settingsNow().snapping,
      even: event.shiftKey,
    });
    dragShift(current.boxes, shift);
    setMoving({
      way: current.way,
      boxes: new Map(
        [...current.boxes].map(([id, box]) => [id, shiftedBox(box, shift)]),
      ),
      guides,
      readout: readoutOf([...current.boxes.keys()][0], current.way),
    });
  };

  const onPointerUp = (event: PointerEvent) => {
    const current = gesture.current;
    if (!current) {
      return;
    }
    // Before the capture goes, which would otherwise be taken for the pointer being lost.
    gesture.current = null;
    setMoving(null);
    const { begun, way, hit, isNew, boxes } = current;
    if (begun) {
      if (way !== "pan" && boxes.size > 0) {
        drop(LABELS[way]);
      }
    } else if (hit === null) {
      if (event.button === 0 && !playing) {
        clearSelection();
      }
    } else if (!isNew && way === "move") {
      select(
        "clips",
        event.shiftKey ? picked.filter((id) => id !== hit) : [hit],
      );
    }
  };

  const onDoubleClick = (event: MouseEvent) => {
    const hit = clipUnder(open, pointAt(event));
    const clip = hit === null ? undefined : sequence.clips[hit];
    if (!hit || !clip) {
      return;
    }
    if (clip.content.type === "sequence") {
      stepInto(clip.content.sequence);
    } else if (hasText(clip)) {
      select("clips", [hit]);
      focusText(hit);
    }
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const way = ARROWS[event.key];
    const boxes = boxesOf(picked);
    if (
      !way ||
      boxes.size === 0 ||
      event.ctrlKey ||
      event.altKey ||
      event.metaKey
    ) {
      return;
    }
    event.preventDefault();
    const by = event.shiftKey ? FAR_NUDGE : 1;
    nudgeShift(boxes, { ...STILL, dx: way[0] * by, dy: way[1] * by });
  };

  const outlined = [...(moving?.boxes ?? boxesOf(picked))];
  const over =
    hovered !== null && !moving && !picked.includes(hovered)
      ? open.find(({ clip }) => clip === hovered)
      : undefined;
  const isTitle =
    moving?.way === "move" &&
    [...moving.boxes.keys()].some((id) => hasText(sequence.clips[id]));
  return (
    <div
      ref={root}
      role="group"
      tabIndex={0}
      aria-label="Frame. Arrow keys move the clip that is picked."
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={cancel}
      onLostPointerCapture={cancel}
      onPointerLeave={() => setHovered(null)}
      onDoubleClick={onDoubleClick}
      onKeyDown={onKeyDown}
      className="absolute inset-0 touch-none focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-ink-muted"
      style={{ cursor: moving || hovered ? "move" : undefined }}
    >
      <svg
        aria-hidden
        className="pointer-events-none absolute inset-0 size-full"
      >
        {(safe || isTitle) && <SafeArea frame={frame} />}
        {over && <Outline box={over.box} frame={frame} area={area} quiet />}
        {moving && <SnapLines guides={moving.guides} frame={frame} />}
        {outlined.map(([id, box]) => (
          <Outline
            key={id}
            box={box}
            frame={frame}
            area={area}
            // The numbers of a drag go where the others would be.
            only={moving?.way}
            onStart={
              outlined.length === 1
                ? (event, way) => {
                    if (event.button === 0) {
                      event.stopPropagation();
                      start(event, way, id);
                    }
                  }
                : undefined
            }
          />
        ))}
      </svg>
      {moving && outlined[0] && (
        <Readout
          box={outlined[0][1]}
          frame={frame}
          area={area}
          above={moving.way === "turn"}
        >
          {moving.readout}
        </Readout>
      )}
    </div>
  );
}
