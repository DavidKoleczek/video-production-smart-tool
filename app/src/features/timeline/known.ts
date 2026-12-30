import type { Component } from "@/connection/api";
import { useAssets } from "@/features/assets/assets";
import { useComponents } from "@/features/library/components";
import { shown } from "@/features/timeline/state";
import { useStore } from "@/lib/store";
import type { Known } from "@/timeline/labels";

/** What names, labels, and pictures of clips are worked out from, in what the timeline shows. */
export function useKnown(): Known | null {
  const document = useStore(shown, (current) => current.document);
  const { assets, loaded, error } = useAssets();
  const library = useComponents();
  const { components } = library;
  // Before both are read, every clip would show as missing what it plays for a moment.
  const isRead =
    (loaded || error !== null) &&
    (components.size > 0 || library.error !== null);
  return document && isRead ? { document, assets, components } : null;
}

/** The transitions that can be put on a cut now. */
export function transitionsIn(components: Iterable<Component>): Component[] {
  return [...components].filter(
    ({ kind, problem }) => kind === "transition" && problem === null,
  );
}

/** The transition a press on a bare cut adds: a dissolve when the library has one. */
export function usualTransition(
  components: Iterable<Component>,
): Component | null {
  const transitions = transitionsIn(components);
  return (
    transitions.find(({ ref }) => /\/(cross-?)?(dissolve|fade)$/.test(ref)) ??
    transitions[0] ??
    null
  );
}
