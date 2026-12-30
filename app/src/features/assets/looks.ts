import type { IconName } from "@/components/ui/icon";
import type { AssetKind } from "@/features/assets/tree";

export const KIND_ICONS: Record<AssetKind, IconName> = {
  video: "film",
  image: "image",
  audio: "waveform",
  other: "file",
};

/** How far from the left an entry of the tree starts, and how much further one in a folder does, in pixels. */
export const EDGES = { list: 8, details: 6, grid: 6 };
export const INDENTS = { list: 16, details: 12, grid: 12 };
