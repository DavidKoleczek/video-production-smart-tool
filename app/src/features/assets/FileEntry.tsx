import { useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { LoadingMark } from "@/components/ui/loading-mark";
import { Tooltip } from "@/components/ui/tooltip";
import type { Asset } from "@/connection/api";
import { REFERENCES, topOf } from "@/features/assets/tree";
import type { Use } from "@/features/assets/uses";
import { addToTimeline, goToUses } from "@/features/assets/browse";
import { Thumb } from "@/features/assets/Thumb";
import { countLabel, sizeLabel } from "@/lib/format";
import { baseName, splitName } from "@/lib/paths";
import { cn } from "@/lib/utils";
import { lengthLabel } from "@/timeline/time";

// What of a name stays when it has no room, beside its extension: takes and versions differ at the end.
const TAIL = 4;

/** A name cut in its middle where it has no room, so how it ends still shows. */
export function CutName({
  name,
  folder = false,
  className,
}: {
  name: string;
  /** Whether it has no extension to keep whole. */
  folder?: boolean;
  className?: string;
}) {
  const [stem, extension] = folder ? [name, ""] : splitName(name);
  const at = stem.length > TAIL * 2 ? stem.length - TAIL : stem.length;
  return (
    <span className={cn("flex min-w-0 whitespace-pre", className)}>
      <span
        className={cn(
          "overflow-hidden text-ellipsis",
          at < stem.length && "min-w-5",
        )}
      >
        {stem.slice(0, at)}
      </span>
      <span className="shrink-0">
        {stem.slice(at)}
        {extension}
      </span>
    </span>
  );
}

/** What there is to know of a file in a word or two: how long it is, else how large. */
function measureOf(asset: Asset): string {
  if (asset.duration !== null) {
    return lengthLabel(asset.duration);
  }
  if (asset.kind === "video" || asset.kind === "audio") {
    return "Can't be read";
  }
  return asset.width !== null
    ? `${asset.width} × ${asset.height}`
    : sizeLabel(asset.size_bytes);
}

/** A file with a picture of it, its name, how long or large it is, and how often it is used: as a line, or as a tile. */
export function FileEntry({
  asset,
  uses,
  grid,
  arriving,
  sent,
  naming,
}: {
  asset: Asset;
  uses: Use[];
  grid: boolean;
  /** Whether it is on its way in, when there is nothing to see of it yet. */
  arriving: boolean;
  /** How much of it has come, from 0 to 1, when that is known. */
  sent?: number;
  /** The field its name is being typed in, in place of the name. */
  naming?: ReactNode;
}) {
  const [at, setAt] = useState<number | null>(null);
  const name = baseName(asset.path);
  const about = (
    <>
      {arriving ? (
        <span
          data-thumb
          className={cn(
            "mb-1 grid aspect-video shrink-0 place-items-center bg-canvas",
            grid ? "w-full" : "w-12",
          )}
        >
          <LoadingMark />
        </span>
      ) : (
        <Thumb
          asset={asset}
          uses={uses}
          at={at}
          onScrub={setAt}
          height={grid ? 180 : 96}
          className={grid ? "w-full" : "w-12"}
        />
      )}
      <span className={cn("min-w-0", (grid || naming) && "w-full")}>
        {naming ?? (
          // A tile has no room for the extension, and its picture says as much.
          <CutName name={grid ? splitName(name)[0] : name} folder={grid} />
        )}
        <span className="flex min-w-0 gap-1.5 mono-annotation whitespace-nowrap text-ink-muted">
          <span className="min-w-0 truncate">
            {arriving
              ? sent === undefined
                ? "Copying"
                : `${Math.round(sent * 100)}%`
              : at === null
                ? measureOf(asset)
                : lengthLabel(at)}
          </span>
          {uses.length > 0 && (
            <button
              type="button"
              tabIndex={-1}
              title="Select its clips on the timeline"
              onClick={() => goToUses(uses)}
              onDoubleClick={(event) => event.stopPropagation()}
              className="shrink-0 cursor-default rounded-sm text-accent-ink hover:underline"
            >
              {countLabel(uses.length, "use")}
            </button>
          )}
        </span>
      </span>
    </>
  );
  return (
    <>
      {grid ? (
        about
      ) : (
        <span
          data-handle
          draggable={!naming && !arriving}
          className={cn("flex min-w-0 items-center gap-2", naming && "flex-1")}
        >
          {about}
        </span>
      )}
      {!naming &&
        !arriving &&
        asset.kind !== "other" &&
        topOf(asset.path) !== REFERENCES && (
          <Tooltip content="Add at the playhead" side="right">
            <Button
              variant="secondary"
              size="sm"
              icon
              tabIndex={-1}
              aria-label={`Add ${name} to the timeline`}
              onClick={() => addToTimeline([asset.path])}
              onDoubleClick={(event) => event.stopPropagation()}
              className={cn(
                "absolute opacity-0 group-hover:opacity-100 focus-visible:opacity-100",
                grid ? "top-2 right-2" : "top-1/2 right-1.5 -translate-y-1/2",
              )}
            >
              <Icon name="add" />
            </Button>
          </Tooltip>
        )}
    </>
  );
}
