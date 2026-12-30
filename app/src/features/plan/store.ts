import { callTool, type Reference } from "@/connection/api";
import { pin, sendRequest } from "@/features/chat/chats";
import {
  editor,
  select,
  sequenceNow,
  setCut,
  showVideoAgain,
} from "@/features/editor/editor";
import { goToChat } from "@/features/editor/ui";
import { changeDraft, draft } from "@/features/feedback/draft";
import { referenceTo } from "@/features/feedback/references";
import { limitTo, play, seekInside } from "@/features/stage/stage";
import { edit, made, useDocument, video } from "@/features/video/video";
import { onChanged } from "@/features/video/watch";
import { createStore, useStore } from "@/lib/store";
import { hasPlan, readPlan, sectionCut, writePlan } from "./plan";
import type { Cut, PlanSection, VideoPlan, WorkspaceMode } from "./types";

const MODE_STORAGE_PREFIX = "video-production:mode:";
const OUTLINE_WIDTH_KEY = "video-production:plan-outline-width";
const PREVIEW_LAYOUT_KEY = "video-production:plan-split-layout";
const PREVIEW_RATIO_SIDE_KEY = "video-production:plan-preview-ratio-side";
const PREVIEW_RATIO_TOP_KEY = "video-production:plan-preview-ratio-top";

export type PlanPreviewLayout = "side" | "top";

export const OUTLINE_WIDTH_DEFAULT = 216;
export const OUTLINE_WIDTH_MIN = 160;
export const PREVIEW_RATIO_DEFAULT: Record<PlanPreviewLayout, number> = {
  side: 0.45,
  top: 0.42,
};

function readSavedNumber(key: string, fallback: number): number {
  if (typeof localStorage === "undefined") {
    return fallback;
  }
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw === null ? Number.NaN : Number(raw);
    return Number.isFinite(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function saveString(key: string, value: string) {
  if (typeof localStorage === "undefined") {
    return;
  }
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ignore storage errors when private mode disables localStorage.
  }
}

function readSavedPreviewLayout(): PlanPreviewLayout {
  if (typeof localStorage === "undefined") {
    return "side";
  }
  try {
    return localStorage.getItem(PREVIEW_LAYOUT_KEY) === "top" ? "top" : "side";
  } catch {
    return "side";
  }
}

/** Remembered mode per video so switching videos restores each one's level. */
function readSavedMode(videoId: string): WorkspaceMode | null {
  if (typeof localStorage === "undefined") {
    return null;
  }
  try {
    const raw = localStorage.getItem(`${MODE_STORAGE_PREFIX}${videoId}`);
    if (raw === "plan-v2") {
      return "plan";
    }
    return raw === "overview" || raw === "plan" || raw === "timeline"
      ? raw
      : null;
  } catch {
    return null;
  }
}

export function rememberMode(videoId: string, mode: WorkspaceMode) {
  saveString(`${MODE_STORAGE_PREFIX}${videoId}`, mode);
}

export const workspaceMode = createStore<WorkspaceMode>("timeline");
/** Whether the Monitor / Asset viewer split is open inside Plan mode. */
export const planPreviewOpen = createStore(false);
/** Split orientation for the Plan viewer: side (left/right, default) or top (top/bottom). */
export const planPreviewLayout = createStore<PlanPreviewLayout>(
  readSavedPreviewLayout(),
);
/** Currently focused section in Plan mode. */
export const selectedSectionId = createStore<string | null>(null);
/** Whether the person changed the plan and no agent was told of it yet. */
export const isAhead = createStore(false);
/** Resizable width of the right-hand sections outline sidebar in pixels. */
export const planOutlineWidth = createStore(
  Math.max(
    OUTLINE_WIDTH_MIN,
    readSavedNumber(OUTLINE_WIDTH_KEY, OUTLINE_WIDTH_DEFAULT),
  ),
);
/** Fraction of the Plan split area given to the viewer per orientation. */
export const planPreviewRatios = createStore<Record<PlanPreviewLayout, number>>(
  {
    side: Math.max(
      0.2,
      Math.min(
        0.75,
        readSavedNumber(PREVIEW_RATIO_SIDE_KEY, PREVIEW_RATIO_DEFAULT.side),
      ),
    ),
    top: Math.max(
      0.2,
      Math.min(
        0.75,
        readSavedNumber(PREVIEW_RATIO_TOP_KEY, PREVIEW_RATIO_DEFAULT.top),
      ),
    ),
  },
);

export function setPlanOutlineWidth(width: number) {
  const clamped = Math.round(Math.max(OUTLINE_WIDTH_MIN, width));
  planOutlineWidth.set(clamped);
  saveString(OUTLINE_WIDTH_KEY, String(clamped));
}

export function resetPlanOutlineWidth() {
  setPlanOutlineWidth(OUTLINE_WIDTH_DEFAULT);
}

export function setPlanPreviewLayout(layout: PlanPreviewLayout) {
  planPreviewLayout.set(layout);
  saveString(PREVIEW_LAYOUT_KEY, layout);
}

export function setPlanPreviewRatio(layout: PlanPreviewLayout, ratio: number) {
  const clamped = Math.max(0.2, Math.min(0.75, ratio));
  planPreviewRatios.set((current) => ({ ...current, [layout]: clamped }));
  saveString(
    layout === "top" ? PREVIEW_RATIO_TOP_KEY : PREVIEW_RATIO_SIDE_KEY,
    String(clamped),
  );
}

export function resetPlanPreviewRatio(layout: PlanPreviewLayout) {
  setPlanPreviewRatio(layout, PREVIEW_RATIO_DEFAULT[layout]);
}

/** Have the video show, which it does in every other mode. */
export function showPlanPreview() {
  if (workspaceMode.get() === "plan") {
    planPreviewOpen.set(true);
  }
}

function cutNow(sectionId: string): Cut | null {
  const document = video.get()?.document;
  const sequence = sequenceNow();
  return document && sequence
    ? sectionCut(readPlan(document), sectionId, sequence, document.fps)
    : null;
}

/** Have the cut that plays stay on its section as the video or the plan is changed. */
function followSection() {
  const { cut } = editor.get();
  if (!cut) {
    return;
  }
  const next = cutNow(cut.section);
  if (JSON.stringify(next) !== JSON.stringify(cut)) {
    limitTo(next);
  }
}

let currentOwner: string | null = null;

video.subscribe(() => {
  const open = video.get();
  const id = open?.id ?? null;
  if (id === currentOwner) {
    followSection();
    return;
  }
  currentOwner = id;
  selectedSectionId.set(null);
  isAhead.set(false);
  planPreviewOpen.set(false);
  if (!open) {
    return;
  }
  const saved = readSavedMode(open.id);
  const clipCount = Object.keys(
    open.document.sequences[open.document.main]?.clips ?? {},
  ).length;
  const fallback: WorkspaceMode =
    hasPlan(open.document) || clipCount === 0 ? "plan" : "timeline";
  workspaceMode.set(saved ?? fallback);
});

onChanged("plan", (seen) => isAhead.set(seen !== ""));

export function setWorkspaceMode(mode: WorkspaceMode) {
  if (mode !== "plan") {
    limitTo(null);
  }
  workspaceMode.set(mode);
  const id = video.get()?.id;
  if (id) {
    rememberMode(id, mode);
  }
}

/** Edit the active video's plan as a normal undoable document change. */
export function editPlan(
  label: string,
  updater: (plan: VideoPlan) => VideoPlan,
  key: string | null = null,
) {
  edit(
    label,
    (document) => {
      const before = readPlan(document);
      const after = updater(before);
      return after === before ? document : writePlan(document, after);
    },
    key,
  );
}

/** Give the video a plan of what is on its timeline, or a blank one. */
export const startPlan = (blank: boolean): Promise<void> =>
  made(blank ? "Start plan" : "Import plan", (id) =>
    callTool("create_plan", { video: id, blank }),
  );

/** Have the agent of the chat that shows bring the video up to the plan. It is told what changed in it. */
export async function updateVideo(): Promise<void> {
  goToChat();
  await sendRequest("Update the video to match the plan.");
}

/** Open an asset file in the viewer inside Plan mode. */
export function openAssetInViewer(path: string) {
  select("asset", [path]);
  planPreviewOpen.set(true);
}

/** Close the Plan viewer and clear any standalone file preview. */
export function closePlanPreview() {
  planPreviewOpen.set(false);
  limitTo(null);
  if (editor.get().source !== null) {
    showVideoAgain();
  }
}

/** Open the live Monitor preview on only the section's cut, at a moment of it. */
export function playSectionAt(sectionId: string, at: number, autoPlay = true) {
  selectedSectionId.set(sectionId);
  if (editor.get().source !== null) {
    showVideoAgain();
  }
  setCut(cutNow(sectionId));
  if (!planPreviewOpen.get()) {
    planPreviewOpen.set(true);
    setTimeout(() => {
      seekInside(at);
      if (autoPlay) {
        play();
      }
    }, 180);
    return;
  }
  seekInside(at);
  if (autoPlay) {
    play();
  }
}

/** Pin a section's assets or timeline span in Chat and focus the composer. */
export function discussSectionInChat(
  section: PlanSection,
  index: number,
  existingSpan: { start: number; end: number } | null,
) {
  selectedSectionId.set(section.id);
  const sequence = sequenceNow();
  const refs: Reference[] = [];

  if (section.markerId && sequence && section.markerId in sequence.markers) {
    const markerRef = referenceTo("marker", section.markerId, sequence);
    if (markerRef) {
      refs.push(markerRef);
    }
  } else if (existingSpan && existingSpan.end > existingSpan.start) {
    refs.push({
      kind: "range",
      id: null,
      sequence: editor.get().sequence,
      start: existingSpan.start,
      end: existingSpan.end,
      label: section.title.trim() || `Section ${index + 1}`,
      marks: [],
      revision: null,
    });
  }

  for (const item of section.assets) {
    if (!item.asset) {
      continue;
    }
    const assetRef = referenceTo("asset", item.asset, sequence);
    if (assetRef) {
      refs.push(assetRef);
    }
  }

  if (refs.length > 0) {
    pin(refs);
  }
  if (section.markerId && sequence && section.markerId in sequence.markers) {
    select("marker", [section.markerId]);
  }

  if (!draft.get().text.trim()) {
    const name = section.title.trim() || `Section ${index + 1}`;
    changeDraft({
      text: `Regarding section ${index + 1} (${name}): `,
    });
  }
  goToChat();
}

export function usePlan() {
  const document = useDocument();
  return {
    plan: readPlan(document),
    hasSavedPlan: hasPlan(document),
  };
}

/** Hook for components that only need to know the active workspace mode. */
export function useWorkspaceMode(): WorkspaceMode {
  return useStore(workspaceMode);
}
