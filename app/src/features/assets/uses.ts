import type { JsonValue, VideoDocument } from "../../connection/api.gen.ts";

/** A clip that plays or draws a file, and the part of it, in the file's own seconds. */
export type Use = { sequence: string; clip: string; from: number; to: number };

// A file that something draws with is taken for all of it.
const ALL = { from: 0, to: Number.MAX_SAFE_INTEGER };

/** Every text somewhere in a value, which for a file is its path. */
function textsIn(value: JsonValue | object): string[] {
  if (typeof value === "string") {
    return [value];
  }
  return value !== null && typeof value === "object"
    ? Object.values(value).flatMap(textsIn)
    : [];
}

/** The clips that use each file, by its path: those that play it, and those with a component that it is set on. */
export function usesOf({ sequences }: VideoDocument): Map<string, Use[]> {
  const uses = new Map<string, Use[]>();
  const add = (path: string, use: Use) =>
    uses.set(path, [...(uses.get(path) ?? []), use]);
  for (const [sequence, { clips }] of Object.entries(sequences)) {
    for (const [clip, each] of Object.entries(clips)) {
      const { content, duration, effects } = each;
      if (content.type === "media") {
        const { asset, source_in: from, speed } = content;
        add(asset, { sequence, clip, from, to: from + duration * speed });
      }
      const set = [
        ...(content.type === "generated" ? [content.params] : []),
        ...effects.map(({ params }) => params),
      ];
      for (const path of new Set(set.flatMap(textsIn))) {
        if (path.startsWith("assets/")) {
          add(path, { sequence, clip, ...ALL });
        }
      }
    }
  }
  return uses;
}
