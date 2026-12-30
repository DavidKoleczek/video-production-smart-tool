import type { IconName } from "@/components/ui/icon";
import type { ClipKind, LabelColor } from "@/timeline/labels";

export const FILLS: Record<LabelColor, string> = {
  blue: "bg-pastel-blue",
  lilac: "bg-pastel-lilac",
  rose: "bg-pastel-rose",
  peach: "bg-pastel-peach",
  butter: "bg-pastel-butter",
  mint: "bg-pastel-mint",
  sage: "bg-pastel-sage",
  stone: "bg-pastel-stone",
};

export const COLORS = Object.keys(FILLS) as LabelColor[];

export const KIND_ICONS: Record<ClipKind, IconName> = {
  video: "film",
  image: "image",
  audio: "waveform",
  title: "text",
  graphic: "graphic",
  sequence: "layers",
  missing: "warning",
};

export const KIND_NAMES: Record<ClipKind, string> = {
  video: "video",
  image: "image",
  audio: "audio",
  title: "title",
  graphic: "graphic",
  sequence: "sequence",
  missing: "missing file or component",
};
