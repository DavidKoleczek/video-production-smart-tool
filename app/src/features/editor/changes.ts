import type { Asset, Clip, Component, Sequence } from "@/connection/api";
import { focusEffects } from "@/features/inspector/focus";
import { assetsNow } from "@/features/assets/assets";
import {
  editor,
  playhead,
  select,
  sequenceNow,
} from "@/features/editor/editor";
import { componentsNow } from "@/features/library/components";
import { edit, video } from "@/features/video/video";
import {
  addTransition,
  blankClip,
  clipsOn,
  freeId,
  placeClips,
  slug,
  tracksOf,
  updateClips,
  withSequence,
  type Kind,
  type Made,
  type Rules,
} from "@/timeline/edits";
import { roleOf, type Known, type Role } from "@/timeline/labels";
import { endOf, lengthOf, sameFrame, settled } from "@/timeline/time";

// How long something with no length of its own is at first.
const PICTURE_SECONDS = 4;
const COMPONENT_SECONDS = 4;
const TRANSITION_SECONDS = 0.6;

/** What edits go by in the open video: its frame rate, and how long each clip's source is. */
export function rulesNow(): Rules {
  const document = video.get()?.document;
  const assets = assetsNow();
  return {
    fps: document?.fps ?? 30,
    sourceLength: ({ content }) =>
      content.type === "media"
        ? (assets.get(content.asset)?.duration ?? null)
        : content.type === "sequence"
          ? lengthOf(document?.sequences[content.sequence])
          : content.length,
  };
}

/** What names and labels are worked out from in the open video. */
export function knownNow(): Known | null {
  const document = video.get()?.document;
  return document
    ? { document, assets: assetsNow(), components: componentsNow() }
    : null;
}

/** Change the sequence on the timeline as one step to undo. */
export function editSequence(
  label: string,
  change: (sequence: Sequence, rules: Rules) => Sequence,
  key: string | null = null,
) {
  const { sequence } = editor.get();
  const rules = rulesNow();
  edit(
    label,
    (document) =>
      withSequence(document, sequence, (before) => change(before, rules)),
    key,
  );
}

/** As `editSequence`, for a change that makes clips, which are selected after it. */
export function editMaking(
  label: string,
  make: (sequence: Sequence, rules: Rules) => Made,
): string[] {
  let made: string[] = [];
  editSequence(label, (sequence, rules) => {
    const result = make(sequence, rules);
    made = result.ids;
    return result.sequence;
  });
  if (made.length > 0) {
    select("clips", made);
  }
  return made;
}

/** Something from outside the timeline, as the clip it would be there. */
export type Incoming = {
  id: string;
  kind: Kind;
  clip: Clip;
  /** Which kind of sound it is, where that is known and not only told from what its file is called. */
  role?: Role;
};

/** The clip a file makes: all of it, at its own speed. */
export function clipOfAsset(asset: Asset): Incoming | null {
  if (asset.kind === "other") {
    return null;
  }
  const name = asset.path.slice(asset.path.lastIndexOf("/") + 1);
  return {
    id: slug(name.replace(/\.[^.]+$/, "")),
    kind: asset.kind === "audio" ? "audio" : "visual",
    clip: {
      ...blankClip("", 0, asset.duration ?? PICTURE_SECONDS),
      content: {
        type: "media",
        asset: asset.path,
        source_in: 0,
        speed: 1,
        loop: false,
        step: null,
      },
    },
  };
}

/** The clip a component makes; null for an effect or a transition, which go on clips there are. */
export function clipOfComponent(component: Component): Incoming | null {
  if (component.kind !== "generator" || component.problem !== null) {
    return null;
  }
  return {
    id: component.ref.slice(component.ref.indexOf("/") + 1),
    kind: "visual",
    clip: {
      ...blankClip("", 0, component.duration ?? COMPONENT_SECONDS),
      content: {
        type: "generated",
        component: component.ref,
        params: {},
        source_in: 0,
        length: null,
        seed: 0,
        step: null,
      },
    },
  };
}

/**
 * The track something new goes on when none is named: pictures at the bottom, titles above them, and sound on the track
 * for its kind of sound, going by what its file and the tracks are called.
 */
function trackFor(
  sequence: Sequence,
  { kind, clip, role: known }: Incoming,
): string {
  const tracks = tracksOf(sequence, kind).filter((track) => !track.locked);
  if (kind === "audio" && clip.content.type === "media") {
    const role = known ?? roleOf(clip.content.asset);
    const suited = tracks.find(
      (track) => roleOf(track.name ?? track.id) === role,
    );
    return (suited ?? tracks[0])?.id ?? "";
  }
  const over = clip.content.type === "generated" && tracks.length > 1;
  return (over ? tracks[1] : tracks[0])?.id ?? "";
}

type Where = { at?: number; track?: string; insert?: boolean };

/**
 * Put things on the timeline as one step, one after another from `at` or the playhead, each on `track` or the one it
 * suits. Pictures and sound each run on by themselves.
 */
export function insertClips(
  incoming: Incoming[],
  { at = playhead.get(), track, insert = false }: Where = {},
  label = incoming.length === 1 ? "Add clip" : `Add ${incoming.length} clips`,
): string[] {
  return editMaking(label, (sequence, rules) => {
    const next = { visual: Math.max(0, at), audio: Math.max(0, at) };
    const clips = incoming.map((each) => {
      const start = next[each.kind];
      next[each.kind] = settled(start + each.clip.duration);
      return {
        ...each,
        clip: { ...each.clip, start, track: track ?? trackFor(sequence, each) },
      };
    });
    return placeClips(sequence, clips, rules, insert);
  });
}

/** Put things on the timeline as one step, all from `at`, each on the first track with room for it. */
export function insertTogether(
  incoming: Incoming[],
  at: number,
  label: string,
): string[] {
  return editMaking(label, (sequence, rules) => {
    let made: Made = { sequence, ids: [] };
    for (const each of incoming) {
      const track = trackFor(made.sequence, each);
      const clip = { ...each.clip, start: Math.max(0, at), track };
      const placed = placeClips(made.sequence, [{ ...each, clip }], rules);
      made = { sequence: placed.sequence, ids: [...made.ids, ...placed.ids] };
    }
    return made;
  });
}

/** Put something on the timeline, at `at` or the playhead, on `track` or the one it suits. */
export function insertClip(incoming: Incoming, where: Where = {}): string[] {
  return insertClips([incoming], where);
}

/** Put an effect on clips, after those they have. */
export function applyEffect(component: Component, ids: string[]) {
  editSequence(`Add ${component.title.toLowerCase()}`, (sequence) =>
    updateClips(sequence, ids, (clip) => ({
      ...clip,
      effects: [
        ...clip.effects,
        {
          id: freeId(
            Object.fromEntries(clip.effects.map((each) => [each.id, each])),
            component.ref.slice(component.ref.indexOf("/") + 1),
            "effect",
          ),
          component: component.ref,
          params: {},
          source_in: 0,
          length: null,
          enabled: true,
        },
      ],
    })),
  );
  focusEffects(ids);
}

export type Cut = { left: string | null; right: string | null; at: number };

/** Every place a transition can go: each cut between touching clips, and each free edge of a clip. */
export function cutsOf(sequence: Sequence, fps: number): Cut[] {
  return tracksOf(sequence, "visual").flatMap((track) => {
    if (track.locked) {
      return [];
    }
    const clips = clipsOn(sequence, track.id);
    return clips.flatMap(([id, clip], index): Cut[] => {
      const before = clips[index - 1];
      const after = clips[index + 1];
      const touches =
        before !== undefined && sameFrame(endOf(before[1]), clip.start, fps);
      const start: Cut = {
        left: touches ? before[0] : null,
        right: id,
        at: clip.start,
      };
      return after && sameFrame(endOf(clip), after[1].start, fps)
        ? [start]
        : [start, { left: id, right: null, at: endOf(clip) }];
    });
  });
}

/** Put a transition on a cut, and select it. */
export function applyTransition(component: Component, cut: Cut) {
  let made: string[] = [];
  editSequence(`Add ${component.title.toLowerCase()}`, (sequence, rules) => {
    const result = addTransition(
      sequence,
      cut,
      component.ref,
      component.duration ?? TRANSITION_SECONDS,
      rules,
    );
    made = result.ids;
    return result.sequence;
  });
  if (made.length > 0) {
    select("transition", made);
  }
}

/**
 * Use a component where the person is: a generator at the playhead, an effect on the clips that are picked, and a
 * transition at the cut nearest the playhead, of those clips when some are. Returns what is missing for it, in words.
 */
export function applyHere(component: Component): string | null {
  const sequence = sequenceNow();
  const { selection } = editor.get();
  const picked = selection?.kind === "clips" ? selection.ids : [];
  if (!sequence) {
    return null;
  }
  const incoming = clipOfComponent(component);
  if (incoming) {
    insertClip(incoming);
    return null;
  }
  if (component.kind === "effect") {
    if (picked.length === 0) {
      return "Select a clip to put this effect on.";
    }
    applyEffect(component, picked);
    return null;
  }
  const cuts = cutsOf(sequence, rulesNow().fps).filter(
    ({ left, right }) =>
      picked.length === 0 ||
      (left !== null && picked.includes(left)) ||
      (right !== null && picked.includes(right)),
  );
  const nearest = cuts.toSorted(
    (a, b) => Math.abs(a.at - playhead.get()) - Math.abs(b.at - playhead.get()),
  )[0];
  if (!nearest) {
    return "Add a clip first, for this transition to go on.";
  }
  applyTransition(component, nearest);
  return null;
}
