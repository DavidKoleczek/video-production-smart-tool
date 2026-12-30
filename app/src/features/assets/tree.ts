import type { Asset } from "../../connection/api.gen.ts";
import { baseName, byName, folderOf, within } from "../../lib/paths.ts";

/** The folder all of a video's files are in, which every path of theirs starts with. */
export const TOP = "assets";
/** The folder of its references: what it is to be like or to draw on, which is not part of it. */
export const REFERENCES = ".references";
/** The folder of what was exported of it, which is not among its files. */
export const EXPORTS = "exports";

export type Top = typeof TOP | typeof REFERENCES;

export const topOf = (path: string): Top =>
  within(path, REFERENCES) ? REFERENCES : TOP;

/** A path from the folder all of its kind are in. */
export const inTop = (path: string): string =>
  path.slice(path.indexOf("/") + 1);

export type AssetKind = Asset["kind"];
export type Sort = "name" | "newest" | "kind";

/** A line of the tree as it shows: a file or a folder, how deep it is, and for a folder whether it is open. */
export type Row = {
  path: string;
  folder: boolean;
  depth: number;
  open: boolean;
  /** How many files a folder holds, with those in the folders in it. */
  count: number;
};

type Folder = {
  path: string;
  folders: Folder[];
  files: Asset[];
  count: number;
  /** When the latest file in it changed. */
  latest: number;
};

const KIND_ORDER: AssetKind[] = ["video", "image", "audio", "other"];

/** Whether every word of `query` is somewhere in the path, below the folder all of them are in. */
export function matches(path: string, query: string): boolean {
  const text = inTop(path).toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}

function treeOf(assets: Asset[], folders: string[], at: Top): Folder {
  const known = new Map<string, Folder>();
  const folder = (path: string): Folder => {
    const there = known.get(path);
    if (there) {
      return there;
    }
    const made = { path, folders: [], files: [], count: 0, latest: 0 };
    known.set(path, made);
    if (path !== at) {
      folder(folderOf(path) || at).folders.push(made);
    }
    return made;
  };
  const top = folder(at);
  folders.forEach(folder);
  for (const asset of assets) {
    folder(folderOf(asset.path) || at).files.push(asset);
  }
  const count = (each: Folder) => {
    each.folders.forEach(count);
    const inside = each.folders.reduce((sum, { count }) => sum + count, 0);
    each.count = each.files.length + inside;
    each.latest = Math.max(
      0,
      ...each.folders.map(({ latest }) => latest),
      ...each.files.map(({ modified }) => Date.parse(modified)),
    );
  };
  count(top);
  return top;
}

/**
 * The lines of the tree from top to bottom: in each folder its folders, then its files. While something is looked for,
 * only what matches and the folders it is in show, all of them open.
 */
export function rowsOf(
  assets: Asset[],
  folders: string[],
  {
    closed,
    sort,
    query = "",
    kind = null,
    top: at = TOP,
  }: {
    closed: ReadonlySet<string>;
    sort: Sort;
    query?: string;
    kind?: AssetKind | null;
    /** The folder all of them are in. */
    top?: Top;
  },
): Row[] {
  const looked = query.trim();
  const filtering = looked !== "" || kind !== null;
  const top = filtering
    ? treeOf(
        assets.filter(
          (asset) =>
            (kind === null || asset.kind === kind) &&
            (looked === "" || matches(asset.path, looked)),
        ),
        // A folder that is looked for by its name shows though nothing is in it.
        kind === null ? folders.filter((path) => matches(path, looked)) : [],
        at,
      )
    : treeOf(assets, folders, at);

  const named = (a: { path: string }, b: { path: string }) =>
    byName(baseName(a.path), baseName(b.path));
  const compareFiles = (a: Asset, b: Asset) =>
    (sort === "newest"
      ? Date.parse(b.modified) - Date.parse(a.modified)
      : sort === "kind"
        ? KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind)
        : 0) || named(a, b);
  const compareFolders = (a: Folder, b: Folder) =>
    (sort === "newest" ? b.latest - a.latest : 0) || named(a, b);

  const lines = (folder: Folder, depth: number): Row[] => [
    ...folder.folders.toSorted(compareFolders).flatMap((inside) => {
      const { path, count } = inside;
      const open = filtering || !closed.has(path);
      return [
        { path, folder: true, depth, open, count },
        ...(open ? lines(inside, depth + 1) : []),
      ];
    }),
    ...folder.files.toSorted(compareFiles).map(({ path }) => ({
      path,
      folder: false,
      depth,
      open: false,
      count: 0,
    })),
  ];
  return lines(top, 0);
}

/** The lines as a grid shows them: each folder on its own, and the files beside each other in runs. */
export function runsOf(rows: Row[]): (Row | Row[])[] {
  const runs: (Row | Row[])[] = [];
  for (const row of rows) {
    const last = runs.at(-1);
    if (row.folder) {
      runs.push(row);
    } else if (
      Array.isArray(last) &&
      folderOf(last[0].path) === folderOf(row.path)
    ) {
      last.push(row);
    } else {
      runs.push([row]);
    }
  }
  return runs;
}

/** Whether what is at `path` would go anywhere, moved or copied into `folder`. */
export function lands(
  path: string,
  folder: string,
  isFolder: boolean,
  copy: boolean,
): boolean {
  // A folder cannot go into itself, or into a folder inside it.
  return (
    (copy || folderOf(path) !== folder) && !(isFolder && within(folder, path))
  );
}

/** The parts of a file that are played, as fractions of its length in order, with those that meet or overlap as one. */
export function usedParts(
  uses: { from: number; to: number }[],
  duration: number | null,
): [number, number][] {
  if (!duration) {
    // A picture is all there at any moment.
    return uses.length > 0 ? [[0, 1]] : [];
  }
  const parts: [number, number][] = [];
  const fraction = (time: number) => Math.min(1, Math.max(0, time / duration));
  for (const { from, to } of uses.toSorted((a, b) => a.from - b.from)) {
    const last = parts.at(-1);
    const [start, end] = [fraction(from), fraction(to)];
    if (last && start <= last[1]) {
      last[1] = Math.max(last[1], end);
    } else if (end > start) {
      parts.push([start, end]);
    }
  }
  return parts;
}

type Placed = { path: string; x: number; y: number };

/** The entry above or below the one at `from` in a grid: on the nearest row that way, the one nearest across. */
export function acrossRows(
  placed: Placed[],
  from: string,
  way: 1 | -1,
): string | null {
  const at = placed.find(({ path }) => path === from);
  if (!at) {
    return null;
  }
  const ahead = placed.filter(({ y }) => (y - at.y) * way > 1);
  const nearest = Math.min(...ahead.map(({ y }) => Math.abs(y - at.y)));
  return (
    ahead
      .filter(({ y }) => Math.abs(Math.abs(y - at.y) - nearest) <= 1)
      .toSorted((a, b) => Math.abs(a.x - at.x) - Math.abs(b.x - at.x))[0]
      ?.path ?? null
  );
}
