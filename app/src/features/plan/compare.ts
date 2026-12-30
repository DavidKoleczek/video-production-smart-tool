import type { VideoDocument } from "../../connection/api.gen.ts";
import { readPlan } from "./plan.ts";
import type { PlanSection, VideoPlan } from "./types.ts";

/** One of the two plans that are compared. */
export type Side = "before" | "after";

export const otherSide = (side: Side): Side =>
  side === "before" ? "after" : "before";

/** What two lists have under the same id; null on the side that does not have it. */
export type Pair<Item> = {
  id: string;
  before: Item | null;
  after: Item | null;
  /** Where it is in each list. */
  from: number | null;
  to: number | null;
  /** Whether it was moved itself, rather than along with what was added or removed around it. */
  isMoved: boolean;
};

// What a section says, in the order its card has it. As in the library, how it is shown is not part of that.
const FIELDS = [
  ["title", "title"],
  ["duration", "length"],
  ["summary", "summary"],
  ["markerId", "scene"],
  ["transitionIn", "transition in"],
  ["onScreenText", "on-screen text"],
  ["assets", "assets"],
  ["narration", "narration"],
  ["bullets", "details"],
  ["transitionOut", "transition out"],
] as const satisfies [keyof PlanSection, string][];

export type SectionField = (typeof FIELDS)[number][0];

export type ComparedSection = Pair<PlanSection> & {
  /** Null when it is the same in both. */
  change: "added" | "removed" | "changed" | null;
  /** What it says other than it did. */
  fields: SectionField[];
};

/** A section that differs between two plans. */
export type PlanChange = {
  what: "section";
  id: string;
  change: "added" | "removed" | "changed";
  name: string;
  /** What is different, such as "length, narration". */
  detail: string;
};

export const isSame = (a: unknown, b: unknown) =>
  a === b || JSON.stringify(a) === JSON.stringify(b);

type Rise = { places: number[]; shift: number };

/**
 * The most of `moves` that are still in the order they were in, by where they were: the ones to take as having stayed.
 * Of as many, those whose places changed the least, so of two that swapped it is the other that is told as moved.
 */
function stayedOf(moves: { from: number; to: number }[]): Set<number> {
  const none: Rise = { places: [], shift: 0 };
  const better = (a: Rise, b: Rise) =>
    b.places.length > a.places.length ||
    (b.places.length === a.places.length && b.shift < a.shift)
      ? b
      : a;
  const rises: Rise[] = [];
  for (const { from, to } of moves) {
    const { places, shift } = rises
      .filter((rise) => rise.places.at(-1)! < from)
      .reduce(better, none);
    rises.push({
      places: [...places, from],
      shift: shift + Math.abs(to - from),
    });
  }
  return new Set(rises.reduce(better, none).places);
}

/** Both lists as one, in the order of `after`, with what it no longer has where that was. */
export function aligned<Item extends { id: string }>(
  before: Item[],
  after: Item[],
): Pair<Item>[] {
  const places = new Map(before.map(({ id }, index) => [id, index]));
  const stayed = stayedOf(
    after.flatMap(({ id }, to) => {
      const from = places.get(id);
      return from === undefined ? [] : [{ from, to }];
    }),
  );
  const pairs = after.map((item, to): Pair<Item> => {
    const from = places.get(item.id) ?? null;
    return {
      id: item.id,
      before: from === null ? null : before[from],
      after: item,
      from,
      to,
      isMoved: from !== null && !stayed.has(from),
    };
  });
  const kept = new Set(after.map(({ id }) => id));
  before.forEach((item, from) => {
    if (kept.has(item.id)) {
      return;
    }
    const previous = pairs.findLastIndex(
      (pair) => pair.from !== null && pair.from < from && !pair.isMoved,
    );
    pairs.splice(previous + 1, 0, {
      id: item.id,
      before: item,
      after: null,
      from,
      to: null,
      isMoved: false,
    });
  });
  return pairs;
}

export function comparedSections(
  before: VideoPlan,
  after: VideoPlan,
): ComparedSection[] {
  return aligned(before.sections, after.sections).map((pair) => {
    const { before: was, after: is } = pair;
    if (!was || !is) {
      return { ...pair, change: is ? "added" : "removed", fields: [] };
    }
    const fields = FIELDS.map(([field]) => field).filter(
      (field) => !isSame(was[field], is[field]),
    );
    return {
      ...pair,
      change: fields.length > 0 || pair.isMoved ? "changed" : null,
      fields,
    };
  });
}

/** What a section is called: its title, or its number when it has none. */
export const sectionName = (section: PlanSection, index: number): string =>
  section.title.trim() || `Section ${index + 1}`;

/** That a section was moved, and from where when its number is another. */
export const movedWords = ({ from, to }: ComparedSection): string =>
  from === null || from === to ? "moved" : `moved from ${from + 1}`;

/** The sections that differ, one change for each. */
export function changesOf(sections: ComparedSection[]): PlanChange[] {
  return sections.flatMap((section) => {
    const { id, before, after, from, to, change, fields, isMoved } = section;
    if (change === null) {
      return [];
    }
    const words = FIELDS.filter(([field]) => fields.includes(field)).map(
      ([, name]) => name,
    );
    return [
      {
        what: "section" as const,
        id,
        change,
        name: sectionName((after ?? before)!, (to ?? from)!),
        detail: (isMoved ? [movedWords(section), ...words] : words).join(", "),
      },
    ];
  });
}

/** What differs between the plans of two videos. */
export const planChangesBetween = (
  before: VideoDocument,
  after: VideoDocument,
): PlanChange[] =>
  isSame(before.meta.plan, after.meta.plan)
    ? []
    : changesOf(comparedSections(readPlan(before), readPlan(after)));
