import { Icon } from "@/components/ui/icon";
import { Tooltip } from "@/components/ui/tooltip";
import type { Reference } from "@/connection/api";
import {
  folded,
  lookOf,
  lookOfMany,
  useKnown,
} from "@/features/feedback/looks";
import { goToAll } from "@/features/feedback/references";
import { useHinting } from "@/features/feedback/useHinting";
import { cn } from "@/lib/utils";

/**
 * How a chip stands: `live` while it follows what the person points at, `kept` once it stays with the message being
 * written, and `said` in one that was sent or kept.
 */
type Standing = "live" | "kept" | "said";

const HINTS: Record<Standing, string> = {
  live: "Click to keep it with the message",
  kept: "Click to go to it",
  said: "Click to go to it",
};
const GONE = "No longer in the video";

/** Takes what it is on off the message being written. */
export function RemoveButton({
  name,
  onClick,
}: {
  name: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={`Leave out ${name}`}
      onClick={onClick}
      className="grid w-5 shrink-0 place-items-center text-ink-muted hover:bg-hover hover:text-ink focus-visible:focus-ring focus-visible:outline-none focus-visible:ring-inset"
    >
      <Icon name="close" />
    </button>
  );
}

/** One thing pointed at, or several clips picked together: what it is, its name, and when. */
function ReferenceChip({
  references,
  standing = "said",
  onPress = () => goToAll(references),
  onRemove,
}: {
  references: Reference[];
  standing?: Standing;
  onPress?: () => void;
  onRemove?: () => void;
}) {
  const known = useKnown();
  const { enter, leave } = useHinting(references);
  const { icon, tile, name, time, there } =
    references.length > 1
      ? lookOfMany(references, known)
      : lookOf(references[0], known);

  return (
    <span
      onPointerEnter={enter}
      onPointerLeave={leave}
      className={cn(
        "inline-flex h-6 max-w-full min-w-0 items-stretch overflow-hidden rounded-sm border bg-panel text-ink",
        standing === "live"
          ? "border-dashed border-accent-ink"
          : standing === "kept"
            ? "border-line-control"
            : "border-line",
        !there && "text-ink-faint",
      )}
    >
      <Tooltip
        side="top"
        content={
          <span>
            <b className="font-medium">
              {references.length > 1
                ? references.map(({ label }) => label).join(", ")
                : name}
            </b>
            <br />
            {there ? HINTS[standing] : GONE}
          </span>
        }
      >
        <button
          type="button"
          onClick={onPress}
          className="flex min-w-0 cursor-default items-center gap-1.5 pr-1.5 text-label hover:bg-hover focus-visible:focus-ring focus-visible:outline-none focus-visible:ring-inset"
        >
          <span
            className={cn(
              "flex h-full shrink-0 items-center gap-1 pl-1",
              // A clip's is a fill, with room around what is on it.
              there && tile.startsWith("bg-") && "pr-1",
              there ? tile : "text-ink-faint",
            )}
          >
            <Icon name={icon} />
          </span>
          <span className={cn("truncate", !there && "line-through")}>
            {name}
          </span>
          {time !== null && (
            <span
              className={cn(
                "shrink-0 mono-annotation",
                there ? "text-ink-muted" : "text-ink-faint",
              )}
            >
              {time}
            </span>
          )}
        </button>
      </Tooltip>
      {onRemove && (
        <RemoveButton
          name={name}
          onClick={() => {
            leave();
            onRemove();
          }}
        />
      )}
    </span>
  );
}

/** What a message points at, apart from the frames that are marked. */
export function ReferenceChips({
  references,
  standing,
  onPress,
  onRemove,
}: {
  references: Reference[];
  standing?: Standing;
  onPress?: (references: Reference[]) => void;
  onRemove?: (references: Reference[]) => void;
}) {
  return folded(references).map((run, index) => (
    <ReferenceChip
      key={index}
      references={run}
      standing={standing}
      onPress={onPress && (() => onPress(run))}
      onRemove={onRemove && (() => onRemove(run))}
    />
  ));
}
