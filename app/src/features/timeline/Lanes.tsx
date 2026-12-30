import { useRef } from "react";

import type { Clip, Sequence } from "@/connection/api";
import { editor, useSelectedClips } from "@/features/editor/editor";
import { stage } from "@/features/stage/stage";
import { pixel, useAlong } from "@/features/timeline/along";
import { ClipView } from "@/features/timeline/ClipView";
import { Differences } from "@/features/timeline/Differences";
import { factsOf } from "@/features/timeline/facts";
import { Hinted } from "@/features/timeline/Hinted";
import { useKnown } from "@/features/timeline/known";
import { Overlays } from "@/features/timeline/Overlays";
import { placeOf, type Layout } from "@/features/timeline/rows";
import {
  drawn,
  feedback,
  layout,
  shown,
  view,
} from "@/features/timeline/state";
import { TransitionView } from "@/features/timeline/TransitionView";
import {
  alignOf,
  trackOfTransition,
  transitionBox,
} from "@/features/timeline/zones";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import type { Cue } from "@/stage/protocol";
import { trackOf } from "@/timeline/edits";
import { endOf } from "@/timeline/time";

/** Every row of the timeline with what is on it. */
export function Lanes() {
  const rows = useStore(layout);
  const layer = useRef<HTMLDivElement>(null);
  useAlong(layer);

  return (
    <>
      <Rows rows={rows} />
      <div
        ref={layer}
        className="absolute inset-y-0 left-0 will-change-transform"
      >
        <RangeTint />
        <Clips rows={rows} />
        <Transitions rows={rows} />
        <Differences />
        <Overlays />
        <Hinted />
      </div>
    </>
  );
}

function Rows({ rows: { rows, divider } }: { rows: Layout }) {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0">
      {rows.map(({ track, top, height }) => (
        <div
          key={track.id}
          className={cn(
            "absolute inset-x-0 border-b border-line",
            track.locked && "bg-field",
          )}
          style={{ top, height }}
        />
      ))}
      {rows.length > 0 && (
        <>
          <div
            className="absolute inset-x-0 border-t border-line"
            style={{ top: rows[0].top - 1 }}
          />
          <Divider top={divider} />
        </>
      )}
    </div>
  );
}

/** Between the pictures and the sound. */
export function Divider({ top }: { top: number }) {
  return (
    <div
      aria-hidden
      className="absolute inset-x-0 h-1.25 border-b border-line bg-canvas"
      style={{ top: top - 5 }}
    />
  );
}

/** The range over the rows, under everything on them. */
function RangeTint() {
  const { from, to } = useStore(editor, (current) => current.range);
  const scale = useStore(view, (current) => current.scale);
  if (from === null && to === null) {
    return null;
  }
  const left = pixel(from ?? 0, scale);
  return (
    <div
      aria-hidden
      className="absolute inset-y-0 border-x border-accent-ink bg-accent-soft opacity-50"
      style={{
        left,
        width: to === null ? 1e6 : pixel(to, scale) - left,
      }}
    />
  );
}

/** The clips that are near the view, and those that are held, wherever they are. */
function clipsNear(
  sequence: Sequence,
  { from, to }: { from: number; to: number },
): [string, Clip][] {
  return Object.entries(sequence.clips).filter(
    ([, clip]) => clip.start < to && endOf(clip) > from,
  );
}

/** How much of each clip's ends the transitions there are over, in pixels. */
function coveredBy(
  sequence: Sequence,
  scale: number,
): Map<string, { start: number; end: number }> {
  const covered = new Map<string, { start: number; end: number }>();
  const add = (id: string | null, end: "start" | "end", amount: number) => {
    if (id !== null) {
      const before = covered.get(id) ?? { start: 0, end: 0 };
      covered.set(id, { ...before, [end]: Math.max(0, Math.round(amount)) });
    }
  };
  for (const [id, { left, right }] of Object.entries(sequence.transitions)) {
    const box = transitionBox(sequence, id, scale);
    if (box) {
      const before = left === null ? undefined : sequence.clips[left];
      const after = right === null ? undefined : sequence.clips[right];
      if (after) {
        add(right, "start", box.left + box.width - after.start * scale);
      }
      if (before) {
        add(left, "end", endOf(before) * scale - box.left);
      }
    }
  }
  return covered;
}

function byClip(cues: Cue[]): Map<string, Cue[]> {
  const grouped = new Map<string, Cue[]>();
  for (const cue of cues) {
    grouped.set(cue.clip, [...(grouped.get(cue.clip) ?? []), cue]);
  }
  return grouped;
}

function Clips({ rows }: { rows: Layout }) {
  const { sequence, fps } = useStore(shown);
  const scale = useStore(view, (current) => current.scale);
  const near = useStore(drawn);
  const landing = useStore(feedback, (current) => current.landing);
  const arriving = useStore(feedback, (current) => current.arriving);
  const onto = useStore(feedback, (current) => current.onto);
  const problems = useStore(stage, (current) => current.problems);
  const cues = byClip(useStore(stage, (current) => current.cues));
  const picked = new Set(useSelectedClips());
  const covered = coveredBy(sequence, scale);
  const known = useKnown();
  if (!known) {
    return null;
  }

  return clipsNear(sequence, near).map(([id, clip]) => {
    const track = trackOf(sequence, clip);
    const kind = track?.kind ?? "visual";
    const { top, height } = placeOf(rows, clip.track, kind);
    const left = pixel(clip.start, scale);
    const width = Math.max(1, pixel(endOf(clip), scale) - left);
    return (
      <ClipView
        key={id}
        id={id}
        clip={clip}
        facts={factsOf(
          clip,
          track,
          kind,
          sequence,
          known,
          problems.find((problem) => problem.id === id)?.message ?? null,
        )}
        fps={fps}
        scale={scale}
        left={left}
        width={width}
        top={top}
        height={height}
        from={Math.max(0, Math.floor(near.from * scale) - left)}
        to={Math.min(width, Math.ceil(near.to * scale) - left)}
        coveredStart={covered.get(id)?.start ?? 0}
        coveredEnd={covered.get(id)?.end ?? 0}
        cues={cues.get(id)}
        isPicked={picked.has(id)}
        state={
          landing.has(id) ? "landing" : arriving.has(id) ? "arriving" : "rest"
        }
        isTarget={onto.has(id)}
      />
    );
  });
}

function Transitions({ rows }: { rows: Layout }) {
  const { sequence } = useStore(shown);
  const scale = useStore(view, (current) => current.scale);
  const near = useStore(drawn);
  const known = useKnown();
  const problems = useStore(stage, (current) => current.problems);
  const picked = useStore(editor, ({ selection }) =>
    selection?.kind === "transition" ? selection.ids[0] : null,
  );
  if (!known) {
    return null;
  }

  return Object.entries(sequence.transitions).map(([id, transition]) => {
    const box = transitionBox(sequence, id, scale);
    const track = trackOfTransition(sequence, id);
    if (
      !box ||
      track === null ||
      box.left + box.width < near.from * scale ||
      box.left > near.to * scale
    ) {
      return null;
    }
    const component = known.components.get(transition.component);
    const { top, height } = placeOf(
      rows,
      track,
      sequence.tracks.find((each) => each.id === track)?.kind ?? "visual",
    );
    return (
      <TransitionView
        key={id}
        id={id}
        name={component?.title ?? transition.component}
        duration={transition.duration}
        align={alignOf(transition)}
        left={Math.round(box.left)}
        width={Math.round(box.width)}
        top={top}
        height={height}
        isPicked={picked === id}
        problem={
          problems.find((problem) => problem.id === id)?.message ??
          (component ? component.problem : "Missing")
        }
      />
    );
  });
}
