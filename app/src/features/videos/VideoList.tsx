import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";

import { Input } from "@/components/ui/field";
import { Icon } from "@/components/ui/icon";
import { LoadingMark } from "@/components/ui/loading-mark";
import { Notice } from "@/components/ui/notice";
import { overlay } from "@/features/editor/ui";
import { matching } from "@/features/videos/listing";
import { goToVideo } from "@/features/videos/route";
import { VideoRow } from "@/features/videos/VideoRow";
import {
  deleting,
  dismissVideosError,
  duplicateVideo,
  loadVideos,
  renameVideo,
  showVideo,
  useVideos,
} from "@/features/videos/videos";
import { opening } from "@/features/video/video";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

/** Stands for making a video among the ids of those there are. */
const NEW = "";

const intoView = (row: Element | null) =>
  row?.scrollIntoView({ block: "nearest" });

/**
 * The videos of the workspace, the one changed last first, to go to one or to start another. The field on top has the
 * focus: typing narrows them, the arrows move along them, and Enter goes.
 */
export function VideoList({ onDone }: { onDone: () => void }) {
  const { videos, copying, error } = useVideos();
  const openId = useStore(opening, ({ id }) => id);
  const [query, setQuery] = useState("");
  // The row the keyboard or the pointer went to; null until either did.
  const [pointed, setPointed] = useState<string | null>(null);
  const [naming, setNaming] = useState<string | null>(null);
  const typing = useRef<HTMLInputElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const prefix = useId();
  const cellOf = (id: string) => `${prefix}${id}`;

  useEffect(() => {
    void loadVideos();
    // An agent may have made one meanwhile.
    const onFocus = () => void loadVideos();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);

  // Back in the field above the list once a title is written.
  useEffect(() => {
    if (naming === null) {
      typing.current?.focus();
    }
  }, [naming]);

  const isRead = videos !== null;
  useEffect(() => {
    if (isRead) {
      intoView(grid.current!.querySelector("[aria-selected=true]"));
    }
  }, [isRead]);

  const found = matching(videos ?? [], query);
  const ids = [...found.map(({ id }) => id), NEW];
  const active =
    pointed !== null && ids.includes(pointed)
      ? pointed
      : openId !== null && query === "" && ids.includes(openId)
        ? openId
        : ids[0];

  const open = (id: string) => {
    if (id === NEW) {
      overlay.set("new-video");
      return;
    }
    onDone();
    goToVideo(id);
  };
  const point = (id: string) => {
    setPointed(id);
    intoView(document.getElementById(cellOf(id)));
  };
  const rename = (id: string) => {
    if (found.some((video) => video.id === id && !video.problem)) {
      setPointed(id);
      setNaming(id);
    }
  };
  const duplicate = async (id: string) => {
    const copy = await duplicateVideo(id);
    if (copy) {
      setQuery("");
      setPointed(copy);
    }
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const at = ids.indexOf(active);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const by = event.key === "ArrowDown" ? 1 : -1;
      point(ids[(at + by + ids.length) % ids.length]);
    } else if (event.key === "Enter") {
      open(active);
    } else if (event.key === "F2") {
      rename(active);
    } else {
      return;
    }
    event.preventDefault();
  };

  return (
    <>
      <div className="relative">
        <Icon
          name="search"
          className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-ink-muted"
        />
        <Input
          ref={typing}
          role="combobox"
          aria-label="Find a video"
          aria-expanded
          aria-haspopup="grid"
          aria-controls={`${prefix}-videos`}
          aria-activedescendant={cellOf(active)}
          placeholder="Find a video"
          spellCheck={false}
          autoComplete="off"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setPointed(null);
          }}
          onKeyDown={onKeyDown}
          className="pl-7.5"
        />
      </div>
      {error && (
        <Notice onDismiss={dismissVideosError} className="mt-1">
          {error}
        </Notice>
      )}
      <div
        ref={grid}
        role="grid"
        id={`${prefix}-videos`}
        aria-label="Videos"
        aria-busy={!isRead}
      >
        <div
          role="rowgroup"
          className="mt-1 max-h-[min(26rem,calc(100dvh-10rem))] overflow-y-auto"
        >
          {found.map((video) => (
            <VideoRow
              key={video.id}
              id={cellOf(video.id)}
              video={video}
              isOpen={video.id === openId}
              isActive={video.id === active}
              isNaming={video.id === naming}
              isCopying={video.id === copying}
              typingRef={typing}
              onPoint={() => setPointed(video.id)}
              onOpen={() => open(video.id)}
              onRename={() => rename(video.id)}
              onNamed={(title) => {
                setNaming(null);
                if (title) {
                  void renameVideo(video.id, title);
                }
              }}
              onDuplicate={() => void duplicate(video.id)}
              onShow={() => void showVideo(video.id)}
              onDelete={() => {
                onDone();
                deleting.set(video);
              }}
            />
          ))}
          {!isRead && !error && (
            <div className="grid h-12 place-items-center">
              <LoadingMark size={12} />
            </div>
          )}
          {found.length === 0 && query !== "" && (
            <p className="px-2 py-3.5 text-center text-ink-muted">
              No video has that in its title.
            </p>
          )}
        </div>
        <hr className="-mx-1 my-1 border-line" />
        <div role="row">
          <div role="gridcell" id={cellOf(NEW)}>
            <button
              type="button"
              tabIndex={active === NEW ? 0 : -1}
              onMouseDown={(event) => event.preventDefault()}
              onPointerMove={() => setPointed(NEW)}
              onClick={() => open(NEW)}
              className={cn(
                "flex h-7 w-full cursor-default items-center gap-2 rounded-sm px-2 outline-none",
                active === NEW && "bg-hover",
              )}
            >
              <Icon name="add" />
              New video
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
