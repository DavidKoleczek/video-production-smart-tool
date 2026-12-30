import {
  callTool,
  type AppExport,
  type AppSettings,
  type ExportListing,
} from "@/connection/api";
import { AppError, describe } from "@/connection/errors";
import { editor } from "@/features/editor/editor";
import { overlay, say } from "@/features/editor/ui";
import { flushVideo, video } from "@/features/video/video";
import { createStore } from "@/lib/store";
import { lengthOf } from "@/timeline/time";

type State = {
  /** The export that goes on, or the last that is over, of whichever video; null when there is none. */
  last: AppExport | null;
  /** What was exported before of the video that the dialog is about. */
  listing: ExportListing;
  busy: "starting" | "cancelling" | null;
  /** Why the one that was asked for was not started. */
  error: string | null;
};

export const exporting = createStore<State>({
  last: null,
  listing: { name: "", files: [] },
  busy: null,
  error: null,
});

const change = (next: Partial<State>) =>
  exporting.set((current) => ({ ...current, ...next }));

// Counts what was asked of the export, so what was read before is not taken for how it is after it.
let asked = 0;

export const isGoing = (last: AppExport | null): boolean =>
  last !== null && last.exported === null && last.problem === null;

/** Read how the export is doing, also one that another page started. */
export async function followExport(): Promise<void> {
  const at = asked;
  try {
    const last = await callTool("read_export", {});
    if (at === asked) {
      change({ last: last.video === null ? null : last });
    }
  } catch {
    // What shows stands in until the next read.
  }
}

/** Ask how to export the open video. */
export async function askExport(): Promise<void> {
  const id = video.get()?.id;
  if (!id) {
    return;
  }
  try {
    // It is called what the video is, which may have been changed just now.
    await flushVideo();
    const listing = await callTool("list_exports", { video: id });
    if (video.get()?.id === id) {
      change({ listing, error: null });
      overlay.set("export");
    }
  } catch (cause) {
    say(describe(cause));
  }
}

/** The part of the video between the marks on its timeline, in seconds; null when nothing is marked. */
export function markedPart(): { start: number; end: number } | null {
  const document = video.get()?.document;
  const { sequence, range } = editor.get();
  if (
    !document ||
    sequence !== document.main ||
    (range.from === null && range.to === null)
  ) {
    return null;
  }
  const length = lengthOf(document.sequences[sequence]);
  const start = range.from ?? 0;
  const end = Math.min(range.to ?? length, length);
  return start < end ? { start, end } : null;
}

type Asked = {
  name: string;
  replace: boolean;
  size: AppSettings["export_size"];
  quality: AppSettings["export_quality"];
  /** Null for all of it. */
  part: { start: number; end: number } | null;
};

/** Export the open video as it is now. Resolves with whether that started; why not is in `error`. */
export async function startExport({ part, ...how }: Asked): Promise<boolean> {
  const id = video.get()?.id;
  if (!id || exporting.get().busy) {
    return false;
  }
  asked += 1;
  change({ busy: "starting", error: null });
  try {
    if (!(await flushVideo())) {
      change({ error: video.get()?.error ?? null });
      return false;
    }
    change({
      last: await callTool("start_export", { video: id, ...how, ...part }),
    });
    return true;
  } catch (cause) {
    change({
      error:
        cause instanceof AppError && cause.reason === "in-use"
          ? "The last one is open in another program. Close it there, then export again."
          : describe(cause),
    });
    return false;
  } finally {
    asked += 1;
    change({ busy: null });
  }
}

/** Cancel the export that goes on, or take away what shows of one that is over. */
export async function endExport(): Promise<void> {
  if (exporting.get().busy) {
    return;
  }
  asked += 1;
  change({ busy: "cancelling" });
  try {
    await callTool("end_export", {});
    change({ last: null });
  } catch (cause) {
    say(describe(cause));
  } finally {
    asked += 1;
    change({ busy: null });
  }
}

/** Show the file that was exported last in the file manager. */
export const showExport = () =>
  callTool("show_export", {}).catch((cause: unknown) => say(describe(cause)));

/** Open the folder with what was exported of the open video. */
export async function showExports(): Promise<void> {
  const id = video.get()?.id;
  if (id) {
    await callTool("show_exports", { video: id }).catch((cause: unknown) =>
      change({ error: describe(cause) }),
    );
  }
}
