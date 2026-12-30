import { Icon, type IconName } from "@/components/ui/icon";
import { pixel } from "@/features/timeline/along";
import { useKnown } from "@/features/timeline/known";
import { placeOf } from "@/features/timeline/rows";
import { layout, shown, view } from "@/features/timeline/state";
import { review } from "@/features/versions/reviewing";
import type { Clip } from "@/connection/api";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import type { Kind } from "@/timeline/edits";
import { nameOf } from "@/timeline/labels";
import { endOf, sameFrame } from "@/timeline/time";

/**
 * What differs between the two versions that are compared, drawn on the one that shows: a dashed outline around what
 * the other does not have, and an empty one where the other has something this does not, or has it elsewhere. Clips
 * that only moved along with a change before them are told of once, on the first.
 */
export function Differences() {
  const { document, id, sequence, fps, other, readOnly } = useStore(shown);
  const rows = useStore(layout);
  const scale = useStore(view, (current) => current.scale);
  const known = useKnown();
  const { changes, isOlder } = useStore(review);
  if (!other || !document || !known) {
    return null;
  }
  // The version may be one to come, such as an agent's proposal, rather than one from before.
  const isBefore = readOnly === isOlder;

  const kindOn = (track: string): Kind =>
    [...sequence.tracks, ...other.sequence.tracks].find(
      (each) => each.id === track,
    )?.kind ?? "visual";
  const boxOf = (clip: Clip) => {
    const left = pixel(clip.start, scale);
    return {
      ...placeOf(rows, clip.track, kindOn(clip.track)),
      left,
      width: Math.max(2, pixel(endOf(clip), scale) - left),
    };
  };
  const words = !isBefore
    ? { here: "Added", there: "Removed" }
    : isOlder
      ? { here: "Removed since", there: "Added since" }
      : { here: "Would remove", there: "Would add" };

  const ofClips = changes.filter(
    ({ what, sequence: on }) => what === "clip" && on === id,
  );
  return ofClips.map(({ id: clip, ids, name, detail }) => {
    const isGroup = ids.length > 1;
    const here = sequence.clips[clip];
    const there = other.sequence.clips[clip];
    const isElsewhere =
      !isGroup &&
      here !== undefined &&
      there !== undefined &&
      (here.track !== there.track ||
        !sameFrame(here.start, there.start, fps) ||
        !sameFrame(here.duration, there.duration, fps));
    return (
      <div key={clip} className="pointer-events-none contents">
        {there && (!here || isElsewhere) && (
          <Outline
            box={boxOf(there)}
            word={
              here
                ? null
                : `${words.there}: ${nameOf(there, { ...known, document: other.document })}`
            }
            icon={here ? null : isBefore ? "add" : "delete"}
            className="z-10 border border-line-control text-ink-muted"
          />
        )}
        {here && (
          <Outline
            box={boxOf(here)}
            word={isGroup ? `${name} ${detail}` : there ? detail : words.here}
            icon={there ? "rename" : isBefore ? "delete" : "add"}
            isMark
            isLoose={isGroup}
            className={cn(
              "z-20",
              !there && "-m-0.5 border-2 border-dashed border-accent-ink p-0.5",
            )}
          />
        )}
      </div>
    );
  });
}

function Outline({
  box,
  word,
  icon,
  isMark = false,
  isLoose = false,
  className,
}: {
  box: { left: number; top: number; width: number; height: number };
  word: string | null;
  icon: IconName | null;
  /** Whether its words are on a clip, which they need a ground of their own to be read on. */
  isMark?: boolean;
  /** Whether its words may go on past the clip, since they are about those after it as well. */
  isLoose?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn("pointer-events-none absolute box-content", className)}
      style={box}
    >
      {word && (box.width >= 40 || isLoose) && (
        <span
          className={cn(
            "absolute bottom-0.5 left-0.5 flex items-center gap-1 text-caption whitespace-nowrap",
            !isLoose && "max-w-[calc(100%-4px)]",
            isMark && "bg-accent px-1 text-on-accent",
          )}
        >
          {icon && <Icon name={icon} className="size-3" />}
          <span className="truncate">{word}</span>
        </span>
      )}
    </div>
  );
}
