import { callTool, type VideoChanges } from "@/connection/api";
import { isMissing } from "@/connection/errors";
import { poll } from "@/lib/poll";

type Part = keyof VideoChanges;
type Reader = (seen: string) => Promise<void> | void;

const readers = new Map<Part, Reader>();
let stop: (() => void) | null = null;

/** Have `read` called each time `part` of the open video changed on disk, and once when a video opens. */
export function onChanged(part: Part, read: Reader) {
  readers.set(part, read);
}

/**
 * Ask each second what changed of the video on disk, by the person, an agent, or another page. `onGone` is told once
 * it is no longer there, with what says so.
 */
export function startWatching(video: string, onGone: (cause: unknown) => void) {
  stopWatching();
  let seen: Partial<VideoChanges> = {};
  const stopAsking = poll(async () => {
    // Nobody sees it, and what changed meanwhile is read once they are back.
    if (document.visibilityState === "hidden") {
      return;
    }
    let now: VideoChanges;
    try {
      now = await callTool("read_changes", { video });
    } catch (cause) {
      // An answer about a video that was left since is none about this one.
      if (isMissing(cause) && stop === stopAsking) {
        onGone(cause);
      }
      return;
    }
    const before = seen;
    seen = now;
    await Promise.all(
      (Object.keys(now) as Part[])
        .filter((part) => now[part] !== before[part])
        .map((part) => readers.get(part)?.(now[part])),
    );
  });
  stop = stopAsking;
}

export function stopWatching() {
  stop?.();
  stop = null;
}
