import { callTool, uploadAsset, type Asset } from "@/connection/api";
import { AppError, describe } from "@/connection/errors";
import {
  addAsset,
  fileNow,
  listings,
  loadFiles,
} from "@/features/assets/assets";
import { REFERENCES, TOP, topOf, type Top } from "@/features/assets/tree";
import { followed, video } from "@/features/video/video";
import { onChanged } from "@/features/video/watch";
import { fileManager } from "@/lib/machine";
import {
  baseName,
  folderOf,
  freeName,
  joined,
  machineName,
  within,
} from "@/lib/paths";
import { createStore } from "@/lib/store";
import { fileKind } from "@/timeline/evaluate";

/** What of the open video's files is being changed, for them to show as it. */
type Organizing = {
  /** What is on its way in, by the path it is to have: what is known of a file so far, and null for a folder. */
  arriving: ReadonlyMap<string, Asset | null>;
  /** How much of each file that is sent has come, from 0 to 1. */
  sent: ReadonlyMap<string, number>;
  /** What is being moved or deleted. */
  going: ReadonlySet<string>;
  /** What was not done, and why, until something else is or it is dismissed. */
  failures: { what: string; why: string }[];
};

/** Where a file or a folder goes, or its copy. */
type Placing = { from: string; to: string };

const NOTHING: Organizing = {
  arriving: new Map(),
  sent: new Map(),
  going: new Set(),
  failures: [],
};
export const organizing = createStore<Organizing>(NOTHING);

const change = (next: Partial<Organizing>) =>
  organizing.set((current) => ({ ...current, ...next }));

let owner: string | null = null;
video.subscribe(() => {
  const id = video.get()?.id ?? null;
  if (id !== owner) {
    owner = id;
    organizing.set(NOTHING);
  }
});

// Files that move show in their new places all at once, together with the clips that follow them there.
let moving = 0;
onChanged("assets", () => (moving > 0 ? undefined : loadFiles([TOP])));
onChanged("references", () =>
  moving > 0 ? undefined : loadFiles([REFERENCES]),
);

const topsOf = (paths: string[]): Top[] => [...new Set(paths.map(topOf))];

type Follow = (from: string, to: string) => void;
let follow: Follow = () => {};

/** Have `listener` told of each move just before the files show it, so what is picked can go with it. */
export function onAssetMoved(listener: Follow) {
  follow = listener;
}

export const dismissFailures = () => change({ failures: [] });

/** Tell of something that was not done. */
export function report(what: string, cause: unknown) {
  change({
    failures: [...organizing.get().failures, { what, why: describe(cause) }],
  });
}

/** Do `make` to the video `id`, and tell what was not done when it fails. */
async function trying(
  id: string,
  what: string,
  make: () => Promise<void>,
): Promise<void> {
  try {
    await make();
  } catch (cause) {
    if (id === owner) {
      report(what, cause);
    }
  }
}

/** Whether nothing can be done with what is at `path` for now, since it or something in it is on its way. */
export function isHeld(path: string): boolean {
  const { arriving, going } = organizing.get();
  return [...arriving.keys(), ...going].some(
    (each) => within(each, path) || within(path, each),
  );
}

/**
 * What gives names to several things that are put somewhere at once: the one wanted, or the next free one like it.
 * `own` is what is getting another name, which it may keep in another case.
 */
export function freeNames(
  own?: string,
): (path: string, folder: boolean) => string {
  const taken = new Set<string>();
  for (const path of [
    ...Object.values(listings).flatMap((listing) => {
      const { assets, folders } = listing.get();
      return [...assets.keys(), ...folders];
    }),
    ...organizing.get().arriving.keys(),
  ]) {
    // The folders of what is on its way may not be there yet.
    for (let at = path; at !== ""; at = folderOf(at)) {
      taken.add(at.toLowerCase());
    }
  }
  taken.delete(own?.toLowerCase() ?? "");
  return (path, folder) => {
    const free = freeName(path, folder, (each) =>
      taken.has(each.toLowerCase()),
    );
    taken.add(free.toLowerCase());
    return free;
  };
}

function expect(entries: Iterable<[string, Asset | null]>) {
  change({ arriving: new Map([...organizing.get().arriving, ...entries]) });
}

function arrived(paths: string[]) {
  const { arriving, sent } = organizing.get();
  const left = <Value>(kept: ReadonlyMap<string, Value>) =>
    new Map([...kept].filter(([path]) => !paths.includes(path)));
  change({ arriving: left(arriving), sent: left(sent) });
}

/** A file nothing more is known of than what it is called. */
const unread = (path: string, size = 0): Asset => ({
  path,
  kind: fileKind(path),
  size_bytes: size,
  modified: new Date().toISOString(),
  duration: null,
  width: null,
  height: null,
  fps: null,
  has_audio: false,
});

export async function createFolders(paths: string[]): Promise<void> {
  const id = owner!;
  dismissFailures();
  for (const path of paths) {
    await trying(id, `${baseName(path)} was not made.`, async () => {
      await callTool("create_asset_folder", { video: id, path });
    });
  }
  await loadFiles(topsOf(paths));
}

/** Do something to each of `paths`, which show that it is under way. */
async function whileGoing(paths: string[], make: () => Promise<void>) {
  dismissFailures();
  change({ going: new Set([...organizing.get().going, ...paths]) });
  await make();
  const { going } = organizing.get();
  change({
    going: new Set([...going].filter((each) => !paths.includes(each))),
  });
}

/** Move or rename files and folders. The clips that play them go on doing so. */
export async function moveAssets(places: Placing[]): Promise<void> {
  const id = owner!;
  const made: Placing[] = [];
  const move = async () => {
    moving += 1;
    try {
      for (const { from, to } of places) {
        const isRename = folderOf(from) === folderOf(to);
        const what = `${baseName(from)} was not ${isRename ? "renamed" : "moved"}.`;
        await trying(id, what, async () => {
          const { path } = await callTool("move_asset", {
            video: id,
            path: from,
            to,
          });
          made.push({ from, to: path });
        });
      }
      await loadFiles(
        topsOf(places.flatMap(({ from, to }) => [from, to])),
        () => made.forEach(({ from, to }) => follow(from, to)),
      );
    } finally {
      moving -= 1;
    }
  };
  await whileGoing(
    places.map(({ from }) => from),
    () => followed(move),
  );
}

/** Copy files and folders. The clips go on playing the ones they play. */
export async function copyAssets(places: Placing[]): Promise<void> {
  const id = owner!;
  dismissFailures();
  expect(
    places.map(({ from, to }) => {
      const asset = fileNow(from);
      return [to, asset ? { ...asset, path: to } : null];
    }),
  );
  for (const { from, to } of places) {
    await trying(id, `${baseName(from)} was not copied.`, async () => {
      const { path } = await callTool("copy_asset", {
        video: id,
        path: from,
        to,
      });
      if (path !== to) {
        follow(to, path);
      }
    });
    await loadFiles([topOf(to)]);
    arrived([to]);
  }
}

/** Put files and folders in the system's trash. A linked folder is only taken off the references. */
export async function deleteAssets(paths: string[]): Promise<void> {
  const id = owner!;
  await whileGoing(paths, async () => {
    for (const path of paths) {
      await trying(id, `${baseName(path)} was not deleted.`, async () => {
        await callTool("delete_asset", { video: id, path });
      });
    }
    await loadFiles(topsOf(paths));
  });
}

/** Show a file or a folder in the file manager of the machine the app runs on. */
export async function showAsset(path: string): Promise<void> {
  const { id, directory } = video.get()!;
  const what = `${baseName(path)} was not shown in ${fileManager(directory)}.`;
  await trying(id, what, async () => {
    await callTool("show_asset", { video: id, path });
  });
}

/**
 * Ask the person for files, or with `folders` for a folder of them, and copy them into `folder`. `onComing` is told the
 * paths they will have, once they are chosen.
 */
export async function chooseAssets(
  folder: string,
  folders: boolean,
  onComing: (paths: string[]) => void,
): Promise<void> {
  const id = owner!;
  dismissFailures();
  await trying(id, "Nothing was imported.", async () => {
    const { paths } = await callTool("choose_assets", { folders });
    if (paths.length > 0 && id === owner) {
      await importAssets(paths, folder, folders, onComing);
    }
  });
}

/** Ask the person for a folder, and have it among the references while it stays where it is. */
export async function linkFolder(
  onLinked: (path: string) => void,
): Promise<void> {
  const id = owner!;
  dismissFailures();
  await trying(id, "The folder was not linked.", async () => {
    const { path: folder } = await callTool("choose_linked_folder", {});
    if (folder === null || id !== owner) {
      return;
    }
    const coming = freeNames()(joined(REFERENCES, machineName(folder)), true);
    expect([[coming, null]]);
    try {
      const { path } = await callTool("link_folder", { video: id, folder });
      onLinked(path);
    } finally {
      await loadFiles([REFERENCES]);
      arrived([coming]);
    }
  });
}

/** Copy files of the computer the app runs on, or with `folders` folders of them, into `folder`. */
export async function importAssets(
  paths: string[],
  folder: string = TOP,
  folders = false,
  onComing: (paths: string[]) => void = () => {},
): Promise<void> {
  const id = owner!;
  await trying(id, "Nothing was imported.", async () => {
    const named = freeNames();
    const coming = paths.map((path) =>
      named(joined(folder, machineName(path)), folders),
    );
    expect(coming.map((path) => [path, folders ? null : unread(path)]));
    onComing(coming);
    try {
      const { refused } = await callTool("import_assets", {
        video: id,
        paths,
        folder,
      });
      for (const { name, message, reason } of refused) {
        report(
          `${machineName(name)} was not imported.`,
          new AppError(message, reason),
        );
      }
    } finally {
      await loadFiles([topOf(folder)]);
      arrived(coming);
    }
  });
}

type Sending = { file: File; folder: string; path: string };

/** Show `files` in `folder` as ones on their way there, for `sendAssets` to send. */
export function expectAssets(files: File[], folder: string = TOP): Sending[] {
  dismissFailures();
  const named = freeNames();
  const coming = files.map((file) => ({
    file,
    folder,
    path: named(joined(folder, file.name), false),
  }));
  expect(coming.map(({ path, file }) => [path, unread(path, file.size)]));
  return coming;
}

// A browser holds only six connections to the server, and the rest of the app needs some of them.
const AT_ONCE = 3;
let sending = 0;
const waiting: (() => void)[] = [];

async function inTurn<Result>(make: () => Promise<Result>): Promise<Result> {
  if (sending < AT_ONCE) {
    sending += 1;
  } else {
    await new Promise<void>((resolve) => waiting.push(resolve));
  }
  try {
    return await make();
  } finally {
    const next = waiting.shift();
    if (next) {
      next();
    } else {
      sending -= 1;
    }
  }
}

/** Copy files of the person's computer into the video; resolves with those that arrived. */
export async function sendAssets(coming: Sending[]): Promise<Asset[]> {
  const id = owner!;
  const came = await Promise.all(
    coming.map(({ file, folder, path }) =>
      inTurn(async () => {
        const asset = await uploadAsset(id, folder, file, (part) => {
          if (id === owner) {
            change({ sent: new Map(organizing.get().sent).set(path, part) });
          }
        }).catch((cause: unknown) => {
          if (id === owner) {
            report(`${file.name} was not imported.`, cause);
          }
          return null;
        });
        if (id === owner) {
          if (asset) {
            addAsset(asset);
            if (asset.path !== path) {
              follow(path, asset.path);
            }
          }
          arrived([path]);
        }
        return asset;
      }),
    ),
  );
  await loadFiles(topsOf(coming.map(({ folder }) => folder)));
  return came.filter((asset) => asset !== null);
}

/** Copy files the person dropped into the video; resolves with those that arrived. */
export const uploadAssets = (files: File[]): Promise<Asset[]> =>
  sendAssets(expectAssets(files));
