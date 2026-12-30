import type { IconName } from "@/components/ui/icon";
import type { Component } from "@/connection/api";
import { applyHere } from "@/features/editor/changes";
import { say } from "@/features/editor/ui";
import type { Kind } from "@/features/library/sections";
import { video } from "@/features/video/video";
import { createStore } from "@/lib/store";

/** How the person has the library before them. It stays as they go to the files and back. */
type Looking = {
  kind: Kind;
  query: string;
  /** The component whose particulars show, by its ref. */
  picked: string | null;
};

const START: Looking = { kind: "generator", query: "", picked: null };

export const looking = createStore<Looking>(START);

export const look = (next: Partial<Looking>) =>
  looking.set((current) => ({ ...current, ...next }));

let owner: string | null = null;
video.subscribe(() => {
  const id = video.get()?.id ?? null;
  if (id !== owner) {
    owner = id;
    looking.set(START);
  }
});

/** Use a component where the person is, or say what it needs first. */
export function apply(component: Component) {
  const missing = component.problem
    ? "Fix what is wrong with this component before you use it."
    : applyHere(component);
  if (missing) {
    say(missing);
  }
}

const CATEGORY_ICONS: Record<string, IconName> = {
  Titles: "text",
  "Shapes and backgrounds": "shape",
  "Motion graphics": "graphic",
  Animation: "draw",
  Planning: "scene",
};

/** What stands for a component where its picture cannot. */
export function iconOf({
  kind,
  medium,
  category,
  problem,
}: Component): IconName {
  if (problem !== null) {
    return "warning";
  }
  if (medium === "sound") {
    return "waveform";
  }
  return kind === "generator"
    ? (CATEGORY_ICONS[category ?? ""] ?? "graphic")
    : kind;
}
