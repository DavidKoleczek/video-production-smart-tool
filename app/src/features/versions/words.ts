import type { Version } from "@/connection/api";
import type { PlanChange } from "@/features/plan/compare";
import type { Change } from "@/timeline/diff";

/** Short tag for a version, such as "v3". */
export const shortVersion = ({ number }: Version) => `v${number}`;

/** What a version is called where its number is not beside it. */
export const versionName = ({ number }: Version) => `Version ${number}`;

/** The label a version was given; null for one that only has its number. */
export const givenLabel = ({ number, label }: Version): string | null =>
  label === `Version ${number}` ? null : label;

/** The label a version was given, or its numbered name when unnamed. */
export const versionTitle = (version: Version): string =>
  givenLabel(version) ?? versionName(version);

/** What a change is, in words that can start a line: "Added, 2 s on Titles", "1.5 s earlier", or "Track removed". */
export function changeWords({
  what,
  change,
  detail,
}: Change | PlanChange): string {
  const words =
    what === "transition" ||
    what === "track" ||
    (what === "section" && change !== "changed")
      ? `${what} ${change}`
      : what === "marker"
        ? `marker ${change === "changed" ? detail : change}`
        : change === "changed"
          ? detail
          : `${change}, ${detail}`;
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
}

/** Who saved a version, in a sentence. */
export const byWhom = ({ author }: Version): string =>
  author.kind === "person" ? "by you" : `by ${author.name ?? "an agent"}`;

export const authorName = ({ author }: Version): string =>
  author.kind === "person" ? "You" : (author.name ?? "Agent");
