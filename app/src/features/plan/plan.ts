import type {
  Asset,
  Clip,
  JsonValue,
  Sequence,
  VideoDocument,
} from "../../connection/api.gen.ts";
import { baseName } from "../../lib/paths.ts";
import { endOf, lengthOf, onFrame, settled } from "../../timeline/time.ts";
import type {
  Cut,
  DurationKind,
  ExistingFrame,
  ExistingSectionVideo,
  PlanAsset,
  PlanSection,
  PlanTextCue,
  PlanTimings,
  SectionTiming,
  VideoPlan,
} from "./types.ts";

export const DEFAULT_WPM = 140;
const PLAN_META_KEY = "plan";
const MAX_PREVIEW_FRAMES = 4;

export function slugId(prefix: string, existing: Iterable<string>): string {
  const taken = new Set(existing);
  const base =
    prefix
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "item";
  if (!taken.has(base)) {
    return base;
  }
  let number = 2;
  while (taken.has(`${base}-${number}`)) {
    number += 1;
  }
  return `${base}-${number}`;
}

/** Count spoken words, ignoring bracketed delivery/audio cues such as `[measured]` or `(pause)`. */
export function spokenWordCount(text: string): number {
  const spoken = text
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/\([^)]*\)/g, " ")
    .replace(/[*_`>#~]/g, " ")
    .trim();
  if (!spoken) {
    return 0;
  }
  return spoken.split(/\s+/).filter(Boolean).length;
}

export function narrationSeconds(text: string, wpm: number): number {
  const words = spokenWordCount(text);
  if (words === 0) {
    return 0;
  }
  const rate = Math.max(50, Math.min(300, wpm || DEFAULT_WPM));
  return settled(Math.max(1, (words / rate) * 60));
}

export function formatClock(seconds: number): string {
  const rounded = Math.max(0, Math.round(seconds));
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const NO_PLAN: VideoPlan = {
  version: 2,
  wpm: DEFAULT_WPM,
  sections: [],
};

export function hasPlan(document: VideoDocument | null | undefined): boolean {
  return isRecord(document?.meta?.[PLAN_META_KEY]);
}

export function blankTextCue(
  existingIds: Iterable<string>,
  overrides: Partial<PlanTextCue> = {},
): PlanTextCue {
  return {
    id: slugId("text", existingIds),
    at: "",
    text: "",
    ...overrides,
  };
}

export function blankAssetEntry(
  existingIds: Iterable<string>,
  overrides: Partial<PlanAsset> = {},
): PlanAsset {
  return {
    id: slugId("asset", existingIds),
    asset: null,
    description: "",
    ...overrides,
  };
}

export function blankSection(
  title: string,
  existingIds: Iterable<string>,
  overrides: Partial<PlanSection> = {},
): PlanSection {
  return {
    id: slugId(title || "section", existingIds),
    title,
    summary: "",
    collapsed: false,
    duration: null,
    markerId: null,
    transitionIn: "",
    transitionOut: "",
    onScreenText: [],
    narration: "",
    assets: [],
    bullets: "",
    ...overrides,
  };
}

export function starterPlan(): VideoPlan {
  return {
    version: 2,
    wpm: DEFAULT_WPM,
    sections: [blankSection("Intro", [])],
  };
}

/**
 * The plan of a video, empty when it has none. What is not right in it is left out, so that the rest shows:
 * `check-video` says what that is to whoever wrote it.
 */
export function readPlan(document: VideoDocument): VideoPlan {
  const raw = document.meta?.[PLAN_META_KEY];
  if (!isRecord(raw)) {
    return NO_PLAN;
  }
  const rawWpm = typeof raw.wpm === "number" ? raw.wpm : null;
  const wpm =
    rawWpm !== null && rawWpm >= 50 && rawWpm <= 300
      ? Math.round(rawWpm)
      : DEFAULT_WPM;

  const sections: PlanSection[] = [];
  const seenSectionIds = new Set<string>();
  if (Array.isArray(raw.sections)) {
    for (const item of raw.sections) {
      if (!isRecord(item) || typeof item.id !== "string" || !item.id.trim()) {
        continue;
      }
      if (seenSectionIds.has(item.id)) {
        continue;
      }
      seenSectionIds.add(item.id);

      const onScreenText: PlanTextCue[] = [];
      if (Array.isArray(item.onScreenText)) {
        for (const cue of item.onScreenText) {
          if (!isRecord(cue) || typeof cue.id !== "string" || !cue.id.trim()) {
            continue;
          }
          onScreenText.push({
            id: cue.id,
            at: typeof cue.at === "string" ? cue.at : "",
            text: typeof cue.text === "string" ? cue.text : "",
          });
        }
      }

      const assets: PlanAsset[] = [];
      if (Array.isArray(item.assets)) {
        for (const entry of item.assets) {
          if (
            !isRecord(entry) ||
            typeof entry.id !== "string" ||
            !entry.id.trim()
          ) {
            continue;
          }
          assets.push({
            id: entry.id,
            asset:
              typeof entry.asset === "string" && entry.asset.trim()
                ? entry.asset
                : null,
            description:
              typeof entry.description === "string" ? entry.description : "",
          });
        }
      }

      sections.push({
        id: item.id,
        title: typeof item.title === "string" ? item.title : "",
        summary: typeof item.summary === "string" ? item.summary : "",
        collapsed: item.collapsed === true,
        duration:
          typeof item.duration === "number" && item.duration > 0
            ? settled(item.duration)
            : null,
        markerId:
          typeof item.markerId === "string" && item.markerId.trim()
            ? item.markerId
            : null,
        transitionIn:
          typeof item.transitionIn === "string" ? item.transitionIn : "",
        transitionOut:
          typeof item.transitionOut === "string" ? item.transitionOut : "",
        onScreenText,
        narration: typeof item.narration === "string" ? item.narration : "",
        assets,
        bullets: typeof item.bullets === "string" ? item.bullets : "",
      });
    }
  }

  return {
    version: 2,
    wpm,
    sections,
  };
}

function compactTextCue(cue: PlanTextCue): Record<string, JsonValue> {
  const out: Record<string, JsonValue> = { id: cue.id };
  if (cue.at !== "") {
    out.at = cue.at;
  }
  if (cue.text !== "") {
    out.text = cue.text;
  }
  return out;
}

function compactAsset(entry: PlanAsset): Record<string, JsonValue> {
  const out: Record<string, JsonValue> = { id: entry.id };
  if (entry.asset !== null) {
    out.asset = entry.asset;
  }
  if (entry.description !== "") {
    out.description = entry.description;
  }
  return out;
}

function compactSection(section: PlanSection): Record<string, JsonValue> {
  const out: Record<string, JsonValue> = { id: section.id };
  if (section.title !== "") {
    out.title = section.title;
  }
  if (section.summary !== "") {
    out.summary = section.summary;
  }
  if (section.collapsed) {
    out.collapsed = true;
  }
  if (section.duration !== null) {
    out.duration = settled(section.duration);
  }
  if (section.markerId !== null) {
    out.markerId = section.markerId;
  }
  if (section.transitionIn !== "") {
    out.transitionIn = section.transitionIn;
  }
  if (section.transitionOut !== "") {
    out.transitionOut = section.transitionOut;
  }
  if (section.onScreenText.length > 0) {
    out.onScreenText = section.onScreenText.map(compactTextCue);
  }
  if (section.narration !== "") {
    out.narration = section.narration;
  }
  if (section.assets.length > 0) {
    out.assets = section.assets.map(compactAsset);
  }
  if (section.bullets !== "") {
    out.bullets = section.bullets;
  }
  return out;
}

/** The document with `plan` as its plan, omitting default values so `video.json` stays compact. */
export function writePlan(
  document: VideoDocument,
  plan: VideoPlan,
): VideoDocument {
  const kept: Record<string, JsonValue> = {
    ...(plan.wpm === DEFAULT_WPM ? {} : { wpm: plan.wpm }),
    sections: plan.sections.map(compactSection),
  };
  return {
    ...document,
    meta: { ...document.meta, [PLAN_META_KEY]: kept },
  };
}

export function sectionDuration(
  section: PlanSection,
  wpm: number,
): { seconds: number | null; source: DurationKind } {
  if (section.duration !== null && section.duration > 0) {
    return { seconds: section.duration, source: "explicit" };
  }
  const spoken = narrationSeconds(section.narration, wpm);
  if (spoken > 0) {
    return { seconds: spoken, source: "narration" };
  }
  return { seconds: null, source: "none" };
}

export function computeTimings(plan: VideoPlan): PlanTimings {
  const bySection = new Map<string, SectionTiming>();
  let cursor = 0;
  let totalWords = 0;

  plan.sections.forEach((section, index) => {
    const { seconds, source } = sectionDuration(section, plan.wpm);
    const words = spokenWordCount(section.narration);
    totalWords += words;
    const start = settled(cursor);
    const end = seconds !== null ? settled(cursor + seconds) : start;
    cursor = end;
    bySection.set(section.id, {
      id: section.id,
      index,
      start,
      end,
      duration: seconds,
      source,
      words,
    });
  });

  return {
    bySection,
    totalDuration: settled(cursor),
    totalWords,
  };
}

export function addSection(
  plan: VideoPlan,
  title: string,
  afterSectionId?: string,
  overrides: Partial<PlanSection> = {},
): { plan: VideoPlan; sectionId: string } {
  const section = blankSection(
    title,
    plan.sections.map((each) => each.id),
    overrides,
  );
  const sections = [...plan.sections];
  if (afterSectionId) {
    const index = sections.findIndex((each) => each.id === afterSectionId);
    if (index >= 0) {
      sections.splice(index + 1, 0, section);
    } else {
      sections.push(section);
    }
  } else {
    sections.push(section);
  }
  return { plan: { ...plan, sections }, sectionId: section.id };
}

export function updateSection(
  plan: VideoPlan,
  sectionId: string,
  patch: Partial<PlanSection>,
): VideoPlan {
  return {
    ...plan,
    sections: plan.sections.map((section) =>
      section.id === sectionId ? { ...section, ...patch } : section,
    ),
  };
}

export function removeSection(plan: VideoPlan, sectionId: string): VideoPlan {
  return {
    ...plan,
    sections: plan.sections.filter((section) => section.id !== sectionId),
  };
}

export function duplicateSection(
  plan: VideoPlan,
  sectionId: string,
): { plan: VideoPlan; sectionId: string | null } {
  const source = plan.sections.find((each) => each.id === sectionId);
  if (!source) {
    return { plan, sectionId: null };
  }
  return addSection(
    plan,
    source.title ? `${source.title} copy` : "",
    source.id,
    {
      summary: source.summary,
      duration: source.duration,
      markerId: null,
      transitionIn: source.transitionIn,
      transitionOut: source.transitionOut,
      onScreenText: source.onScreenText.map((cue, index) => ({
        ...cue,
        id: `${cue.id}-copy-${index + 1}`,
      })),
      narration: source.narration,
      assets: source.assets.map((entry, index) => ({
        ...entry,
        id: `${entry.id}-copy-${index + 1}`,
      })),
      bullets: source.bullets,
    },
  );
}

export function moveSection(
  plan: VideoPlan,
  sectionId: string,
  targetIndex: number,
): VideoPlan {
  const from = plan.sections.findIndex((each) => each.id === sectionId);
  if (from < 0) {
    return plan;
  }
  const rest = plan.sections.filter((each) => each.id !== sectionId);
  const clamped = Math.max(0, Math.min(targetIndex, rest.length));
  if (clamped === from) {
    return plan;
  }
  const next = [...rest];
  next.splice(clamped, 0, plan.sections[from]);
  return { ...plan, sections: next };
}

export function addTextCue(
  plan: VideoPlan,
  sectionId: string,
  overrides: Partial<PlanTextCue> = {},
): { plan: VideoPlan; cueId: string | null } {
  const section = plan.sections.find((each) => each.id === sectionId);
  if (!section) {
    return { plan, cueId: null };
  }
  const cue = blankTextCue(
    section.onScreenText.map((each) => each.id),
    overrides,
  );
  return {
    plan: updateSection(plan, sectionId, {
      onScreenText: [...section.onScreenText, cue],
    }),
    cueId: cue.id,
  };
}

export function updateTextCue(
  plan: VideoPlan,
  sectionId: string,
  cueId: string,
  patch: Partial<PlanTextCue>,
): VideoPlan {
  const section = plan.sections.find((each) => each.id === sectionId);
  if (!section) {
    return plan;
  }
  return updateSection(plan, sectionId, {
    onScreenText: section.onScreenText.map((cue) =>
      cue.id === cueId ? { ...cue, ...patch } : cue,
    ),
  });
}

export function removeTextCue(
  plan: VideoPlan,
  sectionId: string,
  cueId: string,
): VideoPlan {
  const section = plan.sections.find((each) => each.id === sectionId);
  if (!section) {
    return plan;
  }
  return updateSection(plan, sectionId, {
    onScreenText: section.onScreenText.filter((cue) => cue.id !== cueId),
  });
}

export function addAssetEntry(
  plan: VideoPlan,
  sectionId: string,
  overrides: Partial<PlanAsset> = {},
): { plan: VideoPlan; assetEntryId: string | null } {
  const section = plan.sections.find((each) => each.id === sectionId);
  if (!section) {
    return { plan, assetEntryId: null };
  }
  const entry = blankAssetEntry(
    section.assets.map((each) => each.id),
    overrides,
  );
  return {
    plan: updateSection(plan, sectionId, {
      assets: [...section.assets, entry],
    }),
    assetEntryId: entry.id,
  };
}

export function updateAssetEntry(
  plan: VideoPlan,
  sectionId: string,
  assetEntryId: string,
  patch: Partial<PlanAsset>,
): VideoPlan {
  const section = plan.sections.find((each) => each.id === sectionId);
  if (!section) {
    return plan;
  }
  return updateSection(plan, sectionId, {
    assets: section.assets.map((entry) =>
      entry.id === assetEntryId ? { ...entry, ...patch } : entry,
    ),
  });
}

export function removeAssetEntry(
  plan: VideoPlan,
  sectionId: string,
  assetEntryId: string,
): VideoPlan {
  const section = plan.sections.find((each) => each.id === sectionId);
  if (!section) {
    return plan;
  }
  return updateSection(plan, sectionId, {
    assets: section.assets.filter((entry) => entry.id !== assetEntryId),
  });
}

function clipDisplayLabel(clip: Clip): string {
  if (clip.name) {
    return clip.name;
  }
  if (clip.content.type === "media") {
    return baseName(clip.content.asset);
  }
  if (clip.content.type === "generated") {
    const textParam = clip.content.params.text ?? clip.content.params.title;
    if (typeof textParam === "string" && textParam.trim()) {
      return textParam.trim();
    }
    return clip.content.component.split("/").at(-1) ?? clip.content.component;
  }
  return clip.content.sequence;
}

function sectionTimelineSpan(
  section: PlanSection,
  timing: SectionTiming | undefined,
  sequence: Sequence,
): { start: number; end: number } | null {
  if (section.markerId) {
    const marker = sequence.markers[section.markerId];
    if (marker && marker.duration > 0) {
      return {
        start: marker.start,
        end: settled(marker.start + marker.duration),
      };
    }
  }
  const wantedTitle = section.title.trim().toLowerCase();
  if (wantedTitle) {
    const matched = Object.values(sequence.markers).find(
      (marker) =>
        marker.duration > 0 &&
        marker.label.trim().toLowerCase() === wantedTitle,
    );
    if (matched) {
      return {
        start: matched.start,
        end: settled(matched.start + matched.duration),
      };
    }
  }
  if (timing && timing.end > timing.start) {
    return { start: timing.start, end: timing.end };
  }
  return null;
}

/** The part of `sequence` the section covers, on whole frames. Null when it is past the end of what is there. */
export function sectionCut(
  plan: VideoPlan,
  sectionId: string,
  sequence: Sequence,
  fps: number,
): Cut | null {
  const index = plan.sections.findIndex(({ id }) => id === sectionId);
  const section = plan.sections[index];
  const span =
    section &&
    sectionTimelineSpan(
      section,
      computeTimings(plan).bySection.get(sectionId),
      sequence,
    );
  if (!span) {
    return null;
  }
  const from = onFrame(span.start, fps);
  const to = onFrame(Math.min(span.end, lengthOf(sequence)), fps);
  return to > from
    ? {
        section: sectionId,
        label: section.title.trim() || `Section ${index + 1}`,
        from,
        to,
      }
    : null;
}

/**
 * Resolves the portion of the actual timeline video that already exists for `section`.
 * Returns `null` when no enabled timeline clips overlap the section's span so the UI shows nothing.
 */
export function resolveExistingSectionVideo(
  section: PlanSection,
  timing: SectionTiming | undefined,
  sequence: Sequence | undefined,
  assets: Map<string, Asset>,
): ExistingSectionVideo | null {
  if (!sequence || Object.keys(sequence.clips).length === 0) {
    return null;
  }
  const span = sectionTimelineSpan(section, timing, sequence);
  if (!span || span.end <= span.start) {
    return null;
  }
  const trackOrder = new Map(
    sequence.tracks.map((track, index) => [track.id, { track, index }]),
  );
  const overlapping = Object.values(sequence.clips)
    .filter(
      (clip) =>
        clip.enabled &&
        clip.start < span.end - 0.01 &&
        endOf(clip) > span.start + 0.01,
    )
    .sort((left, right) => left.start - right.start);

  if (overlapping.length === 0) {
    return null;
  }

  const visualClips = overlapping.filter(
    (clip) => trackOrder.get(clip.track)?.track.kind === "visual",
  );
  const mediaVisuals = visualClips.filter(
    (clip) =>
      clip.content.type === "media" &&
      (() => {
        const asset = assets.get(clip.content.asset);
        return (
          asset !== undefined &&
          (asset.kind === "video" || asset.kind === "image")
        );
      })(),
  );

  const frames: ExistingFrame[] = [];
  if (mediaVisuals.length > 0) {
    const sampleCount = Math.min(
      MAX_PREVIEW_FRAMES,
      Math.max(1, Math.round((span.end - span.start) / 2.5)),
    );
    for (let index = 0; index < sampleCount; index += 1) {
      const fraction = sampleCount === 1 ? 0.25 : (index + 0.5) / sampleCount;
      const timelineAt = settled(
        span.start + (span.end - span.start) * fraction,
      );
      const chosen =
        mediaVisuals
          .filter(
            (clip) => clip.start <= timelineAt && endOf(clip) >= timelineAt,
          )
          .sort(
            (a, b) =>
              (trackOrder.get(b.track)?.index ?? 0) -
              (trackOrder.get(a.track)?.index ?? 0),
          )[0] ?? mediaVisuals[Math.min(index, mediaVisuals.length - 1)];

      if (chosen && chosen.content.type === "media") {
        const asset = assets.get(chosen.content.asset);
        if (asset) {
          const offset = Math.max(0, timelineAt - chosen.start);
          const sourceAt =
            asset.kind === "video"
              ? settled(
                  chosen.content.source_in + offset * chosen.content.speed,
                )
              : 0;
          frames.push({
            asset,
            at: sourceAt,
            timelineAt,
            clipName: clipDisplayLabel(chosen),
          });
        }
      }
    }
  }

  const generatedLabels = visualClips
    .filter((clip) => clip.content.type === "generated")
    .map(clipDisplayLabel);

  return {
    start: span.start,
    end: span.end,
    duration: settled(span.end - span.start),
    clipCount: overlapping.length,
    frames,
    generatedLabels,
  };
}

/**
 * Combine the new-video description with the optional freeform length input.
 * Length stays freeform text and is appended directly to the user's prompt.
 */
export function composeInitialPrompt(
  description: string,
  length: string,
): string {
  const cleanDescription = description.trim();
  const cleanLength = length.trim();
  if (cleanDescription && cleanLength) {
    return `${cleanDescription}\n\nLength: ${cleanLength}`;
  }
  if (cleanLength) {
    return `Length: ${cleanLength}`;
  }
  return cleanDescription;
}

/** Derive a concise title from a freeform video description when the person leaves Name blank. */
export function titleFromPrompt(prompt: string): string {
  const firstLine = prompt
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean);
  if (!firstLine) {
    return "Untitled";
  }
  const cleaned = firstLine.replace(/^[#*\-\s]+/, "").trim();
  if (cleaned.length <= 44) {
    return cleaned;
  }
  const cut = cleaned.slice(0, 44);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > 16 ? cut.slice(0, lastSpace) : cut).trim();
}
