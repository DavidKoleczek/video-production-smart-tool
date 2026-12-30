import type { Asset } from "../../connection/api.gen.ts";

export type {
  PlanAsset,
  PlanSection,
  PlanTextCue,
  VideoPlan,
} from "../../connection/api.gen.ts";

/** The progressive-disclosure levels of the app. */
export type WorkspaceMode = "overview" | "plan" | "timeline";

export type DurationKind = "explicit" | "narration" | "none";

export type SectionTiming = {
  id: string;
  index: number;
  start: number;
  end: number;
  duration: number | null;
  source: DurationKind;
  words: number;
};

export type PlanTimings = {
  bySection: Map<string, SectionTiming>;
  totalDuration: number;
  totalWords: number;
};

export type ExistingFrame = {
  asset: Asset;
  at: number;
  timelineAt: number;
  clipName: string;
};

/** The part of the video a section of its plan covers, from its first frame up to the one after its last. */
export type Cut = { section: string; label: string; from: number; to: number };

export type ExistingSectionVideo = {
  start: number;
  end: number;
  duration: number;
  clipCount: number;
  frames: ExistingFrame[];
  generatedLabels: string[];
};
