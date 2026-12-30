import { Fragment, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import type { AppSettings, Asset } from "@/connection/api";
import {
  linkAt,
  listings,
  loadFiles,
  useFiles,
  useUses,
} from "@/features/assets/assets";
import {
  bring,
  browsing,
  choose,
  filesIn,
  goToUses,
  link,
  lookFor,
  showKind,
} from "@/features/assets/browse";
import { DeleteDialog } from "@/features/assets/DeleteDialog";
import { hasFiles, readDrop } from "@/features/assets/drops";
import { Failures } from "@/features/assets/Failures";
import { FileControls } from "@/features/assets/FileControls";
import { CutName } from "@/features/assets/FileEntry";
import { FileFilter } from "@/features/assets/FileFilter";
import { FileTree } from "@/features/assets/FileTree";
import {
  deleteAssets,
  organizing,
  showAsset,
} from "@/features/assets/organize";
import { REFERENCES, rowsOf, topOf, type Top } from "@/features/assets/tree";
import type { Use } from "@/features/assets/uses";
import { editor } from "@/features/editor/editor";
import { useSettings } from "@/features/settings/settings";
import { video } from "@/features/video/video";
import { useWorkspaces } from "@/features/workspaces/workspaces";
import { countLabel } from "@/lib/format";
import { baseName } from "@/lib/paths";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

/** The files clips play that are not on disk, each with the way to its clips. */
function NotFound({
  missing,
  view,
}: {
  missing: [string, Use[]][];
  view: AppSettings["asset_view"];
}) {
  return (
    <ul aria-label="Files not found" className="pb-1">
      {missing.map(([path, uses]) =>
        view === "list" ? (
          <li key={path}>
            <button
              type="button"
              title={`Not found. Put a file back at ${path} to have it again.\nUsed by ${countLabel(uses.length, "clip")}`}
              onClick={() => goToUses(uses)}
              className="flex h-6.5 w-full cursor-default items-center rounded-sm pr-1.5 pl-7 text-left outline-none hover:bg-hover focus-visible:focus-ring"
            >
              <Icon name="warning" className="mr-2 text-danger" />
              <CutName name={baseName(path)} className="text-ink-muted" />
            </button>
          </li>
        ) : (
          <li
            key={path}
            title={`Put a file back at ${path} to have it again.`}
            className="flex h-10 items-center gap-2 rounded-sm px-1.5"
          >
            <span className="mb-1 grid aspect-video w-12 shrink-0 place-items-center border border-line text-danger">
              <Icon name="warning" />
            </span>
            <span className="min-w-0 flex-1">
              <CutName name={baseName(path)} className="text-ink-muted" />
              <span className="flex gap-1.5 mono-annotation whitespace-nowrap">
                <span className="min-w-0 truncate text-danger">Not found</span>
                <button
                  type="button"
                  title="Select its clips on the timeline"
                  onClick={() => goToUses(uses)}
                  className="shrink-0 cursor-default rounded-sm text-accent-ink hover:underline focus-visible:focus-ring focus-visible:outline-none"
                >
                  {countLabel(uses.length, "use")}
                </button>
              </span>
            </span>
          </li>
        ),
      )}
    </ul>
  );
}

/** An invitation to bring files in, where they would show. */
function NoFiles({ top }: { top: Top }) {
  const isReferences = top === REFERENCES;
  const directory = useStore(video, (open) => open!.directory);
  const { shown } = useWorkspaces();
  const [over, setOver] = useState(false);
  const folder = [
    ...(shown && directory.startsWith(shown)
      ? directory.slice(shown.length)
      : directory
    ).split(/[\\/]/),
    top,
  ].filter(Boolean);
  return (
    <div
      onDragOver={(event) => {
        if (hasFiles(event.dataTransfer)) {
          event.preventDefault();
          event.dataTransfer.dropEffect = "copy";
          setOver(true);
        }
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        setOver(false);
        if (hasFiles(event.dataTransfer)) {
          event.preventDefault();
          void readDrop(event.dataTransfer).then((what) => bring(what, top));
        }
      }}
      className={cn(
        "flex min-h-0 flex-1 flex-col overflow-y-auto p-2",
        over && "bg-accent-soft",
      )}
    >
      <EmptyState
        tile={<Icon name={isReferences ? "image" : "film"} size={24} />}
        tileClassName={isReferences ? "bg-pastel-lilac" : "bg-pastel-blue"}
        title={isReferences ? "Drop references here" : "Drop files here"}
        className={cn(
          "pointer-events-auto flex-1 px-1",
          over && "bg-transparent",
        )}
        action={
          <>
            <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5">
              <Button
                variant="secondary"
                onClick={() => void choose(false, top)}
              >
                <Icon name="import" />
                Import files
              </Button>
              {isReferences && (
                <Button variant="secondary" onClick={() => void link()}>
                  <Icon name="folder-link" />
                  Link a folder
                </Button>
              )}
            </div>
            <button
              type="button"
              title={`Show the folder, in ${directory}`}
              onClick={() => void showAsset(top)}
              className="mt-3 max-w-full cursor-default rounded-sm mono-annotation wrap-break-word text-ink-muted hover:text-ink hover:underline focus-visible:focus-ring focus-visible:outline-none"
            >
              {folder.map((name, index) => (
                <Fragment key={index}>
                  {index > 0 && "/"}
                  <wbr />
                  {name}
                </Fragment>
              ))}
            </button>
          </>
        }
      />
    </div>
  );
}

/** The open video's own files, or its references, in the folders they are in on disk. */
export function FilesPane({ top }: { top: Top }) {
  const isReferences = top === REFERENCES;
  const { assets, folders, loaded } = useFiles(top);
  const arriving = useStore(organizing, (current) => current.arriving);
  const { filtering, query, kind, naming } = useStore(browsing);
  const closed = useStore(editor, (current) => current.closedFolders);
  const { asset_view: view, asset_sort: sort } = useSettings().settings;
  const uses = useUses();
  const [deleting, setDeleting] = useState<string[] | null>(null);

  // What is in a linked folder is not watched, so it is read again as the person comes to it, or back to the app.
  useEffect(() => {
    const readAgain = () => {
      if (listings[top].get().linked.length > 0) {
        void loadFiles([top]);
      }
    };
    readAgain();
    window.addEventListener("focus", readAgain);
    return () => window.removeEventListener("focus", readAgain);
  }, [top]);

  // What is on its way in shows as what is there, and gives way to it.
  const files = new Map<string, Asset>();
  const inside = [...folders];
  for (const [path, asset] of arriving) {
    if (topOf(path) !== top) {
      continue;
    }
    if (asset) {
      files.set(path, asset);
    } else {
      inside.push(path);
    }
  }
  for (const [path, asset] of assets) {
    files.set(path, asset);
  }
  if (naming?.kind === "new") {
    inside.push(naming.path);
  }
  const rows = rowsOf([...files.values()], inside, {
    closed,
    sort,
    query,
    kind,
    top,
  });
  // Only the video's own files are played by its clips.
  const missing =
    loaded && !isReferences
      ? [...uses].filter(([path]) => !assets.has(path))
      : [];
  const looking = query.trim() !== "" || kind !== null;
  const isEmpty = rows.length === 0 && !looking && missing.length === 0;
  const leaving = filesIn(deleting ?? []);

  const remove = (paths: string[]) => {
    // Nothing is lost by taking out a link, so it is not asked about.
    const links = paths.filter((path) => linkAt(path)?.path === path);
    if (links.length > 0) {
      void deleteAssets(links);
    }
    const own = paths.filter((path) => !linkAt(path));
    if (own.length > 0) {
      setDeleting(own);
    }
  };

  return (
    <>
      <FileControls top={top} />
      {filtering && <FileFilter top={top} />}
      {!loaded ? (
        <div className="flex-1" />
      ) : isEmpty ? (
        <NoFiles top={top} />
      ) : (
        <FileTree
          top={top}
          rows={rows}
          view={view}
          assets={files}
          uses={uses}
          onDelete={remove}
        >
          {missing.length > 0 && !looking && (
            <NotFound missing={missing} view={view} />
          )}
          {rows.length === 0 && looking && (
            <div className="flex flex-col items-start gap-1.5 p-1.5 text-ink-muted">
              No files match.
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  lookFor("");
                  showKind(null);
                }}
              >
                Show all files
              </Button>
            </div>
          )}
        </FileTree>
      )}
      <Failures top={top} />
      <DeleteDialog
        paths={deleting}
        files={leaving}
        uses={leaving.flatMap((path) => uses.get(path) ?? [])}
        onClose={() => setDeleting(null)}
      />
    </>
  );
}
