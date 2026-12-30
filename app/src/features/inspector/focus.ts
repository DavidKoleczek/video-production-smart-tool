import type { Clip, Parameter } from "@/connection/api";
import { expanded, openPane } from "@/features/editor/ui";
import { componentsNow } from "@/features/library/components";
import { createStore } from "@/lib/store";

/** The clip whose words are to be written next, which the inspector goes to; `seq` tells one asking from the next. */
export const wanted = createStore<{ clip: string; seq: number } | null>(null);
/** Clips that just received an effect, so an open inspector switches to their Effects tab. */
export const wantedEffects = createStore<{
  clips: string[];
  seq: number;
} | null>(null);

let seq = 0;

/** The parameter that holds the words a clip shows; undefined for one that shows none. */
export function textOf(parameters: Parameter[]): Parameter | undefined {
  return parameters.find(({ type }) => type === "text");
}

export function hasText(clip: Clip | undefined): boolean {
  return (
    clip?.content.type === "generated" &&
    textOf(componentsNow().get(clip.content.component)?.params ?? []) !==
      undefined
  );
}

/** Put the cursor in the words of a clip, in the inspector, which opens for it. */
export function focusText(clip: string) {
  expanded.set(false);
  openPane("inspector");
  wanted.set({ clip, seq: (seq += 1) });
}

/** Bring the inspector's Effects tab forward when effects are applied to `clips`. */
export function focusEffects(clips: string[]) {
  if (clips.length > 0) {
    wantedEffects.set({ clips, seq: (seq += 1) });
  }
}

let taken = 0;

/** Whether the words of `clip` were asked for and nobody went to them yet, which is true only once. */
export function takeWanted(clip: string): boolean {
  const current = wanted.get();
  if (current?.clip !== clip || current.seq === taken) {
    return false;
  }
  taken = current.seq;
  return true;
}

let takenTextTab = 0;

/** Consumes a pending text-focus request for tab switching without consuming the input focus itself. */
export function takeTextTab(clip: string): boolean {
  const current = wanted.get();
  if (current?.clip !== clip || current.seq === takenTextTab) {
    return false;
  }
  takenTextTab = current.seq;
  return true;
}

let takenEffectsTab = 0;

/** Consumes a pending effects-focus request when any of `ids` just received an effect. */
export function takeEffectsTab(ids: string[]): boolean {
  const current = wantedEffects.get();
  if (
    current === null ||
    current.seq === takenEffectsTab ||
    !ids.some((id) => current.clips.includes(id))
  ) {
    return false;
  }
  takenEffectsTab = current.seq;
  return true;
}
