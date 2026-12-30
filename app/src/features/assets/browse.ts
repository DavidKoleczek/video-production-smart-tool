import {
  assetsNow,
  fileNow,
  isFixed,
  linkAt,
  listings,
} from "@/features/assets/assets";
import type { Dropped } from "@/features/assets/drops";
import {
  chooseAssets,
  copyAssets,
  createFolders,
  expectAssets,
  freeNames,
  isHeld,
  linkFolder,
  moveAssets,
  onAssetMoved,
  organizing,
  sendAssets,
} from "@/features/assets/organize";
import {
  moved,
  NOTHING,
  these,
  type Selection,
} from "@/features/assets/selection";
import {
  lands,
  REFERENCES,
  TOP,
  topOf,
  type AssetKind,
  type Top,
} from "@/features/assets/tree";
import type { Use } from "@/features/assets/uses";
import { clipOfAsset, insertClips } from "@/features/editor/changes";
import { dragged } from "@/features/editor/dragging";
import {
  editor,
  playhead,
  select,
  sequenceNow,
  setClosedFolders,
  stepInto,
} from "@/features/editor/editor";
import { leftPane, openPane, say } from "@/features/editor/ui";
import { playOnceShown } from "@/features/monitor/sources";
import { seek } from "@/features/stage/stage";
import { video } from "@/features/video/video";
import {
  baseName,
  copyName,
  folderOf,
  joined,
  movedPath,
  splitName,
  topmost,
  within,
} from "@/lib/paths";
import { createStore } from "@/lib/store";
import { endOf } from "@/timeline/time";

/** What was cut or copied, to be pasted somewhere. */
type Clip = { paths: string[]; cut: boolean };

/** How the person has the open video's files before them. It stays as they go to the library and back. */
type Browsing = {
  selection: Selection;
  /** Whether what narrows the files down shows over them. */
  filtering: boolean;
  query: string;
  /** The one kind of file that shows; null for every kind. */
  kind: AssetKind | null;
  /** The name being typed in place: an entry's new one, or that of a folder which shows before it is made. */
  naming: { kind: "rename" | "new"; path: string } | null;
  clip: Clip | null;
};

const START: Browsing = {
  selection: NOTHING,
  filtering: false,
  query: "",
  kind: null,
  naming: null,
  clip: null,
};

/** How they have those the left pane shows, the video's own or its references. */
export const browsing = createStore<Browsing>(START);

const NEW_FOLDER = "New folder";

const change = (next: Partial<Browsing>) =>
  browsing.set((current) => ({ ...current, ...next }));

// Which of the two shows, or did last, and how the person left the other.
let top: Top = TOP;
let other: Browsing = START;

leftPane.subscribe(() => {
  const pane = leftPane.get();
  const next = pane === "refs" ? REFERENCES : pane === "files" ? TOP : top;
  if (next !== top) {
    const left = browsing.get();
    top = next;
    // What was cut or copied in one can be pasted in the other.
    browsing.set({ ...other, clip: left.clip });
    other = left;
  }
});

const browsingAt = (path: string) =>
  topOf(path) === top ? browsing.get() : other;

function changeAt(path: string, next: Partial<Browsing>) {
  if (topOf(path) === top) {
    change(next);
  } else {
    other = { ...other, ...next };
  }
}

let owner: string | null = null;
video.subscribe(() => {
  const id = video.get()?.id ?? null;
  if (id !== owner) {
    owner = id;
    browsing.set(START);
    other = START;
  }
});

const isFolder = (path: string) =>
  !fileNow(path) && !organizing.get().arriving.get(path);

/** The files among `paths` and in the folders among them, in the order they were given. */
export function filesIn(paths: Iterable<string>): string[] {
  return [
    ...new Set(
      [...paths].flatMap((path) =>
        fileNow(path)
          ? path
          : [...listings[topOf(path)].get().assets.keys()].filter((file) =>
              within(file, path),
            ),
      ),
    ),
  ];
}

const pickedAssets = () => {
  const { selection } = editor.get();
  return selection?.kind === "asset" ? selection.ids : null;
};

/** Select in the tree without the rest of the editor turning to it, as for files that just came in. */
export const mark = (selection: Selection) => change({ selection });

/** Select in the tree, and have the monitor show the file when there is one. */
export function pick(selection: Selection) {
  change({ selection });
  const files = [...selection.paths].filter(fileNow);
  // The one clicked last is the one that shows.
  const { lead } = selection;
  const shown =
    lead !== null && files.includes(lead)
      ? [lead, ...files.filter((path) => path !== lead)]
      : files;
  if (shown.length > 0 || pickedAssets()) {
    select("asset", shown);
  }
}

/**
 * Play a file in the monitor, from the one it shows, if it is one that plays. Says whether the key that asked for it was
 * for the file: over a picture that shows, the video behind it would play unseen.
 */
export function play(path: string): boolean {
  const kind = fileNow(path)?.kind;
  if (kind !== "video" && kind !== "audio") {
    return editor.get().source === path;
  }
  playOnceShown(path);
  pick(these([path]));
  return true;
}

const UNFILTERED = { filtering: false, query: "", kind: null };

export const closeFilter = () => change(UNFILTERED);
export const openFilter = () => change({ filtering: true });
export const lookFor = (query: string) => change({ query });
export const showKind = (kind: AssetKind | null) => change({ kind });

/** Open the folders `paths` are in, so that they show. */
function reveal(paths: string[]) {
  const { closedFolders } = editor.get();
  const closed = [...closedFolders].filter(
    (folder) => !paths.some((path) => within(folderOf(path), folder)),
  );
  if (closed.length < closedFolders.size) {
    setClosedFolders(closed);
  }
}

/** Show a folder in the left pane, open. */
export function showFolder(path: string) {
  leftPane.set(topOf(path) === REFERENCES ? "refs" : "files");
  openPane("files");
  change({ selection: these([path]), ...UNFILTERED });
  reveal([`${path}/`]);
}

// A file picked elsewhere, as from a chat about it, is found in the tree.
let picked = editor.get().selection;
editor.subscribe(() => {
  const { selection } = editor.get();
  if (selection === picked) {
    return;
  }
  picked = selection;
  const ids = pickedAssets();
  if (!ids || ids.every((id) => browsingAt(ids[0]).selection.paths.has(id))) {
    return;
  }
  changeAt(ids[0], { selection: these(ids), ...UNFILTERED });
  reveal(ids);
});

// What is gone from the disk is no longer picked.
for (const each of [TOP, REFERENCES] as const) {
  listings[each].subscribe(() => {
    const { assets, loaded } = listings[each].get();
    const isGone = (id: string) => topOf(id) === each && !assets.has(id);
    const ids = pickedAssets();
    if (loaded && ids?.some(isGone)) {
      select(
        "asset",
        ids.filter((id) => !isGone(id)),
      );
    }
  });
}

onAssetMoved((from, to) => {
  const { clip } = browsing.get();
  const after = (path: string) => movedPath(path, from, to);
  if (topOf(from) === topOf(to)) {
    changeAt(from, { selection: moved(browsingAt(from).selection, from, to) });
  }
  change({ clip: clip && { ...clip, paths: clip.paths.map(after) } });
  setClosedFolders([...editor.get().closedFolders].map(after));
  const ids = pickedAssets();
  if (ids?.some((id) => after(id) !== id)) {
    select("asset", ids.map(after));
  }
});

export function openFolder(path: string, open: boolean) {
  const { closedFolders } = editor.get();
  if (closedFolders.has(path) === open) {
    setClosedFolders(
      open
        ? [...closedFolders].filter((each) => each !== path)
        : [...closedFolders, path],
    );
  }
}

/** The folder something put on the entry lands in: a folder itself, and for a file the folder it is in. */
export const folderAt = (path: string | null) =>
  path === null ? top : isFolder(path) ? path : folderOf(path);

/** The folder new things go in when none is named: that of what is selected, else the top. */
export function folderHere(among: Top = top): string {
  const { lead, paths } = browsingAt(among).selection;
  const folder = lead !== null && paths.has(lead) ? folderAt(lead) : among;
  return linkAt(folder) ? among : folder;
}

/** Put files on the timeline at the playhead, one after another. */
export function addToTimeline(paths: string[]) {
  const assets = assetsNow();
  const clips = filesIn(paths).flatMap(
    (path) => clipOfAsset(assets.get(path)!) ?? [],
  );
  if (clips.length > 0) {
    insertClips(clips);
  } else {
    say("Only video, pictures, and sound go on the timeline.");
  }
}

/** Go to the clips that play a file, and pick them: those on the timeline that shows, else on the first that has any. */
export function goToUses(uses: Use[]) {
  const { sequence } = editor.get();
  const here = uses.some((use) => use.sequence === sequence)
    ? sequence
    : uses[0]?.sequence;
  if (here === undefined) {
    return;
  }
  const ids = uses
    .filter((use) => use.sequence === here)
    .map(({ clip }) => clip);
  stepInto(here);
  select("clips", ids);
  const clips = ids.flatMap((id) => sequenceNow()?.clips[id] ?? []);
  const now = playhead.get();
  if (!clips.some((clip) => clip.start <= now && now < endOf(clip))) {
    seek(Math.min(...clips.map(({ start }) => start)));
  }
}

export function startRename(path: string) {
  if (!isHeld(path) && !isFixed(path)) {
    change({ naming: { kind: "rename", path } });
  }
}

/** Show a new folder in `parent` with its name ready to type. */
export function startFolder(parent = folderHere()) {
  const path = freeNames()(joined(parent, NEW_FOLDER), true);
  closeFilter();
  change({ naming: { kind: "new", path }, selection: these([path]) });
  reveal([path]);
}

export const dropName = () => change({ naming: null });

/**
 * Keep the name typed, and resolve with the path the entry has with it. A name that is taken takes a number. An empty
 * name leaves a file as it is, and a new folder with the name it was shown under.
 */
export async function keepName(typed: string): Promise<string | null> {
  const { naming } = browsing.get();
  if (naming === null) {
    return null;
  }
  const { kind, path } = naming;
  const folder = kind === "new" || isFolder(path);
  const [stem, extension] = folder
    ? [baseName(path), ""]
    : splitName(baseName(path));
  const wanted = typed.trim() || stem;
  const free = freeNames(path)(
    joined(folderOf(path), wanted + extension),
    folder,
  );
  // The name being typed stays up until the files have it, so the old one does not flash by.
  if (kind === "new") {
    await createFolders([free]);
    mark(these([free]));
  } else if (wanted !== stem) {
    await moveAssets([{ from: path, to: free }]);
  }
  dropName();
  return free;
}

/** What of the selection a drag or a menu on `path` is about: all of it when it is in it, else it alone. */
export function takenWith(path: string, order: string[]): string[] {
  const { paths } = browsing.get().selection;
  return topmost(
    paths.has(path) ? order.filter((each) => paths.has(each)) : [path],
  );
}

const goes = (path: string, folder: string, copy: boolean) =>
  lands(path, folder, isFolder(path), copy) &&
  !isHeld(path) &&
  !linkAt(folder) &&
  (copy || !linkAt(path));

/** Whether any of `paths` would go anywhere, moved or copied into `folder`. */
export const allows = (paths: string[], folder: string, copy: boolean) =>
  paths.some((path) => goes(path, folder, copy));

/** Move files and folders into `folder`, or copy them there, each under a numbered name where its own is taken. */
export async function putInto(paths: string[], folder: string, copy: boolean) {
  const named = freeNames();
  const places = topmost(paths)
    .filter((path) => goes(path, folder, copy))
    .map((from) => {
      const name = baseName(from);
      const folders = isFolder(from);
      // Beside what it is a copy of, a copy says that it is one.
      const isBeside = copy && folderOf(from) === folder;
      return {
        from,
        to: named(
          joined(folder, isBeside ? copyName(name, folders) : name),
          folders,
        ),
      };
    });
  if (places.length === 0) {
    return;
  }
  const put = places.map(({ to }) => to);
  if (copy) {
    const copying = copyAssets(places);
    show(put);
    await copying;
  } else {
    await moveAssets(places);
    show(put);
  }
}

/** Hold what is to be pasted somewhere: moved there when it is `cut`, and copied otherwise. */
export function clip(paths: string[], cut: boolean) {
  const held = paths.filter((path) => !isHeld(path) && !(cut && linkAt(path)));
  if (held.length > 0) {
    change({ clip: { paths: held, cut } });
  }
}

/** Forget what was cut or copied. */
export const dropClip = () => change({ clip: null });

/** Where a paste into `folder` goes: beside it when it is itself what was copied, to have it twice. */
const pastedIn = (held: Clip, folder: string) =>
  held.paths.includes(folder) ? folderOf(folder) : folder;

/** Whether there is something to paste that would go into `folder`. */
export const pastes = (held: Clip | null, folder: string) =>
  held !== null && allows(held.paths, pastedIn(held, folder), !held.cut);

/** Put what was cut or copied into `folder`. What was copied can be pasted again. */
export async function paste(folder = folderHere()) {
  const held = browsing.get().clip;
  if (held === null) {
    return;
  }
  if (held.cut) {
    dropClip();
  }
  await putInto(held.paths, pastedIn(held, folder), !held.cut);
}

/** Select what came in or was put somewhere, without taking the monitor from what the person is looking at. */
function show(paths: string[]) {
  if (paths.length > 0) {
    changeAt(paths[0], { selection: these(paths) });
    reveal(paths);
  }
}

/** Ask for files, or with `folders` for a folder of them, and bring them into `folder`. */
export const choose = (folders = false, folder = folderHere()) =>
  chooseAssets(folder, folders, show);

/** Ask for a folder to link. It starts closed, since it may have a great many files. */
export const link = () =>
  linkFolder((path) => {
    openFolder(path, false);
    show([path]);
  });

/** Bring what was dropped into `folder`. A folder comes in with all that is in it, under a free name. */
export async function bring({ folders, files }: Dropped, folder: string) {
  const named = freeNames();
  const tops = new Map<string, string>();
  const placed = (path: string) => {
    const top = path.split("/")[0];
    let to = tops.get(top);
    if (to === undefined) {
      to = named(joined(folder, top), true);
      tops.set(top, to);
    }
    return movedPath(path, top, to);
  };
  const into = new Map<string, File[]>();
  for (const { path, file } of files) {
    const to = path.includes("/") ? placed(folderOf(path)) : folder;
    into.set(to, [...(into.get(to) ?? []), file]);
  }
  // Those that get a file are made with it.
  const empty = folders
    .map(placed)
    .filter((each) => ![...into.keys()].some((path) => within(path, each)));
  const coming = [...into].flatMap(([to, some]) => expectAssets(some, to));
  show([
    ...tops.values(),
    ...coming.flatMap((each) => (each.folder === folder ? each.path : [])),
  ]);
  if (empty.length > 0) {
    await createFolders(empty);
  }
  await sendAssets(coming);
}

let carrying: string[] = [];

/** What of the tree is being dragged; the timeline and the chat go by `dragged`, which has only files. */
export const carried = () => carrying;

export function startCarrying(paths: string[]) {
  carrying = paths;
  // A reference is not part of the video, so nothing but the tree takes one.
  const assets = assetsNow();
  const files = filesIn(paths).filter(
    (path) => (assets.get(path)?.kind ?? "other") !== "other",
  );
  dragged.set(files.length > 0 ? { kind: "assets", paths: files } : null);
}

export function stopCarrying() {
  carrying = [];
  dragged.set(null);
}
