import type {
  Clip,
  Marker,
  Sequence,
  Track,
  Transition,
  VideoDocument,
} from "../connection/api.gen.ts";
import { shifted } from "./animate.ts";
import {
  endOf,
  exactRate,
  frameAt,
  frameLength,
  lengthOf,
  onFrame,
  sameFrame,
  settled,
  timeOf,
} from "./time.ts";

/** What an edit goes by beside the sequence itself. */
export type Rules = {
  fps: number;
  /** How long a clip's source is, in the source's own seconds; null for one with no end, such as a picture. */
  sourceLength: (clip: Clip) => number | null;
};

export type Kind = Track["kind"];
export type Edge = "start" | "end";

/** An edit that makes clips, and the ids it gave them. */
export type Made = { sequence: Sequence; ids: string[] };

/** Clips held apart from a sequence, as on the clipboard. */
export type Held = {
  clips: { id: string; kind: Kind; clip: Clip }[];
  transitions: Transition[];
};

const SLUG_LENGTH = 48;

/** `text` as an id: lowercase words with hyphens between. */
export function slug(text: string, fallback = "clip"): string {
  const made = text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, SLUG_LENGTH)
    .replace(/^-+|-+$/g, "");
  return made || fallback;
}

/** `wanted` as an id nothing in `taken` has, with a number after it when it is. */
export function freeId(
  taken: Record<string, unknown>,
  wanted: string,
  fallback = "clip",
): string {
  const base = slug(wanted, fallback);
  if (!(base in taken)) {
    return base;
  }
  const stem = base.replace(/-\d+$/, "");
  let number = 2;
  while (`${stem}-${number}` in taken) {
    number += 1;
  }
  return `${stem}-${number}`;
}

export function tracksOf(sequence: Sequence, kind: Kind): Track[] {
  return sequence.tracks.filter((track) => track.kind === kind);
}

export function trackOf(sequence: Sequence, clip: Clip): Track | undefined {
  return sequence.tracks.find((track) => track.id === clip.track);
}

/** The clips of a track, in the order they play. */
export function clipsOn(sequence: Sequence, track: string): [string, Clip][] {
  return Object.entries(sequence.clips)
    .filter(([, clip]) => clip.track === track)
    .sort(([, a], [, b]) => a.start - b.start);
}

function isLocked(sequence: Sequence, clip: Clip): boolean {
  return trackOf(sequence, clip)?.locked ?? false;
}

/** Those of `ids` that are clips a person can change now. */
export function editable(sequence: Sequence, ids: Iterable<string>): string[] {
  return [...ids].filter(
    (id) => id in sequence.clips && !isLocked(sequence, sequence.clips[id]),
  );
}

function overlaps(
  a: { start: number; duration: number },
  b: { start: number; duration: number },
  fps: number,
): boolean {
  return (
    frameAt(a.start, fps) < frameAt(endOf(b), fps) &&
    frameAt(b.start, fps) < frameAt(endOf(a), fps)
  );
}

/** Whether a transition still sits on something: both its clips on one track with nothing between them. */
export function holds(
  sequence: Sequence,
  { left, right }: Transition,
  fps: number,
): boolean {
  const before = left === null ? null : sequence.clips[left];
  const after = right === null ? null : sequence.clips[right];
  if (before === undefined || after === undefined || (!before && !after)) {
    return false;
  }
  return (
    !before ||
    !after ||
    (before.track === after.track && sameFrame(endOf(before), after.start, fps))
  );
}

/** The sequence without the transitions whose cut is gone. */
function settle(sequence: Sequence, fps: number): Sequence {
  const kept = Object.entries(sequence.transitions).filter(([, transition]) =>
    holds(sequence, transition, fps),
  );
  return kept.length === Object.keys(sequence.transitions).length
    ? sequence
    : { ...sequence, transitions: Object.fromEntries(kept) };
}

function withClips(
  sequence: Sequence,
  changed: Record<string, Clip>,
): Sequence {
  return { ...sequence, clips: { ...sequence.clips, ...changed } };
}

function withoutClips(sequence: Sequence, ids: Iterable<string>): Sequence {
  const gone = new Set(ids);
  return {
    ...sequence,
    clips: Object.fromEntries(
      Object.entries(sequence.clips).filter(([id]) => !gone.has(id)),
    ),
  };
}

/** The clip with every value that changes over it moved by `seconds` on its own clock. */
function withKeysShifted(clip: Clip, seconds: number): Clip {
  const { layout, sound, content } = clip;
  const params = (from: Clip["effects"][number]["params"]) =>
    Object.fromEntries(
      Object.entries(from).map(([id, value]) => [id, shifted(value, seconds)]),
    );
  return {
    ...clip,
    layout: {
      ...layout,
      x: shifted(layout.x, seconds),
      y: shifted(layout.y, seconds),
      scale: shifted(layout.scale, seconds),
      rotation: shifted(layout.rotation, seconds),
      opacity: shifted(layout.opacity, seconds),
    },
    sound: {
      ...sound,
      gain_db: shifted(sound.gain_db, seconds),
      pan: shifted(sound.pan, seconds),
    },
    effects: clip.effects.map((effect) => ({
      ...effect,
      params: params(effect.params),
    })),
    content:
      content.type === "generated"
        ? { ...content, params: params(content.params) }
        : content,
  };
}

/** How many of its source's seconds a clip goes through in one of its own. */
export function speedOf(clip: Clip): number {
  return clip.content.type === "media" ? clip.content.speed : 1;
}

/** Whether a clip's content is made to its length, so it starts over at a new start rather than being cut into. */
function isElastic(clip: Clip): boolean {
  return clip.content.type === "generated" && clip.content.length === null;
}

/** The clip from `seconds` further in, with its picture, sound, and animation where they were. */
function cutInto(clip: Clip, seconds: number): Clip {
  const moved = withKeysShifted(clip, -seconds);
  return {
    ...moved,
    // One with a length of its own goes on from where it was, and one made to the clip's starts over.
    effects: moved.effects.map((effect) =>
      effect.length === null
        ? effect
        : {
            ...effect,
            source_in: Math.max(0, settled(effect.source_in + seconds)),
          },
    ),
    start: settled(clip.start + seconds),
    duration: settled(clip.duration - seconds),
    content: {
      ...moved.content,
      source_in: Math.max(
        0,
        settled(clip.content.source_in + seconds * speedOf(clip)),
      ),
    },
  };
}

/** How much longer a clip could be at each end, in seconds, going by its source alone. */
export function spare(
  clip: Clip,
  rules: Rules,
): { before: number; after: number } {
  const loops = clip.content.type === "media" && clip.content.loop;
  const length = isElastic(clip) ? null : rules.sourceLength(clip);
  if (length === null || loops) {
    return { before: Infinity, after: Infinity };
  }
  const speed = speedOf(clip);
  return {
    before: clip.content.source_in / speed,
    after: Math.max(
      0,
      (length - clip.content.source_in) / speed - clip.duration,
    ),
  };
}

function newTrack(sequence: Sequence, kind: Kind): [Sequence, string] {
  const taken = Object.fromEntries(sequence.tracks.map(({ id }) => [id, 1]));
  const stem = kind === "visual" ? "video" : "audio";
  let number = tracksOf(sequence, kind).length + 1;
  while (`${stem}-${number}` in taken) {
    number += 1;
  }
  const track: Track = {
    id: `${stem}-${number}`,
    kind,
    name: null,
    hidden: false,
    muted: false,
    solo: false,
    locked: false,
    gain_db: 0,
    duck: null,
    into: null,
    height: null,
    effects: [],
  };
  // Visual tracks are listed before the audio ones, from the bottom of the picture up.
  const at =
    kind === "visual"
      ? tracksOf(sequence, "visual").length
      : sequence.tracks.length;
  return [
    { ...sequence, tracks: sequence.tracks.toSpliced(at, 0, track) },
    track.id,
  ];
}

type Landing = { id: string; kind: Kind; clip: Clip };

/**
 * `sequence` with `landing` put on it, each kind of clip `shift` tracks away from the one it names. Where a clip there
 * is in the way, all of the kind go to the next tracks that have room, and to new ones when none do, so what was there
 * is never changed.
 */
function land(
  sequence: Sequence,
  landing: Landing[],
  shift: Record<Kind, number>,
  fps: number,
): Sequence {
  let result = sequence;
  for (const kind of ["visual", "audio"] as const) {
    const group = landing.filter((each) => each.kind === kind);
    if (group.length === 0) {
      continue;
    }
    const places = tracksOf(result, kind).map((track) => track.id);
    const indexes = group.map(({ clip }) =>
      Math.max(0, places.indexOf(clip.track)),
    );
    let by = Math.max(shift[kind], -Math.min(...indexes));
    // Dragged past the last track, the group makes one new track rather than leaving empty ones behind it.
    by = Math.min(by, places.length - Math.max(...indexes));
    const fits = (by: number) =>
      group.every(({ clip }, index) => {
        const track = tracksOf(result, kind)[indexes[index] + by];
        return (
          track === undefined ||
          (!track.locked &&
            clipsOn(result, track.id).every(
              ([, other]) => !overlaps(other, clip, fps),
            ))
        );
      });
    while (!fits(by)) {
      by += 1;
    }
    while (tracksOf(result, kind).length <= Math.max(...indexes) + by) {
      [result] = newTrack(result, kind);
    }
    const tracks = tracksOf(result, kind);
    result = withClips(
      result,
      Object.fromEntries(
        group.map(({ id, clip }, index) => [
          id,
          { ...clip, track: tracks[indexes[index] + by].id },
        ]),
      ),
    );
  }
  return result;
}

/**
 * Everything that starts at `from` or later, on every track that is not locked, moved by `seconds`. Moved earlier, a
 * track goes only as far as it has room, so nothing is cut or covered.
 */
function moveLater(
  sequence: Sequence,
  from: number,
  seconds: number,
  fps: number,
): Sequence {
  const isLater = (item: { start: number }) =>
    frameAt(item.start, fps) >= frameAt(from, fps);
  const changed: Record<string, Clip> = {};
  for (const track of sequence.tracks) {
    if (track.locked) {
      continue;
    }
    const clips = clipsOn(sequence, track.id);
    const later = clips.filter(([, clip]) => isLater(clip));
    if (later.length === 0) {
      continue;
    }
    const before = clips
      .filter(([, clip]) => !isLater(clip))
      .reduce((end, [, clip]) => Math.max(end, endOf(clip)), 0);
    const by = Math.max(seconds, before - later[0][1].start);
    for (const [id, clip] of later) {
      changed[id] = { ...clip, start: Math.max(0, settled(clip.start + by)) };
    }
  }
  return {
    ...withClips(sequence, changed),
    markers: Object.fromEntries(
      Object.entries(sequence.markers).map(([id, marker]) => [
        id,
        isLater(marker)
          ? { ...marker, start: Math.max(0, settled(marker.start + seconds)) }
          : marker,
      ]),
    ),
  };
}

/** The clip cut in two at `time`, the left part keeping its id. Both draw and sound as the whole did. */
export function splitClip(
  sequence: Sequence,
  id: string,
  time: number,
  rules: Rules,
): Made {
  const clip = sequence.clips[id];
  const { fps } = rules;
  if (
    !clip ||
    frameAt(time, fps) <= frameAt(clip.start, fps) ||
    frameAt(time, fps) >= frameAt(endOf(clip), fps)
  ) {
    return { sequence, ids: [] };
  }
  // What is made to the clip's length keeps that length, of which each part then plays its own.
  const whole: Clip = {
    ...clip,
    content:
      clip.content.type === "generated"
        ? { ...clip.content, length: clip.content.length ?? clip.duration }
        : clip.content,
    effects: clip.effects.map((effect) => ({
      ...effect,
      length: effect.length ?? clip.duration,
    })),
  };
  const into = settled(time - clip.start);
  const right = freeId(sequence.clips, id);
  const later = cutInto(whole, into);
  return {
    sequence: {
      ...withClips(sequence, {
        [id]: {
          ...whole,
          duration: into,
          sound: { ...whole.sound, fade_out: 0 },
        },
        [right]: { ...later, sound: { ...later.sound, fade_in: 0 } },
      }),
      transitions: Object.fromEntries(
        Object.entries(sequence.transitions).map(([key, transition]) => [
          key,
          transition.left === id ? { ...transition, left: right } : transition,
        ]),
      ),
    },
    ids: [right],
  };
}

/** Every clip of `ids` that plays at `time` cut there; every clip on an unlocked track when `ids` is empty. */
export function splitAt(
  sequence: Sequence,
  ids: Iterable<string>,
  time: number,
  rules: Rules,
): Made {
  const chosen = [...ids];
  const made: string[] = [];
  let result = sequence;
  for (const id of editable(
    sequence,
    chosen.length > 0 ? chosen : Object.keys(sequence.clips),
  )) {
    const split = splitClip(result, id, time, rules);
    result = split.sequence;
    made.push(...split.ids);
  }
  return { sequence: result, ids: made };
}

/** Room made at `from` on every unlocked track, cutting a clip that plays there on the tracks named `cut`. */
function makeRoom(
  sequence: Sequence,
  from: number,
  seconds: number,
  cut: Set<string>,
  rules: Rules,
): Sequence {
  let result = sequence;
  for (const track of cut) {
    for (const [id] of clipsOn(sequence, track)) {
      result = splitClip(result, id, from, rules).sequence;
    }
  }
  return moveLater(result, from, seconds, rules.fps);
}

/** The track each landing clip is meant for once it is shifted, for those that exist. */
function targets(
  sequence: Sequence,
  landing: Landing[],
  shift: Record<Kind, number>,
): Set<string> {
  return new Set(
    landing.flatMap(({ kind, clip }) => {
      const tracks = tracksOf(sequence, kind);
      const index = tracks.findIndex((track) => track.id === clip.track);
      return tracks[Math.max(0, index + shift[kind])]?.id ?? [];
    }),
  );
}

function put(
  sequence: Sequence,
  landing: Landing[],
  shift: Record<Kind, number>,
  insert: boolean,
  rules: Rules,
): Sequence {
  if (!insert) {
    return land(sequence, landing, shift, rules.fps);
  }
  const from = Math.min(...landing.map(({ clip }) => clip.start));
  const to = Math.max(...landing.map(({ clip }) => endOf(clip)));
  const roomy = makeRoom(
    sequence,
    from,
    settled(to - from),
    targets(sequence, landing, shift),
    rules,
  );
  return land(roomy, landing, shift, rules.fps);
}

/**
 * Clips moved together by `seconds`, and those of `kind` by `tracks`, upward in the list of that kind's tracks. With
 * `insert`, what is after where they land makes room for them.
 */
export function moveClips(
  sequence: Sequence,
  ids: Iterable<string>,
  by: { seconds: number; tracks: number; kind: Kind },
  rules: Rules,
  insert = false,
): Sequence {
  const moving = editable(sequence, ids);
  if (moving.length === 0) {
    return sequence;
  }
  const first = Math.min(...moving.map((id) => sequence.clips[id].start));
  const seconds = onFrame(Math.max(0, first + by.seconds), rules.fps) - first;
  const landing = moving.map((id): Landing => {
    const clip = sequence.clips[id];
    return {
      id,
      kind: trackOf(sequence, clip)?.kind ?? "visual",
      clip: { ...clip, start: Math.max(0, settled(clip.start + seconds)) },
    };
  });
  const shift = {
    visual: by.kind === "visual" ? by.tracks : 0,
    audio: by.kind === "audio" ? by.tracks : 0,
  };
  return settle(
    put(withoutClips(sequence, moving), landing, shift, insert, rules),
    rules.fps,
  );
}

/** As `moveClips`, but of copies, which take the transitions between them along; the clips stay where they are. */
export function copyClipsBy(
  sequence: Sequence,
  ids: Iterable<string>,
  by: { seconds: number; tracks: number; kind: Kind },
  rules: Rules,
  insert = false,
): Made {
  const clips = { ...sequence.clips };
  const copies = new Map<string, string>();
  for (const id of editable(sequence, ids)) {
    const copy = freeId(clips, id);
    clips[copy] = sequence.clips[id];
    copies.set(id, copy);
  }
  const transitions = { ...sequence.transitions };
  for (const transition of hold(sequence, copies.keys()).transitions) {
    const { left, right } = transition;
    const id = freeId(transitions, `${left ?? "in"}-to-${right ?? "out"}`);
    transitions[id] = {
      ...transition,
      left: left && (copies.get(left) ?? null),
      right: right && (copies.get(right) ?? null),
    };
  }
  return {
    // Where a copy starts out it is over its original, which `moveClips` lifts it off before anything is looked at.
    sequence: moveClips(
      { ...sequence, clips, transitions },
      copies.values(),
      by,
      rules,
      insert,
    ),
    ids: [...copies.values()],
  };
}

/** New clips put where they say, on the track they name or, where that has no room, the next that does. */
export function placeClips(
  sequence: Sequence,
  clips: { id: string; kind: Kind; clip: Clip }[],
  rules: Rules,
  insert = false,
): Made {
  const taken: Record<string, unknown> = { ...sequence.clips };
  const landing = clips.map(({ id, kind, clip }): Landing => {
    const free = freeId(taken, id);
    taken[free] = clip;
    return { id: free, kind, clip };
  });
  if (landing.length === 0) {
    return { sequence, ids: [] };
  }
  return {
    sequence: settle(
      put(sequence, landing, { visual: 0, audio: 0 }, insert, rules),
      rules.fps,
    ),
    ids: landing.map(({ id }) => id),
  };
}

/** Clips as they are now, to be put back elsewhere, with the transitions between them. */
export function hold(sequence: Sequence, ids: Iterable<string>): Held {
  const held = new Set([...ids].filter((id) => id in sequence.clips));
  return {
    clips: [...held].map((id) => ({
      id,
      kind: trackOf(sequence, sequence.clips[id])?.kind ?? "visual",
      clip: sequence.clips[id],
    })),
    transitions: Object.values(sequence.transitions).filter(
      ({ left, right }) =>
        (left === null || held.has(left)) &&
        (right === null || held.has(right)),
    ),
  };
}

/** Held clips put down with the first of them at `time`, each under an id of its own. */
export function pasteClips(
  sequence: Sequence,
  held: Held,
  time: number,
  rules: Rules,
  insert = false,
): Made {
  if (held.clips.length === 0) {
    return { sequence, ids: [] };
  }
  const first = Math.min(...held.clips.map(({ clip }) => clip.start));
  const by = onFrame(time, rules.fps) - first;
  const placed = placeClips(
    sequence,
    held.clips.map((each) => ({
      ...each,
      clip: { ...each.clip, start: settled(each.clip.start + by) },
    })),
    rules,
    insert,
  );
  const now = new Map(
    held.clips.map(({ id }, index) => [id, placed.ids[index]]),
  );
  const transitions = { ...placed.sequence.transitions };
  for (const transition of held.transitions) {
    const { left, right } = transition;
    const id = freeId(transitions, `${left ?? "in"}-to-${right ?? "out"}`);
    transitions[id] = {
      ...transition,
      left: left === null ? null : (now.get(left) ?? null),
      right: right === null ? null : (now.get(right) ?? null),
    };
  }
  return {
    sequence: settle({ ...placed.sequence, transitions }, rules.fps),
    ids: placed.ids,
  };
}

/** Copies of clips, put right after the last of them. */
export function duplicateClips(
  sequence: Sequence,
  ids: Iterable<string>,
  rules: Rules,
): Made {
  const held = hold(sequence, ids);
  const end = Math.max(0, ...held.clips.map(({ clip }) => endOf(clip)));
  return pasteClips(sequence, held, end, rules);
}

/** Stretches of time covered by any of `clips`, in order and apart from each other. */
function covered(clips: Clip[]): { from: number; to: number }[] {
  const spans: { from: number; to: number }[] = [];
  for (const clip of clips.toSorted((a, b) => a.start - b.start)) {
    const last = spans.at(-1);
    if (last && clip.start <= last.to) {
      last.to = Math.max(last.to, endOf(clip));
    } else {
      spans.push({ from: clip.start, to: endOf(clip) });
    }
  }
  return spans;
}

/** The sequence without `ids`. With `ripple`, what comes later closes the time they took. */
export function removeClips(
  sequence: Sequence,
  ids: Iterable<string>,
  rules: Rules,
  ripple = false,
): Sequence {
  const going = editable(sequence, ids);
  let result = withoutClips(sequence, going);
  if (ripple) {
    // From the last, so each is still where it was when its turn comes.
    for (const { from, to } of covered(
      going.map((id) => sequence.clips[id]),
    ).toReversed()) {
      result = moveLater(result, to, settled(from - to), rules.fps);
    }
  }
  return settle(result, rules.fps);
}

/** The empty stretch of a track around `time`, before a clip; null where there is a clip, or nothing after. */
export function gapAt(
  sequence: Sequence,
  track: string,
  time: number,
): { from: number; to: number } | null {
  const clips = clipsOn(sequence, track).map(([, clip]) => clip);
  const next = clips.find((clip) => clip.start > time);
  const from = clips
    .filter((clip) => clip.start <= time)
    .reduce((end, clip) => Math.max(end, endOf(clip)), 0);
  return next && from <= time && next.start > from
    ? { from, to: next.start }
    : null;
}

export function closeGap(
  sequence: Sequence,
  gap: { from: number; to: number },
  rules: Rules,
): Sequence {
  return settle(
    moveLater(sequence, gap.to, settled(gap.from - gap.to), rules.fps),
    rules.fps,
  );
}

/** The earliest and the latest `edge` of a clip can go: to its neighbors, its source's ends, and one frame long. */
export function trimLimits(
  sequence: Sequence,
  id: string,
  edge: Edge,
  rules: Rules,
  ripple = false,
): { least: number; most: number } {
  const clip = sequence.clips[id];
  const { before, after } = spare(clip, rules);
  const frame = frameLength(rules.fps);
  const others = clipsOn(sequence, clip.track)
    .filter(([other]) => other !== id)
    .map(([, other]) => other);
  if (edge === "start") {
    const previous = others
      .filter((other) => other.start < clip.start)
      .reduce((end, other) => Math.max(end, endOf(other)), 0);
    return {
      least: Math.max(ripple ? -Infinity : previous, clip.start - before),
      most: endOf(clip) - frame,
    };
  }
  const next = others
    .filter((other) => other.start >= clip.start)
    .reduce((start, other) => Math.min(start, other.start), Infinity);
  return {
    least: clip.start + frame,
    most: Math.min(ripple ? Infinity : next, endOf(clip) + after),
  };
}

/** The frame nearest `time` that is inside the limits. */
function within(
  time: number,
  { least, most }: { least: number; most: number },
  fps: number,
): number {
  const rate = exactRate(fps);
  // A limit a rounding away from a frame is that frame.
  const first = Math.ceil(least * rate - 1e-3);
  const last = Math.floor(most * rate + 1e-3);
  return timeOf(Math.max(first, Math.min(last, frameAt(time, fps))), fps);
}

/**
 * An edge of a clip moved to `to`, as far as its limits let it. With `ripple` the clip's start stays where it is and
 * what comes later moves instead, so no gap opens.
 */
export function trimClip(
  sequence: Sequence,
  id: string,
  edge: Edge,
  to: number,
  rules: Rules,
  ripple = false,
): Sequence {
  const clip = sequence.clips[id];
  if (!clip || isLocked(sequence, clip)) {
    return sequence;
  }
  const { fps } = rules;
  const time = within(to, trimLimits(sequence, id, edge, rules, ripple), fps);
  const end = endOf(clip);
  if (edge === "end") {
    const trimmed = withClips(sequence, {
      [id]: { ...clip, duration: settled(time - clip.start) },
    });
    return settle(
      ripple ? moveLater(trimmed, end, settled(time - end), fps) : trimmed,
      fps,
    );
  }
  const into = settled(time - clip.start);
  // Made to its length, it starts over at its new start, and what is animated on it goes along.
  const cut = isElastic(clip)
    ? { ...clip, start: time, duration: settled(clip.duration - into) }
    : cutInto(clip, into);
  const trimmed = withClips(sequence, {
    [id]: ripple ? { ...cut, start: clip.start } : cut,
  });
  return settle(ripple ? moveLater(trimmed, end, -into, fps) : trimmed, fps);
}

/** The cut between two touching clips moved to `to`, one growing as the other shrinks. */
export function rollCut(
  sequence: Sequence,
  left: string,
  right: string,
  to: number,
  rules: Rules,
): Sequence {
  const before = sequence.clips[left];
  const after = sequence.clips[right];
  if (!before || !after || isLocked(sequence, before)) {
    return sequence;
  }
  const frame = frameLength(rules.fps);
  const cut = after.start;
  const time = within(
    to,
    {
      least: Math.max(before.start + frame, cut - spare(after, rules).before),
      most: Math.min(
        endOf(after) - frame,
        endOf(before) + spare(before, rules).after,
      ),
    },
    rules.fps,
  );
  const into = settled(time - cut);
  return withClips(sequence, {
    [left]: { ...before, duration: settled(time - before.start) },
    [right]: isElastic(after)
      ? { ...after, start: time, duration: settled(after.duration - into) }
      : cutInto(after, into),
  });
}

/** What a clip shows moved `seconds` later in its source, while the clip stays where it is. */
export function slipClip(
  sequence: Sequence,
  id: string,
  seconds: number,
  rules: Rules,
): Sequence {
  const clip = sequence.clips[id];
  if (!clip || isLocked(sequence, clip) || isElastic(clip)) {
    return sequence;
  }
  const { before, after } = spare(clip, rules);
  if (before === Infinity) {
    return sequence;
  }
  const by = Math.min(after, Math.max(-before, seconds)) * speedOf(clip);
  return withClips(sequence, {
    [id]: {
      ...clip,
      content: {
        ...clip.content,
        source_in: Math.max(0, settled(clip.content.source_in + by)),
      },
    },
  });
}

/** A clip played at `speed`, over the same stretch of its source as far as the clip after it leaves room. */
export function setSpeed(
  sequence: Sequence,
  id: string,
  speed: number,
  rules: Rules,
): Sequence {
  const clip = sequence.clips[id];
  if (!clip || clip.content.type !== "media" || isLocked(sequence, clip)) {
    return sequence;
  }
  const next = clipsOn(sequence, clip.track)
    .map(([, other]) => other.start)
    .find((start) => start > clip.start);
  const wanted = onFrame(
    (clip.duration * clip.content.speed) / speed,
    rules.fps,
  );
  const room = (next ?? Infinity) - clip.start;
  const duration = Math.max(
    settled(frameLength(rules.fps)),
    Math.min(wanted, room),
  );
  return settle(
    withClips(sequence, {
      [id]: {
        ...clip,
        duration: settled(duration),
        content: { ...clip.content, speed },
      },
    }),
    rules.fps,
  );
}

/**
 * Clips with another file in place of the one they play, from the same place in it, or from its start when it is not
 * that long. One that is too short for a clip shortens it. `length` is null for a file with no end, such as a picture.
 */
export function replaceFile(
  sequence: Sequence,
  ids: Iterable<string>,
  asset: string,
  length: number | null,
  rules: Rules,
): Sequence {
  const { fps } = rules;
  const frame = frameLength(fps);
  return settle(
    updateClips(sequence, ids, (clip) => {
      const { content } = clip;
      if (content.type !== "media") {
        return clip;
      }
      if (length === null || content.loop) {
        return { ...clip, content: { ...content, asset } };
      }
      const from = content.source_in < length - frame ? content.source_in : 0;
      const room = Math.floor(
        ((length - from) / content.speed) * exactRate(fps) + 1e-3,
      );
      return {
        ...clip,
        duration: Math.min(clip.duration, timeOf(Math.max(1, room), fps)),
        content: { ...content, asset, source_in: from },
      };
    }),
    fps,
  );
}

/** A video clip's sound as a clip of its own on an audio track, and the video clip silent. */
export function detachSound(
  sequence: Sequence,
  id: string,
  rules: Rules,
): Made {
  const clip = sequence.clips[id];
  if (!clip || clip.content.type !== "media" || isLocked(sequence, clip)) {
    return { sequence, ids: [] };
  }
  const silent = withClips(sequence, {
    [id]: { ...clip, sound: { ...clip.sound, muted: true } },
  });
  return placeClips(
    silent,
    [
      {
        id: `${id}-sound`,
        kind: "audio",
        clip: { ...clip, track: "", effects: [], sound: { ...clip.sound } },
      },
    ],
    rules,
  );
}

/**
 * A transition put on the cut between two clips, or at the free edge of one when the other is null. One already there
 * takes the new component and keeps its length.
 */
export function addTransition(
  sequence: Sequence,
  sides: { left: string | null; right: string | null },
  component: string,
  duration: number,
  rules: Rules,
): Made {
  const there = Object.entries(sequence.transitions).find(
    ([, { left, right }]) => left === sides.left && right === sides.right,
  );
  const longest = Math.min(
    ...[sides.left, sides.right].flatMap((id) =>
      id !== null && id in sequence.clips ? sequence.clips[id].duration : [],
    ),
  );
  const transition: Transition = {
    ...sides,
    component,
    duration: settled(
      Math.max(
        frameLength(rules.fps),
        Math.min(there?.[1].duration ?? duration, longest),
      ),
    ),
    align:
      sides.left === null ? "start" : sides.right === null ? "end" : "center",
    params: {},
  };
  if (!holds(sequence, transition, rules.fps)) {
    return { sequence, ids: [] };
  }
  const id =
    there?.[0] ??
    freeId(
      sequence.transitions,
      sides.left && sides.right
        ? `${sides.left}-to-${sides.right}`
        : `${sides.left ?? sides.right}-${sides.left ? "out" : "in"}`,
      "transition",
    );
  return {
    sequence: {
      ...sequence,
      transitions: { ...sequence.transitions, [id]: transition },
    },
    ids: [id],
  };
}

/** When a transition starts and ends on the timeline. */
export function transitionSpan(
  sequence: Sequence,
  { left, right, duration, align }: Transition,
): { from: number; to: number } | null {
  const cut =
    right !== null
      ? sequence.clips[right]?.start
      : left !== null && left in sequence.clips
        ? endOf(sequence.clips[left])
        : undefined;
  if (cut === undefined) {
    return null;
  }
  // With one side there is no cut to be centered on: it brings its clip in, or takes it out.
  const at = left === null ? "start" : right === null ? "end" : align;
  const before = at === "center" ? duration / 2 : at === "end" ? duration : 0;
  return { from: settled(cut - before), to: settled(cut - before + duration) };
}

export function addTrack(sequence: Sequence, kind: Kind): Made {
  const [made, id] = newTrack(sequence, kind);
  return { sequence: made, ids: [id] };
}

/** A track moved to `index` among those of its kind. */
export function moveTrack(
  sequence: Sequence,
  id: string,
  index: number,
): Sequence {
  const track = sequence.tracks.find((each) => each.id === id);
  if (!track) {
    return sequence;
  }
  const kind = tracksOf(sequence, track.kind).filter((each) => each !== track);
  kind.splice(Math.max(0, Math.min(kind.length, index)), 0, track);
  const visual = track.kind === "visual" ? kind : tracksOf(sequence, "visual");
  const audio = track.kind === "audio" ? kind : tracksOf(sequence, "audio");
  return { ...sequence, tracks: [...visual, ...audio] };
}

/** The sequence without a track and what is on it. */
export function removeTrack(
  sequence: Sequence,
  id: string,
  rules: Rules,
): Sequence {
  const without = withoutClips(
    sequence,
    clipsOn(sequence, id).map(([clip]) => clip),
  );
  return settle(
    {
      ...without,
      tracks: without.tracks
        .filter((track) => track.id !== id)
        .map((track) => {
          const { duck, into } = track;
          const under = duck?.under.filter((each) => each !== id) ?? [];
          return duck || into === id
            ? {
                ...track,
                duck: duck && under.length > 0 ? { ...duck, under } : null,
                into: into === id ? null : into,
              }
            : track;
        }),
    },
    rules.fps,
  );
}

/** The audio tracks that the sound of another can go through without coming back to it. */
export function tracksToPlayThrough(tracks: Track[], id: string): Track[] {
  const comesTo = new Set([id]);
  for (let size = 0; size !== comesTo.size;) {
    size = comesTo.size;
    for (const track of tracks) {
      if (track.into !== null && comesTo.has(track.into)) {
        comesTo.add(track.id);
      }
    }
  }
  return tracks.filter(
    (track) => track.kind === "audio" && !comesTo.has(track.id),
  );
}

export function updateTrack(
  sequence: Sequence,
  id: string,
  change: Partial<Track>,
): Sequence {
  return {
    ...sequence,
    tracks: sequence.tracks.map((track) =>
      track.id === id ? { ...track, ...change } : track,
    ),
  };
}

/** The clips of `ids` as `change` makes them, without their place on the timeline being looked at again. */
export function updateClips(
  sequence: Sequence,
  ids: Iterable<string>,
  change: (clip: Clip) => Clip,
): Sequence {
  return withClips(
    sequence,
    Object.fromEntries(
      editable(sequence, ids).map((id) => [id, change(sequence.clips[id])]),
    ),
  );
}

export function updateTransition(
  sequence: Sequence,
  id: string,
  change: Partial<Transition>,
): Sequence {
  const transition = sequence.transitions[id];
  return transition
    ? {
        ...sequence,
        transitions: {
          ...sequence.transitions,
          [id]: { ...transition, ...change },
        },
      }
    : sequence;
}

export function updateMarker(
  sequence: Sequence,
  id: string,
  change: Partial<Marker>,
): Sequence {
  const marker = sequence.markers[id];
  return marker
    ? {
        ...sequence,
        markers: { ...sequence.markers, [id]: { ...marker, ...change } },
      }
    : sequence;
}

export function removeTransitions(
  sequence: Sequence,
  ids: Iterable<string>,
): Sequence {
  const gone = new Set(ids);
  return {
    ...sequence,
    transitions: Object.fromEntries(
      Object.entries(sequence.transitions).filter(([id]) => !gone.has(id)),
    ),
  };
}

/** `document` with one of its sequences as `edit` makes it; the same document when that changes nothing. */
export function withSequence(
  document: VideoDocument,
  id: string,
  edit: (sequence: Sequence) => Sequence,
): VideoDocument {
  const before = document.sequences[id];
  const after = before && edit(before);
  return after === before
    ? document
    : { ...document, sequences: { ...document.sequences, [id]: after } };
}

/** Clips moved into a new sequence of their own, with one clip that plays it in their place. */
export function nestClips(
  document: VideoDocument,
  sequenceId: string,
  ids: Iterable<string>,
  name: string,
  rules: Rules,
): { document: VideoDocument; clip: string | null } {
  const sequence = document.sequences[sequenceId];
  const going = editable(sequence, ids);
  if (going.length === 0) {
    return { document, clip: null };
  }
  const clips = going.map((id) => sequence.clips[id]);
  const start = Math.min(...clips.map((clip) => clip.start));
  const used = new Set(clips.map((clip) => clip.track));
  const held = hold(sequence, going);
  const nested: Sequence = {
    name,
    tracks: sequence.tracks
      .filter((track) => used.has(track.id))
      .map((track) => ({ ...track, duck: null })),
    clips: Object.fromEntries(
      held.clips.map(({ id, clip }) => [
        id,
        { ...clip, start: settled(clip.start - start) },
      ]),
    ),
    transitions: Object.fromEntries(
      Object.entries(sequence.transitions).filter(([, transition]) =>
        held.transitions.includes(transition),
      ),
    ),
    markers: {},
  };
  const id = freeId(document.sequences, name, "group");
  const home = sequence.tracks.find((track) => used.has(track.id));
  const placed = placeClips(
    withoutClips(sequence, going),
    [
      {
        id,
        kind: home?.kind ?? "visual",
        clip: {
          ...blankClip(home?.id ?? "", start, lengthOf(nested)),
          content: { type: "sequence", sequence: id, source_in: 0 },
        },
      },
    ],
    rules,
  );
  return {
    document: {
      ...document,
      sequences: {
        ...document.sequences,
        [sequenceId]: placed.sequence,
        [id]: nested,
      },
    },
    clip: placed.ids[0],
  };
}

/** A clip with everything but its content at its defaults. */
export function blankClip(
  track: string,
  start: number,
  duration: number,
): Omit<Clip, "content"> {
  return {
    track,
    start,
    duration,
    name: null,
    color: null,
    enabled: true,
    layout: {
      x: 0.5,
      y: 0.5,
      scale: 1,
      rotation: 0,
      opacity: 1,
      fit: "contain",
      crop: [0, 0, 0, 0],
      blend: "normal",
    },
    sound: { gain_db: 0, pan: 0, fade_in: 0, fade_out: 0, muted: false },
    effects: [],
    note: null,
    meta: {},
  };
}
