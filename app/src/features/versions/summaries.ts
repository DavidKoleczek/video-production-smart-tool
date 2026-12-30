import type { Change } from "../../timeline/diff.ts";
import { lengthLabel } from "../../timeline/time.ts";

/** What is said of a change, whether it is on the timeline or in the plan. */
type Told = Pick<Change, "change" | "name" | "detail">;

export type ChangeCounts = {
  added: number;
  changed: number;
  removed: number;
};

/** Counts added, edited, and removed entries in a list of changes. */
export function countChanges(changes: Told[]): ChangeCounts {
  let added = 0;
  let changed = 0;
  let removed = 0;
  for (const item of changes) {
    if (item.change === "added") {
      added += 1;
    } else if (item.change === "removed") {
      removed += 1;
    } else {
      changed += 1;
    }
  }
  return { added, changed, removed };
}

/** Compact count summary such as "2 added · 1 edited". */
export function formatChangeCounts(counts: ChangeCounts): string {
  const parts: string[] = [];
  if (counts.added > 0) {
    parts.push(`${counts.added} added`);
  }
  if (counts.changed > 0) {
    parts.push(`${counts.changed} edited`);
  }
  if (counts.removed > 0) {
    parts.push(`${counts.removed} removed`);
  }
  return parts.join(" · ");
}

const MAX_NAMED_LINE = 56;

/**
 * Plain one-line summary of what changed in a version compared to its parent, naming specific clips when only one or
 * two things changed and falling back to counts for larger edits.
 */
export function summarizeChanges(
  changes: Told[],
  options: {
    hasParent: boolean;
    /** Whether the files of components changed, which `changes` has nothing of. */
    components?: boolean;
    clipCount?: number;
  },
): string {
  if (!options.hasParent) {
    if (options.clipCount && options.clipCount > 0) {
      return `Initial video · ${options.clipCount} ${options.clipCount === 1 ? "clip" : "clips"}`;
    }
    return "Initial video";
  }
  if (changes.length === 0) {
    return options.components ? "Updated components" : "No timeline changes";
  }
  if (changes.length === 1) {
    const [only] = changes;
    if (only.change === "added") {
      return `Added ${only.name}`;
    }
    if (only.change === "removed") {
      return `Removed ${only.name}`;
    }
    return `${only.name} (${only.detail})`;
  }
  if (changes.length === 2) {
    const [first, second] = changes;
    let named: string;
    if (first.change === "added" && second.change === "added") {
      named = `Added ${first.name}, ${second.name}`;
    } else if (first.change === "removed" && second.change === "removed") {
      named = `Removed ${first.name}, ${second.name}`;
    } else if (first.change === "changed" && second.change === "changed") {
      named = `Edited ${first.name}, ${second.name}`;
    } else {
      const verb = (item: Told) =>
        item.change === "added"
          ? `Added ${item.name}`
          : item.change === "removed"
            ? `Removed ${item.name}`
            : `edited ${item.name}`;
      const lead = verb(first);
      const tail = verb(second);
      named = `${lead.charAt(0).toUpperCase()}${lead.slice(1)}, ${tail.charAt(0).toLowerCase()}${tail.slice(1)}`;
    }
    if (named.length <= MAX_NAMED_LINE) {
      return named;
    }
  }
  return formatChangeCounts(countChanges(changes));
}

/** Signed duration change from `before` to `after`, such as "+4 s" or "-1.5 s"; null when equal. */
export function signedDelta(before: number, after: number): string | null {
  const diff = after - before;
  if (Math.abs(diff) < 0.02) {
    return null;
  }
  return `${diff > 0 ? "+" : "-"}${lengthLabel(Math.abs(diff))}`;
}

/** Direction-explicit sentence comparing lengths from `before` to `after`, such as "Current is 6.5 s longer". */
export function lengthComparison(
  before: number,
  after: number,
  afterLabel: string,
): string | null {
  const diff = after - before;
  if (Math.abs(diff) < 0.02) {
    return null;
  }
  return `${afterLabel} is ${lengthLabel(Math.abs(diff))} ${diff > 0 ? "longer" : "shorter"}`;
}
