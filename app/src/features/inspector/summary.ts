import type { Asset } from "../../connection/api.gen.ts";
import type { ClipKind } from "../../timeline/labels.ts";

export const CLIP_KIND_LABELS: Record<ClipKind, string> = {
  video: "Video clip",
  image: "Image clip",
  audio: "Audio clip",
  title: "Title clip",
  graphic: "Graphic clip",
  sequence: "Sequence clip",
  missing: "Missing clip",
};

const SHORT_KIND: Record<ClipKind, string> = {
  video: "video",
  image: "image",
  audio: "audio",
  title: "title",
  graphic: "graphic",
  sequence: "sequence",
  missing: "missing",
};

export const ASSET_KIND_LABELS: Record<Asset["kind"], string> = {
  video: "Video file",
  image: "Image file",
  audio: "Audio file",
  other: "File",
};

/** A compact breakdown of a multi-clip selection, such as "2 video, 1 title · V1, V2". */
export function clipSelectionSummary(
  kinds: ClipKind[],
  trackTags: string[],
): string {
  const counts = new Map<ClipKind, number>();
  for (const kind of kinds) {
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  const kindEntries = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const kindText =
    kindEntries.length === 1
      ? capitalize(SHORT_KIND[kindEntries[0][0]])
      : kindEntries
          .map(([kind, count]) => `${count} ${SHORT_KIND[kind]}`)
          .join(", ");

  const uniqueTracks = [...new Set(trackTags.filter(Boolean))];
  const trackText =
    uniqueTracks.length <= 3
      ? uniqueTracks.join(", ")
      : `${uniqueTracks.slice(0, 2).join(", ")} +${uniqueTracks.length - 2}`;

  return [kindText, trackText].filter(Boolean).join(" · ");
}

function capitalize(word: string): string {
  return word.length > 0 ? word[0].toUpperCase() + word.slice(1) : word;
}

/** A signed number, such as "+3.5", "0", or "-6", for gain and similar bipolar values. */
export function formatSigned(value: number): string {
  return value > 0 ? `+${value}` : String(value);
}
