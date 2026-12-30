import { memo, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { LoadingMark } from "@/components/ui/loading-mark";
import { Tooltip } from "@/components/ui/tooltip";
import type { AppSettings, Asset, LinkedFolder } from "@/connection/api";
import { addToTimeline } from "@/features/assets/browse";
import { CutName, FileEntry } from "@/features/assets/FileEntry";
import { EDGES, INDENTS, KIND_ICONS } from "@/features/assets/looks";
import { inTop, REFERENCES, topOf, type Row } from "@/features/assets/tree";
import type { Use } from "@/features/assets/uses";
import { countLabel } from "@/lib/format";
import { baseName } from "@/lib/paths";
import { cn } from "@/lib/utils";

/** What there is to know of a linked folder: where it is, and whether all of it shows. */
const linkTitle = ({ folder, is_missing, is_cut }: LinkedFolder) =>
  is_missing
    ? `${folder} is not there now.`
    : is_cut
      ? `${folder}\nHas more files than show here.`
      : folder;

/**
 * An entry of the tree, as the view has it. What can be dragged is its `data-handle`, so a box can be drawn from the
 * rest of its line. It is drawn again only when something of it changes, which keeps selecting quick among hundreds.
 */
export const FileItem = memo(function FileItem({
  row,
  view,
  asset,
  link,
  uses,
  arriving,
  sent,
  picked,
  cut,
  going,
  into,
  stop,
  naming,
}: {
  row: Row;
  view: AppSettings["asset_view"];
  /** What there is to know of a file; none for a folder. */
  asset?: Asset;
  /** The folder elsewhere that this one stands for; none for the video's own. */
  link?: LinkedFolder;
  uses: Use[];
  /** Whether it is on its way in. */
  arriving: boolean;
  /** How much of it has come, from 0 to 1, when that is known. */
  sent?: number;
  /** Whether it is selected, and "back" when something else in the editor is picked as well. */
  picked: boolean | "back";
  /** Whether it waits to be pasted somewhere else. */
  cut: boolean;
  /** Whether it is being moved or deleted. */
  going: boolean;
  /** Whether a drop now would land in it. */
  into: boolean;
  /** Whether it is the entry the Tab key stops at. */
  stop: boolean;
  /** The field its name is being typed in, in place of the name. */
  naming?: ReactNode;
}) {
  const { path, folder, depth, open } = row;
  const tile = view === "grid" && !folder;
  const list = view === "list";
  const said = link ? linkTitle(link) : inTop(path);
  const used =
    uses.length > 0 ? `\nUsed by ${countLabel(uses.length, "clip")}` : "";
  return (
    <div
      role="treeitem"
      aria-level={depth + 1}
      aria-selected={picked !== false}
      aria-expanded={folder ? open : undefined}
      aria-busy={arriving || going || undefined}
      title={said + (list ? used : "")}
      data-path={path}
      data-handle={tile || undefined}
      draggable={tile && !naming && !arriving}
      tabIndex={stop ? 0 : -1}
      style={{
        paddingLeft: tile ? undefined : EDGES[view] + depth * INDENTS[view],
      }}
      className={cn(
        "group relative flex cursor-default rounded-sm outline-none focus-visible:focus-ring",
        tile
          ? "flex-col gap-0.5 p-1"
          : cn(
              "items-center pr-1.5",
              list ? "h-6.5 gap-1" : folder ? "h-7 gap-1" : "h-10 gap-2",
            ),
        picked === "back"
          ? "bg-hover"
          : picked
            ? "bg-accent-soft"
            : "hover:bg-hover",
        cut && "opacity-50",
        // Most are done before it would show.
        going && !cut && "opacity-50 transition-opacity delay-300",
        // The folder a drop would land in is outlined.
        into && "ring-1 ring-accent ring-inset",
      )}
    >
      {folder ? (
        <>
          <span data-toggle aria-hidden className="-m-1 p-1">
            <Icon
              name="chevron"
              className={cn(
                "text-ink-muted transition-transform",
                !open && "-rotate-90",
              )}
            />
          </span>
          <span
            data-handle
            draggable={!naming && !arriving}
            className={cn("flex min-w-0 items-center", naming && "flex-1")}
          >
            <Icon
              name={
                link ? (link.is_missing ? "warning" : "folder-link") : "folder"
              }
              className={cn(
                "mr-2",
                link?.is_missing ? "text-danger" : "text-ink-muted",
              )}
            />
            {naming ?? <CutName name={baseName(path)} folder />}
          </span>
          {arriving && <LoadingMark className="ml-1" />}
          {!naming && !list && (
            <span
              aria-label={countLabel(row.count, "file")}
              className="ml-auto shrink-0 pl-1 mono-annotation text-ink-muted"
            >
              {row.count}
              {link?.is_cut && "+"}
            </span>
          )}
        </>
      ) : (
        asset &&
        (list ? (
          <>
            {uses.length > 0 && (
              <span className="absolute inset-y-1 left-0 w-0.5 rounded-sm bg-accent" />
            )}
            {/* As wide as the chevron of what it is under, so the icons line up. */}
            <span className="w-4 shrink-0" />
            <span
              data-handle
              draggable={!naming && !arriving}
              className={cn("flex min-w-0 items-center", naming && "flex-1")}
            >
              <Icon
                name={KIND_ICONS[asset.kind]}
                className="mr-2 text-ink-muted"
              />
              {naming ?? <CutName name={baseName(path)} />}
            </span>
            {arriving && (
              <span className="ml-1 flex shrink-0 items-center gap-1.5">
                <LoadingMark />
                {sent !== undefined && (
                  <span className="mono-annotation text-ink-muted">
                    {Math.round(sent * 100)}%
                  </span>
                )}
              </span>
            )}
            {!naming &&
              !arriving &&
              asset.kind !== "other" &&
              topOf(path) !== REFERENCES && (
                <Tooltip content="Add at the playhead" side="right">
                  <Button
                    size="sm"
                    icon
                    tabIndex={-1}
                    aria-label={`Add ${baseName(path)} to the timeline`}
                    onClick={() => addToTimeline([path])}
                    onDoubleClick={(event) => event.stopPropagation()}
                    className="ml-auto size-5 text-ink-muted opacity-0 group-hover:opacity-100 hover:text-accent-ink"
                  >
                    <Icon name="add" />
                  </Button>
                </Tooltip>
              )}
          </>
        ) : (
          <FileEntry
            asset={asset}
            uses={uses}
            grid={tile}
            arriving={arriving}
            sent={sent}
            naming={naming}
          />
        ))
      )}
    </div>
  );
});
