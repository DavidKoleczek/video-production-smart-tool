import { useEffect } from "react";

import {
  callTool,
  type ChangedVideo,
  type Reference,
  type VideoDocument,
} from "@/connection/api";
import { useAssets } from "@/features/assets/assets";
import { goTo } from "@/features/feedback/references";
import { useComponents } from "@/features/library/components";
import { planChangesBetween, type PlanChange } from "@/features/plan/compare";
import { changesBetween, type Reviewed } from "@/features/versions/review";
import {
  countChanges,
  formatChangeCounts,
} from "@/features/versions/summaries";
import { goToVideo } from "@/features/videos/route";
import { video } from "@/features/video/video";
import { createStore, useStore } from "@/lib/store";

// The versions an agent worked from and left, by the video's id and the version's. They never change.
const documents = createStore<Record<string, VideoDocument>>({});
const asked = new Set<string>();

const keyOf = (id: string, version: string) => `${id}/${version}`;

async function load(id: string, version: string) {
  const key = keyOf(id, version);
  if (asked.has(key)) {
    return;
  }
  asked.add(key);
  try {
    const { document } = await callTool("read_version", { video: id, version });
    documents.set((current) => ({ ...current, [key]: document }));
  } catch {
    // The line goes without what changed when a version cannot be read, and it is asked for again the next time.
    asked.delete(key);
  }
}

/** What differs on the timeline of a video, and in its plan. */
type Changes = { timeline: Reviewed[]; plan: PlanChange[] };

/** What a run changed in a video that a version was saved for; null until that is read. */
export function useChanges({
  video: id,
  before,
  version,
}: ChangedVideo): Changes | null {
  const was = useStore(documents, (all) => all[keyOf(id, before)]);
  const now = useStore(documents, (all) =>
    version ? all[keyOf(id, version.id)] : undefined,
  );
  const { assets } = useAssets();
  const { components } = useComponents();
  const saved = version?.id;
  useEffect(() => {
    if (saved) {
      void load(id, before);
      void load(id, saved);
    }
  }, [id, before, saved]);
  return was && now
    ? {
        timeline: changesBetween(was, now, { assets, components }),
        plan: planChangesBetween(was, now),
      }
    : null;
}

/** How much changed; empty when nothing on the timeline or in the plan did, as when only the code of a component did. */
export const changesLabel = ({ timeline, plan }: Changes): string =>
  formatChangeCounts(countChanges([...timeline, ...plan]));

/** What changed on the timeline and is still there, for chips. */
export const changedThings = ({ timeline }: Changes): Reference[] =>
  timeline
    .filter(({ change, what }) => change !== "removed" && what !== "video")
    .flatMap(({ ids, what, sequence, at, name }) =>
      ids.map((id) => ({
        kind: what as "clip" | "transition" | "marker" | "track",
        id,
        sequence,
        start: what === "track" ? null : at,
        end: null,
        label: name,
        marks: [],
        revision: null,
      })),
    );

/** Call `then` the next time the video is opened, once the editor shows it. */
export function onceOpen(id: string, then: () => void) {
  const stop = video.subscribe(() => {
    if (video.get()?.id === id) {
      stop();
      requestAnimationFrame(then);
    }
  });
}

/** Go to something in another video, once that is open. */
export function goToIn(id: string, reference: Reference | null) {
  if (reference) {
    onceOpen(id, () => goTo(reference));
  }
  goToVideo(id);
}
