import type { Dropped } from "../assets/drops.ts";

/** A file or a folder to make a video from: one on the computer the app runs on, or one that was dropped. */
export type NewFile = { name: string } & (
  { path: string } | { dropped: Dropped }
);

const topOf = (path: string) => path.split("/")[0];

/** What was dropped as one entry for each file and each folder, so that each can be left out. */
export function droppedFiles({ folders, files }: Dropped): NewFile[] {
  const names = new Set(
    [...folders, ...files.map(({ path }) => path)].map(topOf),
  );
  return [...names].map((name) => ({
    name,
    dropped: {
      folders: folders.filter((path) => topOf(path) === name),
      files: files.filter(({ path }) => topOf(path) === name),
    },
  }));
}

/** Entries put back together, to be brought in at once. */
export function droppedOf(files: NewFile[]): Dropped {
  const dropped = files.flatMap((file) =>
    "dropped" in file ? [file.dropped] : [],
  );
  return {
    folders: dropped.flatMap(({ folders }) => folders),
    files: dropped.flatMap((each) => each.files),
  };
}

export const pathsOf = (files: NewFile[]): string[] =>
  files.flatMap((file) => ("path" in file ? [file.path] : []));
