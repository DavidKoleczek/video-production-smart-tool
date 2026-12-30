import { insertClip, clipOfAsset } from "@/features/editor/changes";
import type { Asset } from "@/connection/api";
import { createStore } from "@/lib/store";
import { frameLength, onFrame, settled } from "@/timeline/time";

/** The part of a file that goes on the timeline; an end that is null is the file's own. */
export type Part = { from: number | null; to: number | null };

const WHOLE: Part = { from: null, to: null };

/** The part marked of each file, by its path, kept while the person looks at other things. */
export const parts = createStore<Record<string, Part>>({});

export const partOf = (all: Record<string, Part>, path: string): Part =>
  all[path] ?? WHOLE;

export function setPart(path: string, next: Partial<Part>) {
  parts.set((all) => ({ ...all, [path]: { ...partOf(all, path), ...next } }));
}

let waiting: string | null = null;

/** Have the file at `path` play as soon as the monitor shows it. */
export function playOnceShown(path: string) {
  waiting = path;
}

/** Whether the file at `path`, which the monitor now shows, is to play at once. */
export function isToPlay(path: string): boolean {
  const is = waiting === path;
  waiting = null;
  return is;
}

/** An end of the part put at `time`, which takes the other one away when that would leave nothing between them. */
export function markPart(
  path: string,
  end: "from" | "to",
  time: number,
  fps: number,
) {
  const { from, to } = partOf(parts.get(), path);
  const at = onFrame(time, fps);
  const least = frameLength(fps) / 2;
  if (end === "from") {
    setPart(path, { from: at, to: to !== null && to - at < least ? null : to });
  } else {
    setPart(path, {
      to: at,
      from: from !== null && at - from < least ? null : from,
    });
  }
}

/** Put the marked part of a file on the timeline, at the playhead. */
export function addPart(asset: Asset) {
  const incoming = clipOfAsset(asset);
  if (!incoming) {
    return;
  }
  const { from, to } = partOf(parts.get(), asset.path);
  const start = from ?? 0;
  const end = to ?? asset.duration;
  const { clip } = incoming;
  insertClip(
    asset.duration === null || end === null || end <= start
      ? incoming
      : {
          ...incoming,
          clip: {
            ...clip,
            duration: settled(end - start),
            content: { ...clip.content, source_in: start },
          },
        },
  );
}
