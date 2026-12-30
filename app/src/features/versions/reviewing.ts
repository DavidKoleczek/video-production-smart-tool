import type { Version, VideoDocument } from "@/connection/api";
import { assetsNow } from "@/features/assets/assets";
import {
  clearSelection,
  editor,
  playhead,
  select,
  stepInto,
} from "@/features/editor/editor";
import { say } from "@/features/editor/ui";
import { componentsNow } from "@/features/library/components";
import {
  changesOf,
  comparedSections,
  planChangesBetween,
  type ComparedSection,
  type PlanChange,
  type Side,
} from "@/features/plan/compare";
import { readPlan } from "@/features/plan/plan";
import { setWorkspaceMode, workspaceMode } from "@/features/plan/store";
import type { VideoPlan } from "@/features/plan/types";
import { pause, seek } from "@/features/stage/stage";
import { goBackTo } from "@/features/versions/acting";
import { isBehind } from "@/features/versions/graph";
import {
  alignedTime,
  changesBetween,
  type Reviewed,
} from "@/features/versions/review";
import {
  compareWith,
  showCompared,
  stopComparing,
  versionDocs,
  versionsStore,
} from "@/features/versions/versions";
import { holdWhile, video } from "@/features/video/video";
import { createStore } from "@/lib/store";

export type { Reviewed };

type Review = {
  /** What differs between the video as it is and the version it is compared with. */
  changes: Reviewed[];
  /** What differs between their plans. */
  plan: PlanChange[];
  /** The one of `changes` gone to last; null before any. */
  at: number | null;
  /** Whether the version is one the video came from, so the changes are those since, or else those it would make. */
  isOlder: boolean;
};

const NONE: Review = { changes: [], plan: [], at: null, isOlder: true };
/** The changes to go through while a version is compared. */
export const review = createStore<Review>(NONE);

/** One of two plans beside each other: that of a version, or of the video as it is when `version` is null. */
export type PlanSide = {
  version: Version | null;
  document: VideoDocument;
  plan: VideoPlan;
};

type PlanReview = Record<Side, PlanSide> & {
  sections: ComparedSection[];
  changes: PlanChange[];
  /** The side that has the version that is compared. */
  versionSide: Side;
};

/** The two plans that are compared; null when none are, or one is still being read. */
export const planReview = createStore<PlanReview | null>(null);
/** The section of them gone to last. It is a new one each time, so that going to it again brings it back into view. */
export const planPlace = createStore<{ id: string } | null>(null);

type WorkingDiff = {
  headId: string | null;
  changes: Reviewed[];
  plan: PlanChange[];
};
const NO_WORKING: WorkingDiff = { headId: null, changes: [], plan: [] };
/** Live diff between the current fork's latest snapshot and the open working document. */
export const workingDiff = createStore<WorkingDiff>(NO_WORKING);

// Long enough for a drag not to have everything compared at each move of it.
const SETTLE_MS = 200;
let compared: string | null = null;
let comparedSince: string | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let workingTimer: ReturnType<typeof setTimeout> | undefined;

function workWorking() {
  const { history, headDocument } = versionsStore.get();
  const open = video.get();
  if (!open || !headDocument || !history.unsaved) {
    if (workingDiff.get().headId !== null) {
      workingDiff.set(NO_WORKING);
    }
    return;
  }
  const changes = changesBetween(headDocument.document, open.document, {
    assets: assetsNow(),
    components: componentsNow(),
  });
  workingDiff.set({
    headId: headDocument.id,
    changes,
    plan: planChangesBetween(headDocument.document, open.document),
  });
}

function workPlans() {
  const { comparing } = versionsStore.get();
  const open = video.get();
  if (!comparing || !open) {
    planReview.set(null);
    return;
  }
  const { version, document, since } = comparing;
  const other = since ? versionDocs.get()[since.id] : open.document;
  if (!other) {
    planReview.set(null);
    return;
  }
  const sideOf = (of: Version | null, its: VideoDocument): PlanSide => ({
    version: of,
    document: its,
    plan: readPlan(its),
  });
  const versionSide =
    since || !review.get().isOlder ? ("after" as const) : ("before" as const);
  const own = sideOf(version, document);
  const against = sideOf(since, other);
  const [before, after] =
    versionSide === "after" ? [against, own] : [own, against];
  const sections = comparedSections(before.plan, after.plan);
  planReview.set({
    before,
    after,
    sections,
    changes: changesOf(sections),
    versionSide,
  });
}

function work() {
  const { comparing, history } = versionsStore.get();
  const open = video.get();
  if (!comparing || !open) {
    return;
  }
  const isOlder = isBehind(history, comparing.version.id);
  const { document: other } = comparing;
  const [before, after] = isOlder
    ? [other, open.document]
    : [open.document, other];
  const changes = changesBetween(before, after, {
    assets: assetsNow(),
    components: componentsNow(),
  });
  review.set(({ at }) => ({
    changes,
    plan: planChangesBetween(before, after),
    at:
      at === null || changes.length === 0
        ? null
        : Math.min(at, changes.length - 1),
    isOlder,
  }));
  workPlans();
}

let lastHeadId: string | null = null;
let lastUnsaved = false;

versionsStore.subscribe(() => {
  const { comparing, headDocument, history } = versionsStore.get();
  const version = comparing?.version.id ?? null;
  const since = comparing?.since?.id ?? null;
  if (version !== compared) {
    compared = version;
    comparedSince = since;
    clearTimeout(timer);
    review.set(NONE);
    planPlace.set(null);
    planReview.set(null);
    work();
    const { changes, plan } = review.get();
    // The picture is the same in both then, and says nothing of what differs.
    if (changes.length === 0 && plan.length > 0) {
      showMode("plan");
    }
  } else if (since !== comparedSince) {
    comparedSince = since;
    planPlace.set(null);
    workPlans();
  }
  const headId = headDocument?.id ?? null;
  if (headId !== lastHeadId || history.unsaved !== lastUnsaved) {
    lastHeadId = headId;
    lastUnsaved = history.unsaved;
    clearTimeout(workingTimer);
    workWorking();
  }
});
video.subscribe(() => {
  const state = versionsStore.get();
  if (state.comparing) {
    clearTimeout(timer);
    timer = setTimeout(work, SETTLE_MS);
  }
  if (state.headDocument && state.history.unsaved) {
    clearTimeout(workingTimer);
    workingTimer = setTimeout(workWorking, SETTLE_MS);
  }
});

versionDocs.subscribe(() => {
  if (versionsStore.get().comparing?.since && !planReview.get()) {
    workPlans();
  }
});

holdWhile(
  () => versionsStore.get().comparing?.showing === "version",
  () =>
    say(
      workspaceMode.get() === "plan"
        ? "Stop comparing to edit the plan."
        : "Switch back to Current to edit the timeline.",
    ),
);

function showMode(mode: "plan" | "timeline") {
  if (workspaceMode.get() !== mode) {
    setWorkspaceMode(mode);
  }
}

type Showing = "current" | "version";

/** Show the video as it is, or as the version has it, at `time`, once the stage has been given that one to draw. */
function showAt(side: Showing, time: number) {
  showCompared(side);
  if (time !== playhead.get()) {
    requestAnimationFrame(() => seek(time));
  }
}

/** Look from one to the other, at the same picture in both. */
export function showSide(side: Showing) {
  const { comparing } = versionsStore.get();
  const now = video.get()?.document;
  if (!comparing || !now || comparing.showing === side) {
    return;
  }
  const [from, to] =
    side === "version" ? [now, comparing.document] : [comparing.document, now];
  showAt(side, alignedTime(from, to, editor.get().sequence, playhead.get()));
}

export function switchSides() {
  const { comparing } = versionsStore.get();
  if (comparing) {
    showSide(comparing.showing === "version" ? "current" : "version");
  } else {
    say("Compare with a version first, to switch between the two.");
  }
}

const PICKED = {
  clip: "clips",
  transition: "transition",
  marker: "marker",
  track: "track",
} as const;

/** Nothing on the timeline is to be seen in the Plan view. */
function leavePlan() {
  if (workspaceMode.get() === "plan") {
    showMode("timeline");
  }
}

/** Go to a change, on the side that has it. */
export function goToChange(index: number) {
  const { changes, isOlder } = review.get();
  const change = changes[index];
  const document = video.get()?.document;
  if (!change || !document) {
    return;
  }
  const { sequence, what, ids, at } = change;
  leavePlan();
  pause();
  review.set((current) => ({ ...current, at: index }));
  if (sequence !== editor.get().sequence) {
    stepInto(sequence);
  }
  const { clips, transitions, markers, tracks } = document.sequences[sequence];
  const isHere = (id: string) =>
    what === "track"
      ? tracks.some((track) => track.id === id)
      : what !== "video" &&
        id in { clip: clips, transition: transitions, marker: markers }[what];
  const here = ids.filter(isHere);
  if (what !== "video" && here.length > 0) {
    select(PICKED[what], here);
  } else {
    clearSelection();
  }
  // What was removed is only to be seen in the older of the two.
  const inOlder = change.change === "removed";
  showAt(inOlder === isOlder ? "version" : "current", at);
}

/** Go to the change before or after the one that shows, starting over past the last. */
export function stepChange(way: 1 | -1) {
  const { changes, at } = review.get();
  const from = at ?? (way > 0 ? -1 : 0);
  goToChange((from + way + changes.length) % changes.length);
}

/** Seek to where a historical change inside a snapshot happened, staying on that snapshot when comparing. */
export function goToSnapshotChange(change: Reviewed) {
  const { comparing } = versionsStore.get();
  const document =
    comparing?.showing === "version"
      ? comparing.document
      : video.get()?.document;
  if (!document) {
    return;
  }
  leavePlan();
  pause();
  if (
    change.sequence in document.sequences &&
    change.sequence !== editor.get().sequence
  ) {
    stepInto(change.sequence);
  }
  if (comparing && comparing.showing !== "version") {
    showAt("version", change.at);
    return;
  }
  if (change.at !== playhead.get()) {
    seek(change.at);
  }
}

/** Go to a section that differs between the two plans that are compared. */
export function goToPlanChange(id: string) {
  planPlace.set({ id });
  showMode("plan");
}

/** Go to the changed section before or after the one gone to last, starting over past the last. */
export function stepPlanChange(way: 1 | -1) {
  const changes = planReview.get()?.changes ?? [];
  if (changes.length === 0) {
    return;
  }
  const at = changes.findIndex(({ id }) => id === planPlace.get()?.id);
  const from = at === -1 && way < 0 ? 0 : at;
  goToPlanChange(changes[(from + way + changes.length) % changes.length].id);
}

/** Go to a section that the newest version changed since `parent`, with their plans beside each other. */
export async function goToNewestPlanChange(parent: Version, id: string) {
  await compareWith(parent, "current");
  if (planReview.get()) {
    goToPlanChange(id);
  }
}

/** Have the video be what the version is, as a new version on top. */
export async function takeVersion(): Promise<void> {
  const version = versionsStore.get().comparing?.version;
  if (version && (await goBackTo(version))) {
    stopComparing();
  }
}
