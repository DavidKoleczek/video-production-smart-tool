import {
  callTool,
  type Asset,
  type Filmstrip,
  type LinkedFolder,
  type Peaks,
  type VideoDocument,
} from "@/connection/api";
import { describe } from "@/connection/errors";
import { REFERENCES, TOP, topOf, type Top } from "@/features/assets/tree";
import { usesOf, type Use } from "@/features/assets/uses";
import { video } from "@/features/video/video";
import { pathIn } from "@/lib/machine";
import { within } from "@/lib/paths";
import { createStore, useStore, type Store } from "@/lib/store";

type Listing = {
  /** The files by their path; empty until read. */
  assets: Map<string, Asset>;
  folders: string[];
  /** The folders elsewhere on the computer that are among them. */
  linked: LinkedFolder[];
  loaded: boolean;
  /** Why they could not be read. */
  error: string | null;
};

const EMPTY: Listing = {
  assets: new Map(),
  folders: [],
  linked: [],
  loaded: false,
  error: null,
};
/** The open video's own files, and its references. They are apart, since only its own can go on the timeline. */
export const listings: Record<Top, Store<Listing>> = {
  [TOP]: createStore(EMPTY),
  [REFERENCES]: createStore(EMPTY),
};
let owner: string | null = null;
// Counts the times files were asked for, and which of them shows, so an answer from before another never does.
let asked = 0;
const shown: Record<Top, number> = { [TOP]: 0, [REFERENCES]: 0 };

const strips = new Map<string, Promise<Filmstrip | null>>();
const peaks = new Map<string, Promise<Peaks | null>>();

// Each video has files of its own, so what is kept of the last one's goes with it.
video.subscribe(() => {
  const id = video.get()?.id ?? null;
  if (id !== owner) {
    owner = id;
    strips.clear();
    peaks.clear();
    listings[TOP].set(EMPTY);
    listings[REFERENCES].set(EMPTY);
  }
});

async function read(top: Top, id: string): Promise<Listing> {
  const { assets, folders, linked } =
    top === REFERENCES
      ? await callTool("list_references", { video: id })
      : { ...(await callTool("list_assets", { video: id })), linked: [] };
  return {
    assets: new Map(assets.map((asset) => [asset.path, asset])),
    folders,
    linked,
    loaded: true,
    error: null,
  };
}

/** Read the open video's files in `tops`. `before` is called just as they are about to show, all at once. */
export async function loadFiles(
  tops: Top[],
  before: () => void = () => {},
): Promise<void> {
  const id = video.get()?.id;
  if (!id) {
    return;
  }
  const at = (asked += 1);
  try {
    const found = await Promise.all(tops.map((top) => read(top, id)));
    if (id !== owner) {
      return;
    }
    if (tops.some((top) => at < shown[top])) {
      await loadFiles(tops, before);
      return;
    }
    before();
    tops.forEach((top, index) => {
      shown[top] = at;
      listings[top].set(found[index]);
    });
  } catch (cause) {
    if (id === owner) {
      const error = describe(cause);
      for (const top of tops) {
        listings[top].set((current) => ({ ...current, error }));
      }
    }
  }
}

export const loadAssets = (before?: () => void) => loadFiles([TOP], before);

/** Show a file that just came in, without reading all of them again. */
export function addAsset(asset: Asset) {
  const top = topOf(asset.path);
  shown[top] = asked += 1;
  listings[top].set((current) => ({
    ...current,
    assets: new Map(current.assets).set(asset.path, asset),
  }));
}

/** What a file's derived pictures and levels are kept by, so a file that was replaced has them made again. */
const stamp = (asset: Asset) =>
  `${asset.path}:${asset.modified}:${asset.size_bytes}`;

function keptFor<Value>(
  made: Map<string, Promise<Value | null>>,
  asset: Asset,
  make: (id: string) => Promise<Value>,
): Promise<Value | null> {
  const id = video.get()?.id;
  const key = stamp(asset);
  let value = made.get(key);
  if (!value) {
    // What cannot be made is not asked for again: the clip shows without it.
    value = id ? make(id).catch(() => null) : Promise.resolve(null);
    made.set(key, value);
  }
  return value;
}

/** Frames of a video along its length; null when there are none to be had. */
export const filmstripOf = (asset: Asset) =>
  keptFor(strips, asset, (id) =>
    callTool("read_filmstrip", { video: id, path: asset.path }),
  );

/** How loud a file is along its length; null when it has no sound. */
export const peaksOf = (asset: Asset) =>
  keptFor(peaks, asset, (id) =>
    callTool("read_peaks", { video: id, path: asset.path }),
  );

const encoded = (path: string) =>
  path.split("/").map(encodeURIComponent).join("/");

/** Where a file of the open video is read from. */
export function fileUrl(files: string, path: string): string {
  return `${files}/${encoded(path)}`;
}

/** Where a small picture of a file is read from, `at` seconds in. */
export function thumbUrl(
  media: string,
  asset: Asset,
  { at = 0, height = 96 }: { at?: number; height?: number } = {},
): string {
  const stampOf = encodeURIComponent(asset.modified);
  return `${media}/thumbs/${encoded(asset.path)}?at=${at}&height=${height}&v=${stampOf}`;
}

export function cacheUrl(media: string, file: string): string {
  return `${media}/cache/${encoded(file)}`;
}

export function useFiles(top: Top): Listing {
  return useStore(listings[top]);
}

export function useAssets(): Listing {
  return useFiles(TOP);
}

export function assetsNow(): Map<string, Asset> {
  return assetsStore.get().assets;
}

export const assetsStore = listings[TOP];

/** The file at `path`, one of the video's own or a reference. */
export function fileNow(path: string): Asset | undefined {
  return listings[topOf(path)].get().assets.get(path);
}

export function useFile(path: string): Asset | undefined {
  return useFiles(topOf(path)).assets.get(path);
}

/** The linked folder that `path` is or is in. */
export function linkAt(path: string): LinkedFolder | undefined {
  return listings[topOf(path)]
    .get()
    .linked.find((link) => within(path, link.path));
}

/** Whether `path` is in a linked folder, where the app changes nothing. */
export function isFixed(path: string): boolean {
  const link = linkAt(path);
  return link !== undefined && link.path !== path;
}

/** Where a file or a folder is on the machine the app runs on. */
export function placeOf(path: string): string {
  const link = linkAt(path);
  if (!link) {
    return pathIn(video.get()!.directory, path);
  }
  return path === link.path
    ? link.folder
    : pathIn(link.folder, path.slice(link.path.length + 1));
}

// Kept while the clips that use a file, and the parts they play, stay as they are, so that dragging a clip along the
// timeline does not have the files drawn again with every move.
const uses = createStore<Map<string, Use[]>>(new Map());
let used: VideoDocument | null = null;

video.subscribe(() => {
  const document = video.get()?.document ?? null;
  if (document === used) {
    return;
  }
  used = document;
  const next = document ? usesOf(document) : new Map<string, Use[]>();
  if (JSON.stringify([...next]) !== JSON.stringify([...uses.get()])) {
    uses.set(next);
  }
});

/** The clips that use each file, by its path, and which parts of it. */
export function useUses(): Map<string, Use[]> {
  return useStore(uses);
}
