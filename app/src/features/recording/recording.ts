import {
  callTool,
  type AppRecording,
  type Asset,
  type HotkeyFailure,
  type RecordedFile,
  type RecordedFiles,
} from "@/connection/api";
import { AppError, describe } from "@/connection/errors";
import { assetsNow, loadAssets } from "@/features/assets/assets";
import {
  clipOfAsset,
  insertTogether,
  type Incoming,
} from "@/features/editor/changes";
import { playhead } from "@/features/editor/editor";
import { overlay, say } from "@/features/editor/ui";
import { inCorner } from "@/features/recording/corner";
import type { Source } from "@/features/recording/picks";
import { settingsNow } from "@/features/settings/settings";
import { video } from "@/features/video/video";
import { createStore } from "@/lib/store";

type State = {
  /** The recording that goes on, for whichever video; null when there is none. */
  going: AppRecording | null;
  busy: "starting" | "saving" | null;
  /** Why the last one could not be made. */
  error: string | null;
};

export const recording = createStore<State>({
  going: null,
  busy: null,
  error: null,
});

const change = (next: Partial<State>) =>
  recording.set((current) => ({ ...current, ...next }));

// Counts what was asked of the recording, so what was read before is not taken for how it is after it.
let asked = 0;
// Which failure of the hotkey was read last, null until one is, so one from before the page opened is not told.
let failure: number | null = null;
let isTaking = false;

/** Ask what to record, with why the last one could not be. */
export function pickSource(error: string | null = null) {
  change({ error });
  overlay.set("record");
}

/** Read how the recording is doing, also one that the hotkey or another page started, and take in those that are over. */
export async function followRecording(): Promise<void> {
  const at = asked;
  let now: AppRecording;
  try {
    now = await callTool("read_recording", {});
  } catch {
    // What shows stands in until the next read.
    return;
  }
  if (at !== asked) {
    return;
  }
  const going = now.video === null ? null : now;
  if (going && !recording.get().going && overlay.get() === "record") {
    overlay.set(null);
  }
  change({ going });
  tell(now.hotkey_failure);
  const open = video.get();
  if (open && now.waiting.includes(open.directory)) {
    await takeRecordings(open.id);
  }
}

/** Say why what the hotkey was just pressed for was not done, where the person sees the video it was for. */
function tell(last: HotkeyFailure | null) {
  const before = failure;
  failure = last?.number ?? 0;
  if (
    last &&
    before !== null &&
    last.number !== before &&
    last.video === (video.get()?.id ?? null)
  ) {
    const { message, reason } = last;
    // With nothing picked yet, the dialog says all there is to do.
    pickSource(
      reason === "nothing-picked"
        ? null
        : describe(new AppError(message, reason)),
    );
  }
}

/**
 * What was recorded as it goes on the timeline: its picture, and its sound on a track of its own unless it is heard in
 * another file. A camera is small in the corner when it goes over something else.
 */
function clipsOf(
  file: Asset,
  { kind, repeats_sound }: RecordedFile,
  isOver: boolean,
): Incoming[] {
  const made = clipOfAsset(file);
  const canvas = video.get()?.document.canvas;
  if (!made) {
    return [];
  }
  if (kind === "microphone") {
    return [{ ...made, role: "voice" }];
  }
  if (kind === "camera" && isOver && canvas) {
    const { clip } = made;
    const layout = { ...clip.layout, ...inCorner(file, canvas) };
    return [{ ...made, clip: { ...clip, layout } }];
  }
  if (!file.has_audio) {
    return [made];
  }
  const { id, clip } = made;
  const muted = { ...clip, sound: { ...clip.sound, muted: true } };
  return [
    { ...made, clip: muted },
    ...(repeats_sound
      ? []
      : [{ id: `${id}-sound`, kind: "audio" as const, clip }]),
  ];
}

/** Which of what was recorded ended before it was stopped, and why. */
function endings(files: RecordedFile[]): string {
  return files
    .filter(({ ended_by }) => ended_by !== null)
    .map(({ path, ended_by }) => {
      const name = path.slice(path.lastIndexOf("/") + 1);
      return files.length > 1
        ? `${name} ended early. ${ended_by} `
        : `${ended_by} `;
    })
    .join("");
}

/** Put the recordings of the open video that are over on its timeline, one after another from the playhead. */
async function takeRecordings(id: string) {
  if (isTaking) {
    return;
  }
  isTaking = true;
  const over: RecordedFiles[] = [];
  try {
    for (;;) {
      const { recorded } = await callTool("take_recording", { video: id });
      if (!recorded) {
        break;
      }
      over.push(recorded);
    }
  } catch (cause) {
    pickSource(describe(cause));
  }
  try {
    await loadAssets();
    let at = playhead.get();
    for (const { files, duration } of over) {
      const isOver = files.some(
        ({ kind }) => kind === "monitor" || kind === "window",
      );
      const clips = files.flatMap((file) => {
        const asset = assetsNow().get(file.path);
        return asset ? clipsOf(asset, file, isOver) : [];
      });
      const placed = insertTogether(clips, at, "Add recording");
      at += duration;
      say(
        placed.length > 0
          ? `${endings(files)}The recording is at the playhead, and in the files.`
          : `${endings(files)}The recording is in the files.`,
      );
    }
  } finally {
    isTaking = false;
  }
}

/** Open a minimized window behind the others, so the person sees what is recorded of it. */
export async function openWindow(id: string): Promise<void> {
  try {
    await callTool("open_recording_window", { window: id });
    change({ error: null });
  } catch (cause) {
    change({ error: describe(cause) });
  }
}

/**
 * What a camera shows, as a data URL; null until it shows something. It is on for as long as this is called again and
 * again, and null turns it off.
 */
export async function seeCamera(camera: string | null): Promise<string | null> {
  return (await callTool("see_recording_camera", { camera })).picture;
}

/** How loud a microphone is, from 0 to 1. It is listened to for as long as a camera is on for `seeCamera`. */
export async function hearMicrophone(
  microphone: string | null,
): Promise<number | null> {
  return (await callTool("hear_recording_microphone", { microphone })).level;
}

/** The ids of the microphone and the camera to record with; null for none. */
export type Devices = { microphone: string | null; camera: string | null };

/** Record `sources` into the open video. Resolves with whether it started; why not is in `error`. */
export async function startRecording(
  sources: Source[],
  devices: Devices,
  name: string,
): Promise<boolean> {
  const id = video.get()?.id;
  if (!id || recording.get().busy) {
    return false;
  }
  asked += 1;
  change({ busy: "starting", error: null });
  const kept = settingsNow();
  try {
    const going = await callTool("start_recording", {
      video: id,
      windows: sources.flatMap((each) =>
        "window" in each ? [each.window] : [],
      ),
      monitors: sources.flatMap((each) =>
        "monitor" in each ? [each.monitor] : [],
      ),
      name: name || null,
      sound: kept.record_sound,
      pointer: kept.record_pointer,
      quality: kept.record_quality,
      fps: kept.record_fps,
      size: kept.record_size,
      shrink: kept.record_shrink,
      ...devices,
    });
    change({ going });
    return true;
  } catch (cause) {
    change({ error: describe(cause) });
    return false;
  } finally {
    asked += 1;
    change({ busy: null });
  }
}

/** End the recording. It is taken in as any other that is over. */
export async function stopRecording(): Promise<void> {
  const { going, busy } = recording.get();
  if (busy) {
    return;
  }
  asked += 1;
  change({ busy: "saving" });
  try {
    await callTool("stop_recording", {});
    if (going?.video !== video.get()?.id) {
      say("The recording is in the files of the video it was for.");
    }
  } catch (cause) {
    // It was stopped meanwhile.
    if (!(cause instanceof AppError && cause.reason === "not-recording")) {
      pickSource(describe(cause));
    }
  } finally {
    asked += 1;
    change({ going: null, busy: null });
  }
}
