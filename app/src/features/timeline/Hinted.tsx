import type { Reference } from "@/connection/api";
import { hinted } from "@/features/feedback/references";
import { pixel } from "@/features/timeline/along";
import { placeOf } from "@/features/timeline/rows";
import { layout, shown, view } from "@/features/timeline/state";
import { trackOfTransition, transitionBox } from "@/features/timeline/zones";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { trackOf } from "@/timeline/edits";
import { endOf } from "@/timeline/time";

/** What a chip under the pointer is about, picked out on the timeline for as long as it is. */
export function Hinted() {
  const references = useStore(hinted);
  const id = useStore(shown, (current) => current.id);
  return references
    .filter(({ sequence }) => sequence === id)
    .map((reference, index) => <Hint key={index} reference={reference} />);
}

function Hint({
  reference: { kind, id, start, end, marks },
}: {
  reference: Reference;
}) {
  const { sequence } = useStore(shown);
  const rows = useStore(layout);
  const scale = useStore(view, (current) => current.scale);

  if (kind === "clip" && id !== null) {
    const clip = sequence.clips[id];
    if (!clip) {
      return null;
    }
    const left = pixel(clip.start, scale);
    return (
      <>
        <Around
          left={left}
          width={pixel(endOf(clip), scale) - left}
          {...placeOf(
            rows,
            clip.track,
            trackOf(sequence, clip)?.kind ?? "visual",
          )}
        />
        {marks.length > 0 && start !== null && (
          <Stretch left={pixel(start, scale)} width={1} />
        )}
      </>
    );
  }
  if (kind === "transition" && id !== null) {
    const box = transitionBox(sequence, id, scale);
    const track = trackOfTransition(sequence, id);
    return box && track !== null ? (
      <Around
        left={box.left}
        width={box.width}
        {...placeOf(rows, track, "visual")}
      />
    ) : null;
  }
  if (kind === "track") {
    const row = rows.rows.find(({ track }) => track.id === id);
    return row ? (
      <div
        aria-hidden
        className="pointer-events-none absolute z-30 w-dvw border-y-2 border-accent-ink"
        style={{
          left: "calc(var(--from) * 1px)",
          top: row.top,
          height: row.height,
        }}
      />
    ) : null;
  }
  if (start === null) {
    return null;
  }
  const left = pixel(start, scale);
  return (
    <Stretch
      left={left}
      width={Math.max(1, pixel(end ?? start, scale) - left)}
    />
  );
}

function Around(box: {
  left: number;
  top: number;
  width: number;
  height: number;
}) {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute z-30 -m-0.75 box-content border-3 border-accent-ink"
      style={box}
    />
  );
}

/** A moment, or a stretch of the video, over every row. */
function Stretch({ left, width }: { left: number; width: number }) {
  return (
    <div
      aria-hidden
      className={cn(
        "pointer-events-none absolute inset-y-0 z-30 bg-accent-ink",
        width > 1 && "opacity-25",
      )}
      style={{ left, width }}
    />
  );
}
