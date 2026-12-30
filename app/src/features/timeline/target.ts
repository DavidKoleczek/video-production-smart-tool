import type { Cut } from "@/features/editor/changes";
import { select, selectedClips } from "@/features/editor/editor";
import type { At } from "@/features/timeline/pointer";
import { hitOf } from "@/features/timeline/pressing";
import { cutsNow, shown } from "@/features/timeline/state";

/** What a menu was asked for on. */
export type MenuTarget =
  | { on: "clip"; id: string }
  | { on: "cut"; cut: Cut }
  | { on: "transition"; id: string }
  | { on: "marker"; id: string }
  | { on: "track"; id: string }
  | { on: "lane"; track: string | null; time: number }
  | { on: "ruler" };

/** What is under the pointer, or has the focus when the menu is asked for by a key, as what its menu is about. */
export function targetOf(event: MouseEvent, at: At): MenuTarget {
  const element = event.target instanceof Element ? event.target : null;
  const named = (what: "marker" | "track" | "clip" | "transition") =>
    element
      ?.closest<HTMLElement>(`[data-${what}]`)
      ?.getAttribute(`data-${what}`);
  const marker = named("marker");
  if (marker) {
    select("marker", [marker]);
    return { on: "marker", id: marker };
  }
  const track = named("track");
  if (track) {
    select("track", [track]);
    return { on: "track", id: track };
  }
  if (element?.closest("[aria-label=Ruler]")) {
    return { on: "ruler" };
  }
  // A key asks at the middle of what has the focus, which something else may be over.
  const isByKey = event.button !== 2;
  const focused = isByKey ? named("clip") : null;
  const hit = focused
    ? ({ what: "clip", id: focused, zone: "body" } as const)
    : hitOf(at);
  const { sequence } = shown.get();
  if (hit.what === "transition") {
    select("transition", [hit.id]);
    return { on: "transition", id: hit.id };
  }
  if (hit.what === "cut") {
    const cut = cutsNow().find(
      ({ left, right }) => left === hit.left && right === hit.right,
    );
    if (cut) {
      return { on: "cut", cut };
    }
  }
  if (hit.what === "clip" || hit.what === "cut") {
    const id =
      hit.what === "clip"
        ? hit.id
        : at.time < sequence.clips[hit.right].start
          ? hit.left
          : hit.right;
    if (!selectedClips().includes(id)) {
      select("clips", [id]);
    }
    return { on: "clip", id };
  }
  return {
    on: "lane",
    track: hit.what === "lane" ? hit.track : null,
    time: at.time,
  };
}
