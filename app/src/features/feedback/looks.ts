import type { Reference } from "@/connection/api";
import type { IconName } from "@/components/ui/icon";
import { useAssets, useFiles } from "@/features/assets/assets";
import { REFERENCES } from "@/features/assets/tree";
import { isThere } from "@/features/feedback/references";
import { useComponents } from "@/features/library/components";
import { useDocument } from "@/features/video/video";
import { countLabel } from "@/lib/format";
import {
  colorOf,
  kindOf,
  type ClipKind,
  type Known,
  type LabelColor,
} from "@/timeline/labels";
import { timecode } from "@/timeline/time";

/** How something pointed at shows in a glance. */
export type Look = {
  icon: IconName;
  /** The fill behind its icon: the label a clip has on the timeline, so the two read as one thing. */
  tile: string;
  name: string;
  /** When it is; null for what has no time, or whose name says it. */
  time: string | null;
  /** Whether it is still in the video. */
  there: boolean;
};

const TILES: Record<LabelColor, string> = {
  blue: "bg-pastel-blue text-on-pastel",
  lilac: "bg-pastel-lilac text-on-pastel",
  rose: "bg-pastel-rose text-on-pastel",
  peach: "bg-pastel-peach text-on-pastel",
  butter: "bg-pastel-butter text-on-pastel",
  mint: "bg-pastel-mint text-on-pastel",
  sage: "bg-pastel-sage text-on-pastel",
  stone: "bg-pastel-stone text-on-pastel",
};
const PLAIN = "text-ink-muted";

const CLIP_ICONS: Record<ClipKind, IconName> = {
  video: "film",
  image: "image",
  audio: "waveform",
  title: "text",
  graphic: "graphic",
  sequence: "layers",
  missing: "warning",
};

const ICONS: Record<Reference["kind"], IconName> = {
  clip: "film",
  transition: "transition",
  track: "list",
  marker: "marker",
  asset: "file",
  moment: "clock",
  range: "scene",
};

/** What names and labels are worked out from, for a component inside an open video. */
export function useKnown(): Known {
  const document = useDocument();
  const { assets } = useAssets();
  // A message can point at a reference too.
  const references = useFiles(REFERENCES).assets;
  const { components } = useComponents();
  return {
    document,
    assets: new Map([...assets, ...references]),
    components,
  };
}

export function lookOf(reference: Reference, known: Known): Look {
  const { kind, id, sequence, start, label } = reference;
  const there = isThere(reference, known);
  const { fps } = known.document;
  const look: Look = {
    icon: ICONS[kind],
    tile: PLAIN,
    name: label,
    time:
      start === null || kind === "moment" || kind === "range"
        ? null
        : timecode(start, fps),
    there,
  };
  if (kind === "clip" && there) {
    const { clips, tracks } = known.document.sequences[sequence!];
    const clip = clips[id!];
    const track = tracks.find((each) => each.id === clip.track);
    return {
      ...look,
      icon: CLIP_ICONS[kindOf(clip, known)],
      tile: TILES[colorOf(clip, track, known)],
    };
  }
  if (kind === "asset" && there) {
    const file = known.assets.get(id!)!.kind;
    return { ...look, icon: file === "other" ? "file" : CLIP_ICONS[file] };
  }
  return look;
}

/** Several clips picked together, as one thing. */
export function lookOfMany(references: Reference[], known: Known): Look {
  const starts = references.map(({ start }) => start ?? 0);
  return {
    icon: "layers",
    tile: PLAIN,
    name: countLabel(references.length, "clip"),
    time: timecode(Math.min(...starts), known.document.fps),
    there: references.some((each) => isThere(each, known)),
  };
}

const MOST_CLIPS = 3;

/** References as chips show them, with a long run of clips as one. */
export function folded(references: Reference[]): Reference[][] {
  const runs: Reference[][] = [];
  for (const reference of references) {
    const last = runs.at(-1);
    const goesOn =
      last?.[0].kind === "clip" &&
      reference.kind === "clip" &&
      last[0].sequence === reference.sequence;
    if (goesOn) {
      last.push(reference);
    } else {
      runs.push([reference]);
    }
  }
  return runs.flatMap((run) =>
    run.length > MOST_CLIPS ? [run] : run.map((reference) => [reference]),
  );
}
