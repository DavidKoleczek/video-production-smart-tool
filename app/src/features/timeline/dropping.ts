import type { Component } from "@/connection/api";
import { assetsNow } from "@/features/assets/assets";
import { uploadAssets } from "@/features/assets/organize";
import {
  applyEffect,
  applyTransition,
  clipOfAsset,
  clipOfComponent,
  editMaking,
  rulesNow,
  type Cut,
  type Incoming,
} from "@/features/editor/changes";
import { dragged } from "@/features/editor/dragging";
import { selectedClips } from "@/features/editor/editor";
import { say } from "@/features/editor/ui";
import { arrive, type Berth } from "@/features/timeline/arriving";
import {
  bubbleAt,
  keptSequence,
  showChange,
  snapped,
  targetsNow,
} from "@/features/timeline/drags";
import {
  atOf,
  scrollToward,
  surfaceNow,
  type At,
} from "@/features/timeline/pointer";
import { indexAt, rowAt } from "@/features/timeline/rows";
import { MOVE_REACH } from "@/features/timeline/snapping";
import {
  cutsNow,
  feedback,
  holdStill,
  layout,
  pending,
  pinZoom,
  QUIET,
  release,
  show,
  shown,
  view,
  type Placed,
} from "@/features/timeline/state";
import { hitOf } from "@/features/timeline/pressing";
import { cancelDrag } from "@/features/video/video";
import { blankClip, editable, tracksOf, type Kind } from "@/timeline/edits";
import { fileKind } from "@/timeline/evaluate";
import { lengthLabel, timecode } from "@/timeline/time";

/** What is held over the timeline. */
type Load =
  | { what: "clips"; arrivals: Incoming[] }
  | { what: "files"; kinds: Kind[] }
  | { what: "effect"; component: Component }
  | { what: "transition"; component: Component };

// How long a file is shown as before it is read, which is only once it is dropped.
const UNREAD_SECONDS = 4;

let load: Load | null = null;
let isOver = false;

function loadOf(event: DragEvent): Load | null {
  const from = dragged.get();
  if (from?.kind === "assets") {
    const assets = assetsNow();
    const arrivals = from.paths.flatMap((path) => {
      const asset = assets.get(path);
      return (asset && clipOfAsset(asset)) ?? [];
    });
    return arrivals.length > 0 ? { what: "clips", arrivals } : null;
  }
  if (from?.kind === "component") {
    const { component } = from;
    if (component.problem !== null) {
      return null;
    }
    if (component.kind !== "generator") {
      return { what: component.kind, component };
    }
    const arrival = clipOfComponent(component);
    return arrival && { what: "clips", arrivals: [arrival] };
  }
  // Until they are dropped, the browser tells only the type of each file.
  const files = [...(event.dataTransfer?.items ?? [])].filter(
    (item) => item.kind === "file",
  );
  return files.length > 0
    ? {
        what: "files",
        kinds: files.map((item) =>
          item.type.startsWith("audio/") ? "audio" : "visual",
        ),
      }
    : null;
}

/** A clip that stands in for a file that has not been read yet. */
function standIn(name: string, kind: Kind): Incoming {
  return {
    id: name,
    kind,
    clip: {
      ...blankClip("", 0, UNREAD_SECONDS),
      content: {
        type: "media",
        asset: name,
        source_in: 0,
        speed: 1,
        loop: false,
        step: null,
      },
    },
  };
}

/** Where something held at `at` goes, `length` seconds long. */
function berthAt(at: At, length: number): Berth & { snapped: number | null } {
  const rows = layout.get();
  const sequence = keptSequence();
  const to = snapped(
    [at.time, at.time + length],
    targetsNow([]),
    at,
    MOVE_REACH,
  );
  const trackFor = (kind: Kind) =>
    tracksOf(sequence, kind)[indexAt(rows, kind, at.y)]?.id ?? null;
  return {
    time: Math.max(0, at.time + (to?.by ?? 0)),
    tracks: { visual: trackFor("visual"), audio: trackFor("audio") },
    snapped: to?.at ?? null,
  };
}

/** How long arrivals of the kind that takes the longest are, end to end. */
function lengthOfAll(arrivals: Incoming[]): number {
  return Math.max(
    ...(["visual", "audio"] as const).map((kind) =>
      arrivals
        .filter((each) => each.kind === kind)
        .reduce((sum, { clip }) => sum + clip.duration, 0),
    ),
  );
}

/** Where stand-ins would be put, without putting them there. */
function placesOf(arrivals: Incoming[], berth: Berth, insert: boolean) {
  const made = arrive(keptSequence(), arrivals, berth, rulesNow(), insert);
  return made.ids.map((id, index): Placed => {
    const clip = made.sequence.clips[id];
    return {
      id,
      track: clip.track,
      kind: arrivals[index].kind,
      start: clip.start,
      duration: clip.duration,
      name: arrivals[index].id,
    };
  });
}

/** The cut on the row at `at` that a transition held there would go on. */
function cutAt(at: At, cuts: Cut[]): Cut | null {
  const row = rowAt(layout.get(), at.y);
  const { sequence } = shown.get();
  const { scale } = view.get();
  const near = cuts
    .filter((cut) => {
      const clip = sequence.clips[cut.right ?? cut.left ?? ""];
      return row !== null && clip?.track === row.track.id;
    })
    .toSorted((a, b) => Math.abs(a.at - at.time) - Math.abs(b.at - at.time))[0];
  if (!near) {
    return null;
  }
  // Over a clip, its nearer edge is meant however far that is.
  const hit = hitOf(at);
  const isOnClip = hit.what !== "lane" && hit.what !== "outside";
  return isOnClip || Math.abs(near.at - at.time) * scale < 40 ? near : null;
}

/** The clips an effect held at `at` would go on: the one there, with the others picked when it is one of them. */
function clipsAt(at: At): string[] {
  const hit = hitOf(at);
  const { sequence } = shown.get();
  const id =
    hit.what === "clip"
      ? hit.id
      : hit.what === "cut"
        ? at.time < sequence.clips[hit.right].start
          ? hit.left
          : hit.right
        : null;
  if (id === null) {
    return [];
  }
  const picked = selectedClips();
  return editable(sequence, picked.includes(id) ? picked : [id]);
}

function hold(at: At) {
  if (!load) {
    return;
  }
  if (load.what === "effect") {
    const onto = clipsAt(at);
    show({
      onto: new Set(onto),
      bubble: bubbleAt(
        at,
        load.component.title,
        onto.length === 0
          ? "Drop it on a clip"
          : onto.length > 1
            ? `On ${onto.length} clips`
            : undefined,
      ),
    });
    return;
  }
  if (load.what === "transition") {
    const cuts = cutsNow();
    const cut = cutAt(at, cuts);
    show({
      cuts,
      cut,
      bubble: bubbleAt(
        at,
        load.component.title,
        cut ? undefined : "Drop it where two clips meet",
      ),
    });
    return;
  }

  const arrivals =
    load.what === "clips"
      ? load.arrivals
      : load.kinds.map((kind) => standIn("file", kind));
  const length = lengthOfAll(arrivals);
  const berth = berthAt(at, length);
  const { fps } = shown.get();
  const feed = {
    snapped: berth.snapped,
    insert: at.ctrl ? berth.time : null,
    bubble: bubbleAt(
      at,
      timecode(berth.time, fps),
      at.ctrl
        ? "Makes room"
        : arrivals.some(({ kind }) => berth.tracks[kind] === null)
          ? "New track"
          : load.what === "clips"
            ? lengthLabel(length)
            : undefined,
    ),
  };
  if (load.what === "files") {
    show({ ...feed, files: placesOf(arrivals, berth, at.ctrl) });
    return;
  }
  let made: string[] = [];
  showChange((sequence, rules) => {
    const result = arrive(sequence, arrivals, berth, rules, at.ctrl);
    made = result.ids;
    return result.sequence;
  });
  show({ ...feed, arriving: new Set(made) });
}

function start(event: DragEvent) {
  load = loadOf(event);
  isOver = load !== null;
  if (load) {
    // With nothing on the timeline yet, the first clip is shown whole once it lands.
    if (Object.keys(keptSequence().clips).length > 0) {
      pinZoom();
    }
    holdStill();
  }
}

/** Put everything back as it was before something was held over the timeline. */
function letGo() {
  if (!isOver) {
    return;
  }
  isOver = false;
  load = null;
  cancelDrag();
  feedback.set(QUIET);
  release();
}

function onDragOver(event: DragEvent) {
  if (shown.get().readOnly || !event.dataTransfer) {
    return;
  }
  if (!isOver) {
    start(event);
  }
  if (!load) {
    return;
  }
  event.preventDefault();
  event.dataTransfer.dropEffect = "copy";
  scrollToward(event);
  hold(atOf(event));
}

function onDragLeave(event: DragEvent) {
  const root = surfaceNow()?.root;
  if (!(
    event.relatedTarget instanceof Node && root?.contains(event.relatedTarget)
  )) {
    letGo();
  }
}

/** Copy the files in, showing where they will be, and put them there once they are read. */
async function takeFiles(files: File[], berth: Berth, insert: boolean) {
  const stamp = crypto.randomUUID();
  const waiting = placesOf(
    files.map((file) =>
      standIn(file.name, fileKind(file.name) === "audio" ? "audio" : "visual"),
    ),
    berth,
    insert,
  ).map((each) => ({ ...each, id: `${stamp}-${each.id}` }));
  pending.set((current) => [...current, ...waiting]);
  const assets = await uploadAssets(files);
  pending.set((current) =>
    current.filter((each) => !each.id.startsWith(stamp)),
  );
  const arrivals = assets.flatMap((asset) => clipOfAsset(asset) ?? []);
  if (arrivals.length > 0) {
    editMaking("Add clip", (sequence, rules) =>
      arrive(sequence, arrivals, berth, rules, insert),
    );
  }
  if (arrivals.length < files.length) {
    say(
      files.length === 1
        ? `${files[0].name} can't be put on the timeline.`
        : `${files.length - arrivals.length} of ${files.length} files can't be put on the timeline.`,
    );
  }
}

function onDrop(event: DragEvent) {
  const held = load;
  if (!held) {
    return;
  }
  event.preventDefault();
  const at = atOf(event);
  const files = [...(event.dataTransfer?.files ?? [])];
  if (held.what === "effect") {
    const onto = clipsAt(at);
    letGo();
    if (onto.length > 0) {
      applyEffect(held.component, onto);
    } else {
      say("Drop an effect on a clip.");
    }
    return;
  }
  if (held.what === "transition") {
    const cut = cutAt(at, cutsNow());
    letGo();
    if (cut) {
      applyTransition(held.component, cut);
    } else {
      say("Drop a transition where two clips meet, or on a clip's edge.");
    }
    return;
  }
  const berth = berthAt(
    at,
    held.what === "clips"
      ? lengthOfAll(held.arrivals)
      : UNREAD_SECONDS * held.kinds.length,
  );
  letGo();
  if (held.what === "clips") {
    editMaking("Add clip", (sequence, rules) =>
      arrive(sequence, held.arrivals, berth, rules, at.ctrl),
    );
  } else {
    void takeFiles(files, berth, at.ctrl);
  }
}

/** Have things dragged from the panels, and files of the computer's, be put on the timeline where they are dropped. */
export function takeDrops(root: HTMLElement): () => void {
  root.addEventListener("dragenter", onDragOver);
  root.addEventListener("dragover", onDragOver);
  root.addEventListener("dragleave", onDragLeave);
  root.addEventListener("drop", onDrop);
  // Escape ends a drag without it leaving first.
  window.addEventListener("dragend", letGo);
  return () => {
    letGo();
    root.removeEventListener("dragenter", onDragOver);
    root.removeEventListener("dragover", onDragOver);
    root.removeEventListener("dragleave", onDragLeave);
    root.removeEventListener("drop", onDrop);
    window.removeEventListener("dragend", letGo);
  };
}
