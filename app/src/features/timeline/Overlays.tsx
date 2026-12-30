import { Icon } from "@/components/ui/icon";
import { Tooltip } from "@/components/ui/tooltip";
import { applyTransition, rulesNow, type Cut } from "@/features/editor/changes";
import { editor, useSelectedClips } from "@/features/editor/editor";
import { useComponents } from "@/features/library/components";
import { pixel } from "@/features/timeline/along";
import { ClipCanvas } from "@/features/timeline/ClipCanvas";
import { ClipFace } from "@/features/timeline/ClipFace";
import { factsOf } from "@/features/timeline/facts";
import { useKnown, usualTransition } from "@/features/timeline/known";
import { FILLS } from "@/features/timeline/looks";
import { INSET, PAD, placeOf } from "@/features/timeline/rows";
import {
  drawn,
  feedback,
  hasSound,
  hover,
  layout,
  pending,
  shown,
  view,
  type Ghost,
  type Placed,
} from "@/features/timeline/state";
import {
  bareCutAt,
  fadeHandles,
  ROOMY,
  soundArea,
  STRIP,
} from "@/features/timeline/zones";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { spare, trackOf } from "@/timeline/edits";
import { endOf } from "@/timeline/time";

/** What shows over the clips while the pointer is over them or holds something. */
export function Overlays() {
  return (
    <>
      <NewTracks />
      <Beyond />
      <Edges />
      <FadeHandles />
      <AddTransition />
      <CutPlaces />
      <Waiting />
      <Ghosts />
      <InsertLine />
      <Marquee />
      <CutLine />
    </>
  );
}

const useScale = () => useStore(view, (current) => current.scale);

/** Where the tracks will be that what is dragged is given when it is let go. */
function NewTracks() {
  const { sequence } = useStore(shown);
  const rows = useStore(layout);
  const kinds = new Set(
    sequence.tracks
      .filter(({ id }) => !rows.rows.some(({ track }) => track.id === id))
      .map(({ kind }) => kind),
  );
  return [...kinds].map((kind) => (
    <span
      key={kind}
      aria-hidden
      className={cn(
        "pointer-events-none absolute w-dvw border-accent-ink bg-accent-soft",
        kind === "visual" ? "border-b-2" : "border-t-2",
      )}
      style={{
        left: "calc(var(--from) * 1px)",
        top: kind === "visual" ? 0 : rows.height - PAD,
        height: PAD,
      }}
    />
  ));
}

/** The clips that are moved, held by the pointer over the places they will land in. */
function Ghosts() {
  const ghosts = useStore(feedback, (current) => current.ghosts);
  const by = useStore(feedback, (current) => current.by);
  const x = pixel(by.seconds, useScale());
  return (
    <>
      <GhostLayer
        ghosts={ghosts.filter((ghost) => ghost.isFree)}
        x={x}
        y={by.y}
      />
      <GhostLayer
        ghosts={ghosts.filter((ghost) => !ghost.isFree)}
        x={x}
        y={0}
      />
    </>
  );
}

function GhostLayer({
  ghosts,
  x,
  y,
}: {
  ghosts: Ghost[];
  x: number;
  y: number;
}) {
  const scale = useScale();
  const { sequence } = useStore(shown);
  const { width: page } = useStore(view);
  const known = useKnown();
  if (ghosts.length === 0 || !known) {
    return null;
  }
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 z-40 opacity-80"
      style={{ transform: `translate(${x}px, ${y}px)` }}
    >
      {ghosts.map(({ id, clip, top, height }) => {
        const left = pixel(clip.start, scale);
        const width = Math.max(1, pixel(endOf(clip), scale) - left);
        const track = trackOf(sequence, clip);
        return (
          <div
            key={id}
            className="absolute shadow-popover"
            style={
              {
                left,
                top,
                width,
                height,
                "--left": left,
              } as React.CSSProperties
            }
          >
            <ClipFace
              clip={clip}
              facts={factsOf(
                clip,
                track,
                track?.kind ?? "visual",
                sequence,
                known,
                null,
              )}
              scale={scale}
              width={width}
              height={height}
              drawn={{ from: 0, to: Math.min(width, 2 * page) }}
            />
          </div>
        );
      })}
    </div>
  );
}

function PlacedBox({ item, isWaiting }: { item: Placed; isWaiting: boolean }) {
  const rows = useStore(layout);
  const scale = useScale();
  const { top, height } = placeOf(rows, item.track, item.kind);
  const left = pixel(item.start, scale);
  return (
    <div
      role={isWaiting ? "status" : undefined}
      className="pointer-events-none absolute z-20 flex items-center gap-1 overflow-clip border border-dashed border-accent-ink bg-accent-soft px-1.5 text-caption text-ink"
      style={{
        left,
        top,
        width: pixel(item.start + item.duration, scale) - left,
        height,
      }}
    >
      {isWaiting && <span className="truncate">Copying {item.name}</span>}
    </div>
  );
}

/** Files of the computer's: those held over the timeline, and those that are being copied. */
function Waiting() {
  const held = useStore(feedback, (current) => current.files);
  const waiting = useStore(pending);
  return (
    <>
      {held.map((item) => (
        <PlacedBox key={item.id} item={item} isWaiting={false} />
      ))}
      {waiting.map((item) => (
        <PlacedBox key={item.id} item={item} isWaiting />
      ))}
    </>
  );
}

/** The part of a clip's file it leaves out, dimmed beyond its edges, while it is trimmed or slipped. */
function Beyond() {
  const beyond = useStore(feedback, (current) => current.beyond);
  const rows = useStore(layout);
  const scale = useScale();
  const { sequence } = useStore(shown);
  const near = useStore(drawn);
  const known = useKnown();
  const clip = beyond && sequence.clips[beyond.id];
  if (!clip || !known) {
    return null;
  }
  const room = spare(clip, rulesNow());
  const track = trackOf(sequence, clip);
  const kind = track?.kind ?? "visual";
  const { top, height } = placeOf(rows, clip.track, kind);
  const facts = factsOf(clip, track, kind, sequence, known, null);
  const left = pixel(clip.start, scale);
  const width = pixel(endOf(clip), scale) - left;
  const parts = [
    beyond.start && {
      side: "start",
      from: Math.max(-room.before * scale, near.from * scale - left),
      to: 0,
    },
    beyond.end && {
      side: "end",
      from: width,
      to: Math.min(width + room.after * scale, near.to * scale - left),
    },
  ].filter((part) => part !== false);

  return parts.map(({ side, from, to }) =>
    room.before === Infinity || to - from < 1 ? null : (
      <div
        key={side}
        aria-hidden
        className="pointer-events-none absolute z-20 bg-panel"
        style={{ left: left + from, top, width: to - from, height }}
      >
        <div
          className={cn(
            "absolute inset-0 overflow-clip border border-dashed border-on-pastel text-on-pastel opacity-45",
            FILLS[facts.color],
          )}
        >
          <div className="absolute inset-0" style={{ left: -from }}>
            <ClipCanvas
              clip={{
                ...clip,
                sound: { ...clip.sound, fade_in: 0, fade_out: 0 },
              }}
              asset={facts.asset}
              scale={scale}
              from={from}
              to={to}
              height={height - STRIP}
              sound={facts.isHeard ? soundArea(height, kind) : null}
              isMirrored={kind === "audio"}
            />
          </div>
        </div>
      </div>
    ),
  );
}

/** The edges that a drag from here would move, or that one is moving. */
function Edges() {
  const edge = useStore(feedback, (current) => current.edge);
  const hit = useStore(hover, (current) => current?.hit ?? null);
  const tool = useStore(editor, (current) => current.tool);
  const rows = useStore(layout);
  const scale = useScale();
  const { sequence, readOnly } = useStore(shown);

  const bars: { id: string; side: "start" | "end" }[] = [];
  if (edge) {
    for (const id of edge.clips) {
      const clip = sequence.clips[id];
      if (clip) {
        const isStart =
          Math.abs(clip.start - edge.at) < Math.abs(endOf(clip) - edge.at);
        bars.push({ id, side: isStart ? "start" : "end" });
      }
    }
  } else if (hit && tool === "select" && !readOnly) {
    if (hit.what === "cut") {
      bars.push(
        { id: hit.left, side: "end" },
        { id: hit.right, side: "start" },
      );
    } else if (
      hit.what === "clip" &&
      (hit.zone === "start" || hit.zone === "end")
    ) {
      bars.push({ id: hit.id, side: hit.zone });
    }
  }

  return bars.map(({ id, side }) => {
    const clip = sequence.clips[id];
    const track = clip && trackOf(sequence, clip);
    if (!clip || track?.locked) {
      return null;
    }
    const { top, height } = placeOf(rows, clip.track, track?.kind ?? "visual");
    const x = pixel(side === "start" ? clip.start : endOf(clip), scale);
    return (
      <span
        key={`${id}-${side}`}
        aria-hidden
        className={cn(
          "pointer-events-none absolute z-20 w-1 outline -outline-offset-1 outline-on-pastel",
          edge?.isStopped ? "bg-danger" : "bg-accent",
        )}
        style={{ left: side === "start" ? x : x - 5, top, height }}
      />
    );
  });
}

/** The handles of the fades of the clip under the pointer, and of those that are picked. */
function FadeHandles() {
  const hit = useStore(hover, (current) => current?.hit ?? null);
  const tool = useStore(editor, (current) => current.tool);
  const picked = useSelectedClips();
  const isLanding = useStore(feedback, ({ landing }) => landing.size > 0);
  const near = useStore(drawn);
  const rows = useStore(layout);
  const scale = useScale();
  const { sequence, readOnly } = useStore(shown);
  if (tool !== "select" || isLanding || readOnly) {
    return null;
  }
  const over = hit?.what === "clip" ? [hit.id] : [];

  return [...new Set([...picked, ...over])].map((id) => {
    const clip = sequence.clips[id];
    const row = rows.rows.find((each) => each.track.id === clip?.track);
    const sound = row && soundArea(row.height - 2 * INSET, row.track.kind);
    const width = clip ? clip.duration * scale : 0;
    if (
      !clip ||
      !row ||
      row.track.locked ||
      !sound ||
      width < ROOMY ||
      !hasSound(clip) ||
      clip.start > near.to ||
      endOf(clip) < near.from
    ) {
      return null;
    }
    const handles = fadeHandles(clip, width, scale);
    const top = row.top + INSET + sound.top;
    return (["start", "end"] as const).map((side) => (
      <span
        key={`${id}-${side}`}
        aria-hidden
        className={cn(
          "pointer-events-none absolute z-20 -mt-1 -ml-1 size-2 border border-on-pastel",
          hit?.what === "clip" &&
            hit.id === id &&
            hit.zone === (side === "start" ? "fade-in" : "fade-out")
            ? "bg-accent"
            : "bg-panel",
        )}
        style={{ left: clip.start * scale + handles[side], top }}
      />
    ));
  });
}

/** A way to put a transition on the cut under the pointer, when it has none. */
function AddTransition() {
  const over = useStore(hover);
  const tool = useStore(editor, (current) => current.tool);
  const rows = useStore(layout);
  const scale = useScale();
  const { sequence, fps, readOnly } = useStore(shown);
  const { components } = useComponents();
  const usual = usualTransition(components.values());
  if (!over || !usual || tool !== "select" || readOnly) {
    return null;
  }
  const cut = bareCutAt(
    {
      sequence,
      layout: rows,
      scale,
      fps,
      picked: new Set(),
      hasSound: () => false,
    },
    over.time * scale,
    over.y,
  );
  if (!cut) {
    return null;
  }
  const { row } = cut;
  return (
    <Tooltip content={`Add ${usual.title.toLowerCase()}`}>
      <button
        type="button"
        aria-label={`Add ${usual.title.toLowerCase()} here`}
        onPointerDown={(event) => event.stopPropagation()}
        onDoubleClick={(event) => event.stopPropagation()}
        onClick={() =>
          applyTransition(usual, {
            left: cut.left,
            right: cut.right,
            at: cut.at,
          })
        }
        className="absolute z-30 -ml-2 grid size-4 cursor-default place-items-center border border-line-control bg-panel text-ink hover:border-accent-ink hover:bg-accent-soft"
        style={{
          left: pixel(cut.at, scale),
          // Low on the cut, since the rest of it is where the cut itself is taken hold of.
          top: row.top + row.height - INSET - 14,
        }}
      >
        <Icon name="add" className="size-3" />
      </button>
    </Tooltip>
  );
}

/** Where a transition held over the timeline can go, and where it would. */
function CutPlaces() {
  const cuts = useStore(feedback, (current) => current.cuts);
  const chosen = useStore(feedback, (current) => current.cut);
  const rows = useStore(layout);
  const scale = useScale();
  const near = useStore(drawn);
  const { sequence } = useStore(shown);
  const isChosen = (cut: Cut) =>
    cut.left === chosen?.left && cut.right === chosen.right;

  return cuts
    .filter(({ at }) => at >= near.from && at <= near.to)
    .map((cut) => {
      const clip = sequence.clips[cut.right ?? cut.left ?? ""];
      const { top, height } = placeOf(rows, clip.track, "visual");
      const width = isChosen(cut) ? 16 : 4;
      const x = pixel(cut.at, scale);
      return (
        <span
          key={`${cut.left}-${cut.right}`}
          aria-hidden
          className={cn(
            "pointer-events-none absolute z-20 border border-on-pastel bg-accent",
            isChosen(cut) && "grid place-items-center text-on-accent",
          )}
          style={{
            left:
              cut.left === null
                ? x
                : cut.right === null
                  ? x - width
                  : x - width / 2,
            top,
            width,
            height,
          }}
        >
          {isChosen(cut) && <Icon name="transition" className="size-3" />}
        </span>
      );
    });
}

/** Where what is held cuts in, and everything after makes room. */
function InsertLine() {
  const at = useStore(feedback, (current) => current.insert);
  const scale = useScale();
  return (
    at !== null && (
      <span
        aria-hidden
        className="pointer-events-none absolute inset-y-0 z-30 -ml-0.75 w-1.5 border-x border-on-pastel bg-accent"
        style={{ left: pixel(at, scale) }}
      />
    )
  );
}

function Marquee() {
  const box = useStore(feedback, (current) => current.marquee);
  const scale = useScale();
  return (
    box && (
      <div
        aria-hidden
        className="pointer-events-none absolute z-30 border border-accent-ink"
        style={{
          left: pixel(box.from, scale),
          width: pixel(box.to, scale) - pixel(box.from, scale),
          top: box.top,
          height: box.bottom - box.top,
        }}
      >
        <div className="size-full bg-accent opacity-15" />
      </div>
    )
  );
}

/** Where the cut tool cuts: through the clip under the pointer, or with Shift through everything. */
function CutLine() {
  const over = useStore(hover);
  const tool = useStore(editor, (current) => current.tool);
  const rows = useStore(layout);
  const scale = useScale();
  const row = rows.rows.find(
    ({ top, height }) => over && over.y >= top && over.y < top + height,
  );
  if (tool !== "cut" || !over || !row) {
    return null;
  }
  const isOnClip = over.hit.what === "clip" || over.hit.what === "cut";
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute z-30 w-0.5 border-l border-on-pastel bg-accent"
      style={{
        left: pixel(over.time, scale),
        top: over.shift ? 0 : row.top + INSET,
        height: over.shift ? rows.height : row.height - 2 * INSET,
        opacity: isOnClip || over.shift ? 1 : 0.4,
      }}
    />
  );
}
