import { memo, type KeyboardEvent } from "react";

import type { Clip } from "@/connection/api";
import { ClipFace, type Facts } from "@/features/timeline/ClipFace";
import { isSameFacts } from "@/features/timeline/facts";
import { KIND_NAMES } from "@/features/timeline/looks";
import { openById, pickClip } from "@/features/timeline/pressing";
import { scrollTo, view } from "@/features/timeline/state";
import { hasControl } from "@/lib/keys";
import { cn } from "@/lib/utils";
import type { Cue } from "@/stage/protocol";
import { lengthLabel, timecode } from "@/timeline/time";

export type ClipViewProps = {
  id: string;
  clip: Clip;
  facts: Facts;
  fps: number;
  scale: number;
  left: number;
  width: number;
  top: number;
  height: number;
  /** The part of it that is drawn, in pixels from its start. */
  from: number;
  to: number;
  coveredStart: number;
  coveredEnd: number;
  cues: Cue[] | undefined;
  isPicked: boolean;
  /** Where one being moved will land, or one from outside, rather than a clip at rest. */
  state: "rest" | "landing" | "arriving";
  /** Whether what is dragged over the timeline would go on it. */
  isTarget: boolean;
};

/** Bring a clip that got the focus into view, sideways; the browser does the rest. */
function reveal(left: number, width: number) {
  const { scale, from, width: page } = view.get();
  const x = left - from * scale;
  if (x + Math.min(width, page / 2) > page || x + width < 0) {
    scrollTo((left - page / 4) / scale);
  }
}

function sameProps(a: ClipViewProps, b: ClipViewProps): boolean {
  return (Object.keys(b) as (keyof ClipViewProps)[]).every((key) =>
    key === "facts" ? isSameFacts(a.facts, b.facts) : a[key] === b[key],
  );
}

/** A clip on its track. Kept by hand, since a drag changes one clip of the hundreds that one list makes. */
export const ClipView = memo(function ClipView({
  id,
  clip,
  facts,
  fps,
  scale,
  left,
  width,
  top,
  height,
  from,
  to,
  coveredStart,
  coveredEnd,
  cues,
  isPicked,
  state,
  isTarget,
}: ClipViewProps) {
  // A pixel of the track shows between clips that touch, so a cut is seen between two of one color.
  const shownWidth = Math.max(1, width - (width > 3 ? 1 : 0));
  const place = { left, top, width: shownWidth, height };

  if (state === "landing") {
    return (
      <div
        aria-hidden
        className="absolute z-10 border border-accent-ink bg-accent-soft"
        style={place}
      />
    );
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Enter") {
      event.preventDefault();
      if (isPicked && !hasControl(event) && !event.shiftKey) {
        openById(id);
      } else {
        pickClip(id, { ctrl: hasControl(event), shift: event.shiftKey });
      }
    }
  };

  return (
    <div
      data-clip={id}
      role="button"
      tabIndex={0}
      aria-pressed={isPicked}
      aria-label={`${facts.name}, ${KIND_NAMES[facts.kind]}, ${lengthLabel(clip.duration)} at ${timecode(clip.start, fps)}`}
      title={width < 112 ? facts.name : undefined}
      onKeyDown={onKeyDown}
      onFocus={(event) => {
        if (event.currentTarget.matches(":focus-visible")) {
          reveal(left, width);
        }
      }}
      className={cn(
        "absolute",
        isPicked && "z-10",
        state === "arriving" && "z-10 opacity-80",
      )}
      style={{ ...place, "--left": left } as React.CSSProperties}
    >
      <ClipFace
        clip={clip}
        facts={facts}
        scale={scale}
        width={shownWidth}
        height={height}
        drawn={{ from, to }}
        covered={{ start: coveredStart, end: coveredEnd }}
        cues={cues}
        isPicked={isPicked}
      />
      {(isPicked || isTarget || state === "arriving") && (
        <span
          aria-hidden
          className={cn(
            "pointer-events-none absolute -inset-0.5 border-accent-ink",
            isTarget ? "border-2" : "border",
          )}
        />
      )}
      {isPicked && !facts.isLocked && width >= 24 && (
        <>
          <span aria-hidden className={cn(HANDLE, "-left-1")} />
          <span aria-hidden className={cn(HANDLE, "-right-1")} />
        </>
      )}
    </div>
  );
}, sameProps);

const HANDLE =
  "pointer-events-none absolute top-1/2 h-4 w-1 -translate-y-1/2 bg-accent-ink";
