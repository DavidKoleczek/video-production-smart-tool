import type {
  Fork,
  Version,
  VersionHistory,
} from "../../connection/api.gen.ts";

/** A version in the graph, with the lines that are drawn beside it. Lane 0 is the line being worked on. */
export type Row = {
  version: Version;
  lane: number;
  /** Whether its line goes on over it, to a newer version or to the work since, and under it, to an older one. */
  above: boolean;
  below: boolean;
  /** The lanes whose lines pass it by. */
  passing: number[];
  /** The lanes that started from it, whose lines end here. */
  joining: number[];
  /** The forks it is the newest version of. */
  heads: Fork[];
};

export type Graph = { rows: Row[]; lanes: number };

/** Another fork that diverged from a version on the current fork's lineage. */
export type BranchOff = {
  fork: Fork;
  head: Version;
  /** Whether the fork's newest version is an unreviewed agent proposal. */
  isProposal: boolean;
};

/** The newest version of the fork being worked on. */
export function headOf({ versions, forks, current }: VersionHistory) {
  const head = forks.find(({ id }) => id === current)?.head;
  return versions.find(({ id }) => id === head) ?? null;
}

// What the versions call the file of the document.
const DOCUMENT = "video.json";

/** Whether two versions are of the same video, file for file. */
export function isAlike(a: Version, b: Version): boolean {
  const paths = Object.keys(a.files);
  return (
    paths.length === Object.keys(b.files).length &&
    paths.every((path) => a.files[path] === b.files[path])
  );
}

/** Whether two versions have the same components of the video's own, file for file. */
export function hasSameComponents(a: Version, b: Version): boolean {
  return isAlike(
    { ...a, files: { ...a.files, [DOCUMENT]: "" } },
    { ...b, files: { ...b.files, [DOCUMENT]: "" } },
  );
}

/** Whether there is something that discarding takes back, which leaves the title and the plan as they are. */
export const isDiscardable = ({ unsaved_parts }: VersionHistory): boolean =>
  unsaved_parts.some((part) => part !== "plan");

/** Whether `version` is one the fork being worked on came from, rather than on a line of its own. */
export function isBehind(history: VersionHistory, version: string): boolean {
  const known = new Map(history.versions.map((each) => [each.id, each]));
  for (let at = headOf(history); at; at = known.get(at.parent ?? "") ?? null) {
    if (at.id === version) {
      return true;
    }
  }
  return false;
}

/** The versions on the current fork's own line, newest first. Without `automatic`, automatic ones are hidden except head. */
export function lineageOf(
  history: VersionHistory,
  automatic: boolean,
): Version[] {
  const known = new Map(history.versions.map((each) => [each.id, each]));
  const head = headOf(history);
  const line: Version[] = [];
  for (let at = head; at; at = known.get(at.parent ?? "") ?? null) {
    if (automatic || !at.automatic || at.id === head?.id) {
      line.push(at);
    }
  }
  return line;
}

/**
 * The parent to diff `version` against: its direct parent when `automatic` is shown, or the nearest older visible
 * ancestor when automatic snapshots are hidden so edits inside hidden snapshots are not lost from summaries.
 */
export function comparisonParentOf(
  history: VersionHistory,
  version: Version,
  automatic: boolean,
): Version | null {
  const known = new Map(history.versions.map((each) => [each.id, each]));
  const forkHeads = new Set(history.forks.map(({ head }) => head));
  let at = known.get(version.parent ?? "") ?? null;
  if (automatic) {
    return at;
  }
  while (at && at.automatic && !forkHeads.has(at.id)) {
    at = known.get(at.parent ?? "") ?? null;
  }
  return at;
}

/**
 * Counts how many hidden automatic snapshots sit directly below each visible version on the current fork's lineage.
 */
export function skippedAutoBetween(
  history: VersionHistory,
  visible: Version[],
): Map<string, number> {
  const known = new Map(history.versions.map((each) => [each.id, each]));
  const counts = new Map<string, number>();
  for (let index = 0; index < visible.length - 1; index += 1) {
    const current = visible[index];
    const next = visible[index + 1];
    let skipped = 0;
    for (
      let at = known.get(current.parent ?? "") ?? null;
      at && at.id !== next.id;
      at = known.get(at.parent ?? "") ?? null
    ) {
      if (at.automatic) {
        skipped += 1;
      }
    }
    if (skipped > 0) {
      counts.set(current.id, skipped);
    }
  }
  return counts;
}

/**
 * Maps each visible version on the current fork's lineage to any other forks that branched off from it (or from a
 * hidden automatic snapshot directly above it).
 */
export function branchesOnLineage(
  history: VersionHistory,
  visible: Version[],
): Map<string, BranchOff[]> {
  const known = new Map(history.versions.map((each) => [each.id, each]));
  const visibleIds = new Set(visible.map(({ id }) => id));
  const head = headOf(history);

  // Map every ancestor on the active fork (visible or hidden) to the nearest visible ancestor at or below it.
  const fullLineage: Version[] = [];
  for (let at = head; at; at = known.get(at.parent ?? "") ?? null) {
    fullLineage.push(at);
  }
  const anchorOf = new Map<string, string>();
  let lastVisible: string | null = null;
  for (let index = fullLineage.length - 1; index >= 0; index -= 1) {
    const each = fullLineage[index];
    if (visibleIds.has(each.id)) {
      lastVisible = each.id;
    }
    if (lastVisible !== null) {
      anchorOf.set(each.id, lastVisible);
    }
  }

  const byAnchor = new Map<string, BranchOff[]>();
  for (const fork of history.forks) {
    if (fork.id === history.current) {
      continue;
    }
    const forkHead = known.get(fork.head);
    if (!forkHead) {
      continue;
    }
    let anchor: string | null = null;
    for (
      let at: Version | null = forkHead;
      at;
      at = known.get(at.parent ?? "") ?? null
    ) {
      const found = anchorOf.get(at.id);
      if (found) {
        anchor = found;
        break;
      }
    }
    if (!anchor) {
      continue;
    }
    const isTaken = history.versions.some(
      (each) => each !== forkHead && isAlike(each, forkHead),
    );
    const isProposal = forkHead.author.kind === "agent" && !isTaken;
    const list = byAnchor.get(anchor) ?? [];
    list.push({ fork, head: forkHead, isProposal });
    byAnchor.set(anchor, list);
  }
  return byAnchor;
}

/** Display name of the fork a version was saved on, or null if unknown. */
export function forkNameOf(
  history: VersionHistory,
  version: Version,
): string | null {
  return history.forks.find(({ id }) => id === version.fork)?.name ?? null;
}

/** Other forks whose newest version is an unreviewed agent proposal not yet identical to another version. */
export function proposalsOf(
  history: VersionHistory,
): { fork: Fork; version: Version }[] {
  const known = new Map(history.versions.map((each) => [each.id, each]));
  return history.forks.flatMap((fork) => {
    if (fork.id === history.current) {
      return [];
    }
    const version = known.get(fork.head);
    if (!version || version.author.kind !== "agent") {
      return [];
    }
    const isTaken = history.versions.some(
      (each) => each !== version && isAlike(each, version),
    );
    return isTaken ? [] : [{ fork, version }];
  });
}

/**
 * The versions from the newest to the oldest, with a lane for each line of them. The line being worked on comes first and
 * goes all the way down; every other one takes the nearest free lane down to where it left another. Without
 * `automatic`, those the tool saved are left out but where a fork's newest is one, and the lines go past them.
 */
export function graphOf(
  { versions, forks, current }: VersionHistory,
  automatic: boolean,
): Graph {
  const known = new Map(versions.map((each) => [each.id, each]));
  const shows = (version: Version) =>
    automatic ||
    !version.automatic ||
    forks.some(({ head }) => head === version.id);
  const parentOf = (version: Version): Version | null => {
    let parent = known.get(version.parent ?? "") ?? null;
    while (parent && !shows(parent)) {
      parent = known.get(parent.parent ?? "") ?? null;
    }
    return parent;
  };

  const ordered = versions
    .filter(shows)
    .toSorted((a, b) => b.number - a.number);
  const place = new Map(ordered.map(({ id }, index) => [id, index]));
  const lanes = new Map<string, number>();
  // The rows each lane is taken from and to, so a line that ended leaves its lane to another.
  const taken: [number, number][][] = [];
  // Each line's last version, and the one of another line it left from.
  const ends: { lane: number; from: number; to: number; joins: boolean }[] = [];

  const newest = (fork: Fork) => known.get(fork.head)?.number ?? 0;
  const starts = forks
    .toSorted(
      (a, b) =>
        Number(b.id === current) - Number(a.id === current) ||
        newest(b) - newest(a),
    )
    .map(({ head }) => known.get(head) ?? null);
  for (const start of starts) {
    if (!start || lanes.has(start.id)) {
      continue;
    }
    const line: Version[] = [];
    let next: Version | null = start;
    while (next && !lanes.has(next.id)) {
      line.push(next);
      next = parentOf(next);
    }
    const from = place.get(start.id)!;
    const to = place.get((next ?? line.at(-1)!).id)!;
    let lane = 0;
    while (taken[lane]?.some(([top, bottom]) => from <= bottom && top <= to)) {
      lane += 1;
    }
    (taken[lane] ??= []).push([from, to]);
    ends.push({ lane, from, to, joins: next !== null });
    for (const { id } of line) {
      lanes.set(id, lane);
    }
  }

  const rows = ordered.map((version, index): Row => {
    const lane = lanes.get(version.id) ?? 0;
    const others = ends.filter((line) => line.lane !== lane);
    const own = ends.find(
      (line) => line.lane === lane && line.from <= index && index <= line.to,
    );
    return {
      version,
      lane,
      above: own !== undefined && own.from < index,
      below: own !== undefined && index < own.to,
      passing: others
        .filter(({ from, to }) => from < index && index < to)
        .map((line) => line.lane),
      joining: others
        .filter(({ to, joins }) => joins && to === index)
        .map((line) => line.lane),
      heads: forks.filter(({ head }) => head === version.id),
    };
  });
  return { rows, lanes: Math.max(1, taken.length) };
}
