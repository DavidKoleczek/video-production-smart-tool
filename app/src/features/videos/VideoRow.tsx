import { useRef, useState, type RefObject } from "react";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Kbd } from "@/components/ui/kbd";
import { LoadingMark } from "@/components/ui/loading-mark";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from "@/components/ui/menu";
import type { VideoSummary } from "@/connection/api";
import { VideoPicture } from "@/features/videos/VideoPicture";
import { useAgo } from "@/lib/time";
import { cn } from "@/lib/utils";
import { lengthLabel } from "@/timeline/time";

export type VideoActions = {
  onOpen: () => void;
  onRename: () => void;
  onDuplicate: () => void;
  onShow: () => void;
  onDelete: () => void;
};

function Items({
  isReadable,
  onRename,
  onDuplicate,
  onShow,
  onDelete,
}: VideoActions & { isReadable: boolean }) {
  return (
    <>
      {isReadable && (
        <>
          <MenuItem onClick={onRename}>
            <Icon name="rename" />
            <span className="flex-1 pr-4">Rename</span>
            <Kbd>F2</Kbd>
          </MenuItem>
          <MenuItem onClick={onDuplicate}>
            <Icon name="copy" />
            Duplicate
          </MenuItem>
        </>
      )}
      <MenuItem onClick={onShow}>
        <Icon name="folder" />
        Show its folder
      </MenuItem>
      <MenuSeparator />
      <MenuItem onClick={onDelete} className="text-danger">
        <Icon name="delete" />
        Delete
      </MenuItem>
    </>
  );
}

/** The title being written over. Enter or leaving it keeps what is typed, and Escape what was there. */
function TitleField({
  title,
  typingRef,
  onDone,
}: {
  title: string;
  /** What has the focus, which this takes while it is there. */
  typingRef: RefObject<HTMLInputElement | null>;
  /** Takes the new title; null when it stays. */
  onDone: (title: string | null) => void;
}) {
  const [typed, setTyped] = useState(title);
  // Keeping it takes the field away, which a browser may report as it being left.
  const isDone = useRef(false);
  const settle = (keep: boolean) => {
    if (!isDone.current) {
      isDone.current = true;
      const next = typed.trim();
      onDone(keep && next && next !== title ? next : null);
    }
  };
  return (
    <input
      ref={(input) => {
        const before = typingRef.current;
        typingRef.current = input;
        input?.focus();
        input?.select();
        return () => {
          typingRef.current = before;
        };
      }}
      aria-label="Title"
      value={typed}
      spellCheck={false}
      autoComplete="off"
      onChange={(event) => setTyped(event.target.value)}
      onBlur={() => settle(true)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          settle(event.key === "Enter");
        }
      }}
      className="-mx-1 h-5 w-full rounded-sm border border-ink bg-panel px-0.75 font-medium text-ink outline-none"
    />
  );
}

/** One of the workspace's videos, with what is done with it on a right click and at its end. */
export function VideoRow({
  id,
  video,
  isOpen,
  isActive,
  isNaming,
  isCopying,
  typingRef,
  onPoint,
  onNamed,
  ...actions
}: VideoActions & {
  /** What the field the list is worked from calls it by. */
  id: string;
  video: VideoSummary;
  isOpen: boolean;
  isActive: boolean;
  isNaming: boolean;
  isCopying: boolean;
  typingRef: RefObject<HTMLInputElement | null>;
  onPoint: () => void;
  onNamed: (title: string | null) => void;
}) {
  const changed = useAgo(video.modified);
  const { title, duration, problem } = video;
  const items = <Items {...actions} isReadable={!problem} />;
  const words = (
    <span className="flex min-w-0 flex-1 flex-col">
      {isNaming ? (
        <TitleField title={title} typingRef={typingRef} onDone={onNamed} />
      ) : (
        <span className="truncate font-medium">{title}</span>
      )}
      <span
        className={cn(
          "truncate mono-annotation",
          problem
            ? "text-danger"
            : video.is_worked_on
              ? "text-accent-ink"
              : "text-ink-muted",
        )}
      >
        {isCopying
          ? "Copying"
          : problem
            ? "Can't be read"
            : video.is_worked_on
              ? "An agent is at work"
              : `${duration > 0 ? lengthLabel(duration) : "Empty"} · ${changed}`}
      </span>
    </span>
  );
  return (
    <ContextMenu>
      <ContextMenuTrigger
        render={
          <div
            role="row"
            aria-selected={isOpen}
            onPointerMove={onPoint}
            className={cn(
              "flex items-center gap-1 rounded-sm pr-1.5",
              isActive && "bg-hover",
            )}
          />
        }
      >
        <div role="gridcell" id={id} className="min-w-0 flex-1">
          {isNaming ? (
            <div className="flex h-12 items-center gap-2.5 pl-1.5">
              <VideoPicture video={video} />
              {words}
            </div>
          ) : (
            <button
              type="button"
              // The field above the list keeps the focus, and moves along the list with the arrow keys.
              tabIndex={-1}
              onMouseDown={(event) => event.preventDefault()}
              onClick={actions.onOpen}
              title={problem ?? undefined}
              className="flex h-12 w-full min-w-0 cursor-default items-center gap-2.5 pl-1.5 text-left outline-none"
            >
              <VideoPicture video={video} />
              {words}
            </button>
          )}
        </div>
        {isOpen && <Icon name="check" className="mx-1 text-accent-ink" />}
        <div role="gridcell" className="grid w-6 shrink-0 place-items-center">
          {isCopying ? (
            <LoadingMark size={8} />
          ) : (
            <Menu>
              <MenuTrigger
                render={
                  <Button
                    size="sm"
                    icon
                    tabIndex={isActive ? 0 : -1}
                    aria-label={`More for ${title}`}
                  />
                }
                className={cn(
                  "aria-expanded:opacity-100",
                  !isActive && "opacity-0",
                )}
              >
                <Icon name="more" />
              </MenuTrigger>
              <MenuContent align="end" returnFocus={typingRef}>
                {items}
              </MenuContent>
            </Menu>
          )}
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent returnFocus={typingRef}>{items}</ContextMenuContent>
    </ContextMenu>
  );
}
