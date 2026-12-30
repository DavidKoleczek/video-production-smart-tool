import type { ChangedVideo, Fork, Version } from "@/connection/api";
import { say } from "@/features/editor/ui";
import { headOf } from "@/features/versions/graph";
import {
  discardChanges,
  forkVersion,
  restoreVersion,
  saveVersion,
  stopComparing,
  switchFork,
  versionsStore,
} from "@/features/versions/versions";
import { shortVersion } from "@/features/versions/words";
import { video } from "@/features/video/video";

const newest = () => versionsStore.get().history.versions.at(-1);

/** Whether the video differs from its newest version, also in what is on its way to the server. */
export const isChanged = () =>
  versionsStore.get().history.unsaved || (video.get()?.saving ?? false);

/** Save the video as it is as a version, and say so. */
export async function keepVersion(label = ""): Promise<boolean> {
  if (!isChanged()) {
    const head = headOf(versionsStore.get().history);
    say(
      head
        ? `Nothing changed since ${shortVersion(head)}.`
        : "Nothing to save.",
    );
    return false;
  }
  const done = await saveVersion(label);
  if (done) {
    const saved = newest();
    say(saved ? `Saved ${shortVersion(saved)}.` : "Saved version.");
  }
  return done;
}

/** Remove uncommitted changes and return to the current fork's newest snapshot. */
export async function discardWorkingChanges(): Promise<boolean> {
  const head = headOf(versionsStore.get().history);
  if (!head) {
    return false;
  }
  const done = await discardChanges();
  if (done) {
    say(`Discarded changes. Returned to ${shortVersion(head)}.`);
  }
  return done;
}

/** Run `act`, then say `what` it did, with the version it kept unsaved work in when it had to. */
async function acting(
  act: () => Promise<boolean>,
  what: () => string,
): Promise<boolean> {
  const before = newest()?.number ?? 0;
  const done = await act();
  if (done) {
    const kept = newest();
    say(
      kept && kept.number > before && kept.automatic
        ? `${what()} Your unsaved changes were kept in ${shortVersion(kept)}.`
        : what(),
    );
  }
  return done;
}

/** Have the video be what it was in a version, which is a new version on top. */
export async function goBackTo(version: Version): Promise<boolean> {
  const before = newest()?.number ?? 0;
  const done = await restoreVersion(version.id);
  if (done) {
    const versions = versionsStore.get().history.versions;
    const now = versions.at(-1);
    const auto = versions.find(
      (each) => each.number > before && each.automatic,
    );
    if (now && now.number > before && !now.automatic) {
      say(
        auto
          ? `Restored ${shortVersion(version)} as ${shortVersion(now)}. Your unsaved changes were kept in ${shortVersion(auto)}.`
          : `Restored ${shortVersion(version)} as ${shortVersion(now)}.`,
      );
    } else {
      say(`The video already matches ${shortVersion(version)}.`);
    }
  }
  return done;
}

/** Take back what an agent did, with the video as the agent found it. */
export async function takeBack(
  { started_from: startedFrom }: ChangedVideo,
  before: Version,
): Promise<boolean> {
  if (startedFrom === null) {
    return goBackTo(before);
  }
  const last = newest()?.number ?? 0;
  const done = await restoreVersion(startedFrom);
  if (done) {
    const kept = versionsStore
      .get()
      .history.versions.find((each) => each.number > last && each.automatic);
    say(
      kept
        ? `Took back what the agent did. Your unsaved changes were kept in ${shortVersion(kept)}.`
        : "Took back what the agent did.",
    );
  }
  return done;
}

/** Try another direction from a version (or from current state when null), on a fork of its own. */
export const tryFrom = (version: Version | null, name: string) => {
  stopComparing();
  return acting(
    () => forkVersion(version?.id ?? null, name),
    () =>
      version
        ? `Switched to ${name}, forked from ${shortVersion(version)}.`
        : `Switched to new fork ${name}.`,
  );
};

/** Go on with another fork, from its newest version. */
export async function workOn({ id, name }: Fork): Promise<boolean> {
  // What it was compared with was compared with the fork that is left.
  stopComparing();
  return acting(
    () => switchFork(id),
    () => `Switched to ${name}.`,
  );
}
