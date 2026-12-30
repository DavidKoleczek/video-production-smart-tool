import {
  callTool,
  type RunEvent,
  type RunRecord,
  type VideoActivity,
} from "@/connection/api";
import { AppError, describe } from "@/connection/errors";
import { video } from "@/features/video/video";
import { onChanged } from "@/features/video/watch";
import { createStore, useStore } from "@/lib/store";

/** What the agents of the open video's chats did, as far as it has been read. */
type Activity = {
  /** Oldest first. */
  runs: RunRecord[];
  /** What happened in each run so far, by the run's id. */
  events: ReadonlyMap<string, RunEvent[]>;
  error: string | null;
};

const NOTHING: Activity = { runs: [], events: new Map(), error: null };
export const activity = createStore<Activity>(NOTHING);

let owner: string | null = null;
// Where the last read ended, so the next brings only what happened since.
let cursor: string | null = null;
// Reads go one at a time, since two from the same cursor would bring the same twice.
let reading: Promise<void> = Promise.resolve();

video.subscribe(() => {
  const id = video.get()?.id ?? null;
  if (id !== owner) {
    owner = id;
    cursor = null;
    activity.set(NOTHING);
  }
});

function takeIn({ runs, events: read }: VideoActivity, afresh: boolean) {
  const events = new Map(afresh ? [] : activity.get().events);
  for (const [run, more] of Object.entries(read)) {
    events.set(run, [...(events.get(run) ?? []), ...more]);
  }
  activity.set({ runs, events, error: null });
}

async function read(): Promise<void> {
  const id = owner;
  if (id === null) {
    return;
  }
  const after = cursor;
  try {
    const now = await callTool("read_activity", { video: id, after });
    if (id === owner) {
      cursor = now.cursor;
      takeIn(now, after === null);
    }
  } catch (cause) {
    if (id !== owner) {
      return;
    }
    if (cause instanceof AppError && cause.reason === "bad-cursor") {
      // It names a run that was deleted since with its chat.
      cursor = null;
      await read();
      return;
    }
    activity.set((current) => ({
      ...current,
      error: `Could not read what the agents did. ${describe(cause)}`,
    }));
  }
}

/** Read what happened since the last time, as right after an agent was asked. */
export function readActivity(): Promise<void> {
  reading = reading.then(read);
  return reading;
}

onChanged("runs", readActivity);

/** The run that goes on in a chat; null when its agent is not at work. */
export const goingIn = (
  runs: RunRecord[],
  chat: string | null,
): RunRecord | null =>
  runs.find((run) => run.chat === chat && run.status === "running") ?? null;

export const useActivity = (): Activity => useStore(activity);
