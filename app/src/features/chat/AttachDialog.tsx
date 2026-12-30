import { useEffect, useRef, useState, type RefObject } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Icon, type IconName } from "@/components/ui/icon";
import { LoadingMark } from "@/components/ui/loading-mark";
import { Notice } from "@/components/ui/notice";
import { GROUP_LABEL } from "@/components/ui/popup";
import {
  attachmentPictureUrl,
  attachmentUrl,
  callTool,
  type AttachableFile,
  type AttachableFiles,
  type AttachableFolder,
} from "@/connection/api";
import { describe } from "@/connection/errors";
import { useAssets } from "@/features/assets/assets";
import { AttachedChip } from "@/features/chat/AttachedChips";
import { attachChosen, attachPaths, detach } from "@/features/chat/attaching";
import type { Attached } from "@/features/feedback/draft";
import { useDialogSize } from "@/features/settings/settings";
import { useOpenedVideo } from "@/features/video/video";
import { machineName } from "@/lib/paths";
import { cn } from "@/lib/utils";

const PICTURE_HEIGHT = 216;

/** What the window lists: the video's own files, what was attached before, what is pinned, or an added folder. */
type Source = "here" | "used" | "pinned" | { folder: string };

const ICONS: Record<AttachableFile["kind"], IconName> = {
  video: "film",
  image: "image",
  audio: "waveform",
  other: "file",
};

function RailItem({
  icon,
  label,
  title,
  active = false,
  busy = false,
  onClick,
  onRemove,
}: {
  icon: IconName;
  label: string;
  title?: string;
  active?: boolean;
  /** Whether a dialog it opened is showing. */
  busy?: boolean;
  onClick: () => void;
  onRemove?: () => void;
}) {
  return (
    <li className="group/rail relative">
      <button
        type="button"
        title={title}
        aria-current={active || undefined}
        onClick={onClick}
        className={cn(
          "flex h-7 w-full min-w-0 items-center gap-2 rounded-sm pr-1.5 pl-2 text-left text-label -outline-offset-2",
          active ? "bg-accent-soft" : "hover:bg-hover",
          onRemove && "group-hover/rail:pr-7 group-has-focus-visible/rail:pr-7",
        )}
      >
        <Icon name={icon} className="text-ink-muted" />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {busy && <LoadingMark />}
      </button>
      {onRemove && (
        <button
          type="button"
          aria-label={`Take out ${label}`}
          title="Take out"
          onClick={onRemove}
          className="absolute top-1 right-1 grid size-5 place-items-center rounded-sm text-ink-muted opacity-0 group-hover/rail:opacity-100 group-has-focus-visible/rail:opacity-100 hover:bg-hover hover:text-ink"
        >
          <Icon name="close" />
        </button>
      )}
    </li>
  );
}

/** A file to attach with a click, with its picture, or a way to hear it. */
function FileTile({
  file,
  isAttached,
  isPinned,
  isPlaying,
  onToggle,
  onPin,
  onPlay,
}: {
  file: AttachableFile;
  isAttached: boolean;
  isPinned: boolean;
  isPlaying: boolean;
  onToggle: () => void;
  onPin: () => void;
  onPlay: () => void;
}) {
  const { id } = useOpenedVideo();
  const hasPicture = file.kind === "image" || file.kind === "video";
  return (
    <li className="group/file relative">
      <button
        type="button"
        aria-pressed={isAttached}
        title={file.path}
        onClick={onToggle}
        className={cn(
          "flex w-full min-w-0 flex-col overflow-hidden rounded-md border text-left",
          isAttached
            ? "border-accent-ink bg-accent-soft"
            : "border-line hover:bg-hover",
        )}
      >
        <span className="relative grid aspect-video w-full place-items-center bg-canvas text-ink-muted">
          <Icon name={ICONS[file.kind]} size={24} />
          {hasPicture && (
            <img
              src={attachmentPictureUrl(id, file.path, PICTURE_HEIGHT)}
              alt=""
              loading="lazy"
              // One that cannot be drawn leaves the icon under it.
              onError={(event) => event.currentTarget.remove()}
              className="absolute inset-0 size-full bg-canvas object-contain"
            />
          )}
        </span>
        <span className="flex h-7 w-full min-w-0 items-center gap-1.5 px-2 text-label">
          <span className="min-w-0 flex-1 truncate">{file.name}</span>
          {isAttached && <Icon name="check" className="text-accent-ink" />}
        </span>
      </button>
      {file.kind === "audio" && (
        <Button
          size="sm"
          variant="secondary"
          icon
          aria-label={`${isPlaying ? "Stop" : "Play"} ${file.name}`}
          onClick={onPlay}
          className="absolute top-1.5 left-1.5"
        >
          <Icon name={isPlaying ? "stop-filled" : "play"} />
        </Button>
      )}
      <Button
        size="sm"
        variant="secondary"
        icon
        aria-pressed={isPinned}
        aria-label={`${isPinned ? "Unpin" : "Pin"} ${file.name}`}
        title={isPinned ? "Unpin" : "Pin, to find it again"}
        onClick={onPin}
        className={cn(
          "absolute top-1.5 right-1.5 group-hover/file:opacity-100 group-has-focus-visible/file:opacity-100",
          !isPinned && "opacity-0",
        )}
      >
        <Icon name={isPinned ? "pinned" : "pin"} />
      </Button>
    </li>
  );
}

function Files({
  attached,
  onClose,
}: {
  attached: Attached[];
  onClose: () => void;
}) {
  const { id, directory } = useOpenedVideo();
  const { assets } = useAssets();
  const [offered, setOffered] = useState<AttachableFiles | null>(null);
  const [source, setSource] = useState<Source>("here");
  const [listed, setListed] = useState<
    (AttachableFolder & { of: string }) | null
  >(null);
  const [query, setQuery] = useState("");
  const [asking, setAsking] = useState<"files" | "folder" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const folder = typeof source === "object" ? source.folder : null;
  const search = useRef<HTMLInputElement>(null);

  const read = async () =>
    setOffered(await callTool("list_attachable", { video: id }));
  /** Do what the person asked for, and list what there is again. */
  const change = async (work: () => Promise<unknown>) => {
    setProblem(null);
    try {
      await work();
      await read();
    } catch (cause) {
      setProblem(describe(cause));
    }
  };
  const ask = async (what: "files" | "folder", work: () => Promise<void>) => {
    if (asking === null) {
      setAsking(what);
      await change(work);
      setAsking(null);
    }
  };

  useEffect(() => {
    let isOpen = true;
    callTool("list_attachable", { video: id }).then(
      (files) => isOpen && setOffered(files),
      (cause: unknown) => isOpen && setProblem(describe(cause)),
    );
    return () => {
      isOpen = false;
    };
  }, [id]);

  useEffect(() => {
    if (folder === null) {
      return;
    }
    let isShown = true;
    callTool("list_attachable_folder", { folder }).then(
      (files) => isShown && setListed({ ...files, of: folder }),
      (cause: unknown) => {
        if (isShown) {
          setProblem(describe(cause));
          setListed({ files: [], is_cut: false, of: folder });
        }
      },
    );
    return () => {
      isShown = false;
    };
  }, [folder]);

  const here = [...assets.values()].map((asset) => ({
    name: machineName(asset.path),
    path: `${directory}/${asset.path}`,
    kind: asset.kind,
    folder: "",
    modified: asset.modified,
  }));
  const files =
    source === "here"
      ? here
      : source === "used"
        ? offered?.used
        : source === "pinned"
          ? offered?.pinned
          : listed?.of === folder
            ? listed?.files
            : undefined;
  const needle = query.trim().toLowerCase();
  const shown = files?.filter(({ name, folder: inside }) =>
    `${inside}/${name}`.toLowerCase().includes(needle),
  );
  // The app takes either slash, and the computer's own paths have its own.
  const same = (a: string, b: string) =>
    a.replaceAll("\\", "/") === b.replaceAll("\\", "/");
  const isIn = (paths: (string | null)[], path: string) =>
    paths.some((each) => each !== null && same(each, path));

  return (
    <>
      <div className="flex min-h-0 flex-1">
        <nav
          aria-label="Where to attach from"
          className="flex w-44 shrink-0 flex-col overflow-y-auto border-r border-line p-1"
        >
          <ul className="flex flex-col gap-px">
            <RailItem
              icon="film"
              label="This video"
              active={source === "here"}
              onClick={() => setSource("here")}
            />
            <RailItem
              icon="clock"
              label="Used before"
              active={source === "used"}
              onClick={() => setSource("used")}
            />
            <RailItem
              icon="pinned"
              label="Pinned"
              active={source === "pinned"}
              onClick={() => setSource("pinned")}
            />
          </ul>
          <span className={cn(GROUP_LABEL, "mt-2")}>Folders</span>
          <ul className="flex flex-col gap-px">
            {offered?.folders.map((path) => (
              <RailItem
                key={path}
                icon="folder"
                label={machineName(path)}
                title={path}
                active={folder === path}
                onClick={() => setSource({ folder: path })}
                onRemove={() => {
                  setSource((current) =>
                    typeof current === "object" ? "here" : current,
                  );
                  void change(() =>
                    callTool("pin_attachment", { path, is_pinned: false }),
                  );
                }}
              />
            ))}
            <RailItem
              icon="add"
              label="Add a folder"
              busy={asking === "folder"}
              onClick={() =>
                void ask("folder", async () => {
                  const { path } = await callTool("add_attachment_folder", {});
                  if (path !== null) {
                    setSource({ folder: path });
                  }
                })
              }
            />
          </ul>
          <ul className="mt-auto border-t border-line pt-1">
            <RailItem
              icon="file"
              label="Choose files..."
              busy={asking === "files"}
              onClick={() => void ask("files", attachChosen)}
            />
          </ul>
        </nav>
        <div className="flex min-w-0 flex-1 flex-col">
          <label className="flex h-9 shrink-0 items-center gap-2 border-b border-line px-3 text-ink-muted">
            <Icon name="search" />
            <input
              ref={search}
              type="search"
              value={query}
              placeholder="Filter"
              aria-label="Filter files"
              onChange={(event) => setQuery(event.target.value)}
              className="min-w-0 flex-1 bg-transparent text-body text-ink outline-none placeholder:text-ink-muted"
            />
          </label>
          {problem && (
            <Notice className="m-2 mb-0" onDismiss={() => setProblem(null)}>
              {problem}
            </Notice>
          )}
          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            {shown === undefined ? (
              <div className="grid h-24 place-items-center">
                <LoadingMark size={12} />
              </div>
            ) : shown.length === 0 ? (
              <p className="py-8 text-center text-ink-muted">
                {needle ? "Nothing here has that in its name." : "Nothing yet."}
              </p>
            ) : (
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-2">
                {shown.map((file) => (
                  <FileTile
                    key={file.path}
                    file={file}
                    isAttached={isIn(
                      attached.map(({ path }) => path),
                      file.path,
                    )}
                    isPinned={isIn(
                      offered?.pinned.map(({ path }) => path) ?? [],
                      file.path,
                    )}
                    isPlaying={playing === file.path}
                    onToggle={() => {
                      const there = attached.find(
                        ({ path }) => path !== null && same(path, file.path),
                      );
                      if (there) {
                        detach(there.id);
                      } else {
                        attachPaths([file.path]);
                      }
                    }}
                    onPin={() =>
                      void change(() =>
                        callTool("pin_attachment", {
                          path: file.path,
                          is_pinned: !isIn(
                            offered?.pinned.map(({ path }) => path) ?? [],
                            file.path,
                          ),
                        }),
                      )
                    }
                    onPlay={() =>
                      setPlaying((current) =>
                        current === file.path ? null : file.path,
                      )
                    }
                  />
                ))}
              </ul>
            )}
            {folder !== null && listed?.is_cut && (
              <p className="pt-3 text-center text-caption text-ink-muted">
                There are more files in it than show here.
              </p>
            )}
          </div>
        </div>
      </div>
      {playing && (
        <audio
          key={playing}
          src={attachmentUrl(playing)}
          autoPlay
          onEnded={() => setPlaying(null)}
        />
      )}
      <DialogFooter className="flex-nowrap">
        <div className="flex max-h-20 min-w-0 flex-1 flex-wrap gap-1 overflow-y-auto">
          {attached.map(({ id: each, name, path, error }) => (
            <AttachedChip
              key={each}
              name={name}
              path={path}
              error={error}
              onRemove={() => detach(each)}
            />
          ))}
        </div>
        <Button variant="primary" size="lg" onClick={onClose}>
          Done
        </Button>
      </DialogFooter>
    </>
  );
}

/** Where the files for a message are picked, each attached by a click. */
export function AttachDialog({
  open,
  onClose,
  attached,
  returnFocus,
}: {
  open: boolean;
  onClose: () => void;
  attached: Attached[];
  /** Where focus goes once it closes. */
  returnFocus: RefObject<HTMLElement | null>;
}) {
  const resizing = useDialogSize("attach");
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        title="Attach files"
        resizing={resizing}
        finalFocus={returnFocus}
        className="sm:h-[min(40rem,100%)] sm:max-w-220"
      >
        <Files attached={attached} onClose={onClose} />
      </DialogContent>
    </Dialog>
  );
}
