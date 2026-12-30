import type { Clip, Sequence, Track } from "@/connection/api";
import type { Facts } from "@/features/timeline/ClipFace";
import { hasSound } from "@/features/timeline/state";
import type { Kind } from "@/timeline/edits";
import { colorOf, kindOf, nameOf, type Known } from "@/timeline/labels";
import { isHeard } from "@/timeline/sound";

/** Whether nothing on a track shows, or nothing on it is heard. */
export function isTrackOff(track: Track, sequence: Sequence): boolean {
  return track.kind === "visual" ? track.hidden : !isHeard(track, sequence);
}

export function factsOf(
  clip: Clip,
  track: Track | undefined,
  trackKind: Kind,
  sequence: Sequence,
  known: Known,
  problem: string | null,
): Facts {
  const kind = kindOf(clip, known);
  const { content } = clip;
  const component =
    content.type === "generated"
      ? known.components.get(content.component)
      : undefined;
  const name = nameOf(clip, known);
  const missing =
    kind !== "missing"
      ? null
      : (component?.problem ??
        (content.type === "media" ? "File is missing" : "Missing"));
  return {
    name,
    kind,
    color: colorOf(clip, track, known),
    asset:
      content.type === "media"
        ? (known.assets.get(content.asset) ?? null)
        : null,
    trackKind,
    nested:
      content.type === "sequence"
        ? (known.document.sequences[content.sequence] ?? null)
        : null,
    subtitle: component && component.title !== name ? component.title : null,
    isOff:
      !clip.enabled || (track !== undefined && isTrackOff(track, sequence)),
    isLocked: track?.locked ?? false,
    isHeard: hasSound(clip) && !clip.sound.muted,
    problem: missing ?? problem,
  };
}

/** Whether two sets of facts look the same, though one was worked out after the other. */
export function isSameFacts(a: Facts, b: Facts): boolean {
  return (Object.keys(a) as (keyof Facts)[]).every((key) => a[key] === b[key]);
}
