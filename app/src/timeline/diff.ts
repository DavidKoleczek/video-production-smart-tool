import type { Clip, Sequence, VideoDocument } from "../connection/api.gen.ts";
import { nameOf, trackName, type Known } from "./labels.ts";
import { endOf, lengthLabel, sameFrame, settled } from "./time.ts";

/** One thing that differs between two versions of a sequence. */
export type Change = {
  what: "clip" | "transition" | "marker" | "track" | "video";
  id: string;
  change: "added" | "removed" | "changed";
  /** What it is called, in the version that has it. */
  name: string;
  /** What is different, such as "0.5 s shorter". */
  detail: string;
  /** Where to look at it, in seconds: in the newer version, or for something removed in the older one. */
  at: number;
};

const same = (a: unknown, b: unknown) =>
  a === b || JSON.stringify(a) === JSON.stringify(b);

function moment(seconds: number): string {
  return lengthLabel(Math.abs(settled(seconds)));
}

/** Words for how much earlier, later, shorter, or longer something is. */
function timeDetails(
  before: { start: number; duration: number },
  after: { start: number; duration: number },
  fps: number,
): string[] {
  const details: string[] = [];
  if (!sameFrame(before.start, after.start, fps)) {
    const by = after.start - before.start;
    details.push(`${moment(by)} ${by < 0 ? "earlier" : "later"}`);
  }
  if (!sameFrame(before.duration, after.duration, fps)) {
    const by = after.duration - before.duration;
    details.push(`${moment(by)} ${by < 0 ? "shorter" : "longer"}`);
  }
  return details;
}

/** Words for what changed on a clip, the most telling first. */
function clipDetails(
  before: Clip,
  after: Clip,
  names: (track: string) => string,
  fps: number,
): string[] {
  const details: string[] = [];
  if (before.track !== after.track) {
    details.push(`moved to ${names(after.track)}`);
  }
  details.push(...timeDetails(before, after, fps));
  const { content: from } = before;
  const { content: to } = after;
  if (from.type !== to.type) {
    details.push("other content");
  } else if (from.type === "media" && to.type === "media") {
    if (from.asset !== to.asset) {
      details.push("other file");
    } else if (from.source_in !== to.source_in) {
      details.push("other part of the file");
    }
    if (from.speed !== to.speed) {
      details.push(`speed ${to.speed}x`);
    }
  } else if (from.type === "generated" && to.type === "generated") {
    if (from.component !== to.component) {
      details.push("other component");
    } else if (!same(from.params, to.params)) {
      const ids = new Set([
        ...Object.keys(from.params),
        ...Object.keys(to.params),
      ]);
      const changed = [...ids].filter(
        (id) => !same(from.params[id], to.params[id]),
      );
      details.push(changed.map((id) => id.replaceAll("_", " ")).join(", "));
    }
  }
  if (!same(before.layout, after.layout)) {
    details.push("layout");
  }
  if (!same(before.sound, after.sound)) {
    details.push("sound");
  }
  if (!same(before.effects, after.effects)) {
    details.push("effects");
  }
  if (before.enabled !== after.enabled) {
    details.push(after.enabled ? "turned on" : "turned off");
  }
  if (before.name !== after.name || before.color !== after.color) {
    details.push("label");
  }
  if (details.length === 0 && !same(before, after)) {
    details.push("changed");
  }
  return details;
}

/** Each id of either record, with what it is in both. */
function paired<Item>(
  before: Record<string, Item>,
  after: Record<string, Item>,
): [string, Item | undefined, Item | undefined][] {
  return [...new Set([...Object.keys(after), ...Object.keys(before)])].map(
    (id) => [id, before[id], after[id]],
  );
}

/** What differs from `before` to `after` in the sequence `id`, in the order it plays. */
export function changesIn(
  before: VideoDocument,
  after: VideoDocument,
  id: string,
  known: Omit<Known, "document">,
): Change[] {
  const none: Sequence = {
    name: null,
    tracks: [],
    clips: {},
    transitions: {},
    markers: {},
  };
  const old = before.sequences[id] ?? none;
  const now = after.sequences[id] ?? none;
  const { fps } = after;
  const changes: Change[] = [];
  const trackNamed = (sequence: Sequence) => (track: string) => {
    const found = sequence.tracks.find((each) => each.id === track);
    return found ? trackName(found, sequence.tracks) : track;
  };

  for (const [clip, was, is] of paired(old.clips, now.clips)) {
    const name = is
      ? nameOf(is, { ...known, document: after })
      : nameOf(was!, { ...known, document: before });
    if (!was || !is) {
      const { track, start, duration } = (is ?? was)!;
      changes.push({
        what: "clip",
        id: clip,
        change: is ? "added" : "removed",
        name,
        detail: `${lengthLabel(duration)} ${is ? "on" : "from"} ${trackNamed(is ? now : old)(track)}`,
        at: start,
      });
      continue;
    }
    const details =
      was === is ? [] : clipDetails(was, is, trackNamed(now), fps);
    if (details.length > 0) {
      changes.push({
        what: "clip",
        id: clip,
        change: "changed",
        name,
        detail: details.join(", "),
        at: is.start,
      });
    }
  }

  const cutOf = (sequence: Sequence, transition: string) => {
    const { left, right } = sequence.transitions[transition];
    return right && right in sequence.clips
      ? sequence.clips[right].start
      : left && left in sequence.clips
        ? endOf(sequence.clips[left])
        : 0;
  };
  for (const [transition, was, is] of paired(
    old.transitions,
    now.transitions,
  )) {
    if (same(was, is)) {
      continue;
    }
    const { component, duration } = (is ?? was)!;
    changes.push({
      what: "transition",
      id: transition,
      change: !was ? "added" : !is ? "removed" : "changed",
      name: known.components.get(component)?.title ?? component,
      detail: lengthLabel(duration),
      at: cutOf(is ? now : old, transition),
    });
  }

  for (const [marker, was, is] of paired(old.markers, now.markers)) {
    if (!same(was, is)) {
      changes.push({
        what: "marker",
        id: marker,
        change: !was ? "added" : !is ? "removed" : "changed",
        name: (is ?? was)!.label || "Marker",
        detail:
          was && is
            ? timeDetails(was, is, fps).join(", ") || "label"
            : "marker",
        at: (is ?? was)!.start,
      });
    }
  }

  const tracks = (sequence: Sequence) =>
    Object.fromEntries(sequence.tracks.map((track) => [track.id, track]));
  for (const [track, was, is] of paired(tracks(old), tracks(now))) {
    if (!same(was, is)) {
      changes.push({
        what: "track",
        id: track,
        change: !was ? "added" : !is ? "removed" : "changed",
        name: trackNamed(is ? now : old)(track),
        detail: "track",
        at: 0,
      });
    }
  }

  if (
    before.title !== after.title ||
    before.fps !== after.fps ||
    !same(before.canvas, after.canvas)
  ) {
    changes.push({
      what: "video",
      id: "video",
      change: "changed",
      name: after.title,
      detail: "title, size, or frame rate",
      at: 0,
    });
  }
  return changes.toSorted((a, b) => a.at - b.at);
}
