import type { Problem } from "../../connection/api.gen.ts";
import type { StageProblem } from "../../stage/protocol.ts";

/** Something that is wrong with the video, and what it is about when that can be picked. */
export type Trouble = {
  key: string;
  message: string;
  target: { kind: Kind; sequence: string; id: string } | null;
};

type Kind = "clips" | "transition" | "track";

const KINDS = {
  clips: "clips",
  transitions: "transition",
  tracks: "track",
} as const;

/** What a problem's path, such as `sequences.main.clips.title.start`, is in. */
function targetOf(where: string): Trouble["target"] {
  const match = /^sequences\.([^.]+)\.(clips|transitions|tracks)\.([^.]+)/.exec(
    where,
  );
  return match
    ? {
        kind: KINDS[match[2] as keyof typeof KINDS],
        sequence: match[1],
        id: match[3],
      }
    : null;
}

/**
 * What the stage cannot draw, and then what does not hold together in the document. Of a clip that both name only what
 * the stage says stays, since that says what a person sees.
 */
export function troublesOf(
  problems: Problem[],
  drawn: StageProblem[],
  sequence: string,
  kindOf: (id: string) => Kind,
): Trouble[] {
  const seen = drawn.map(({ id, message }): Trouble => ({
    key: `${id} ${message}`,
    message,
    target: { kind: kindOf(id), sequence, id },
  }));
  const isSeen = (target: Trouble["target"]) =>
    target !== null &&
    seen.some(
      (each) =>
        each.target?.id === target.id &&
        each.target.sequence === target.sequence,
    );
  return [
    ...seen,
    ...problems
      // The plan does not show in the picture.
      .filter(({ where }) => !where.startsWith("meta."))
      .map(({ where, message }): Trouble => ({
        key: `${where} ${message}`,
        message,
        target: targetOf(where),
      }))
      .filter(({ target }) => !isSeen(target)),
  ];
}
