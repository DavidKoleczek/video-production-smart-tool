import type {
  Clip,
  JsonValue,
  Layout,
  Parameter,
  Sound,
} from "@/connection/api";
import { editSequence } from "@/features/editor/changes";
import { playhead } from "@/features/editor/editor";
import { shared, withParam } from "@/features/inspector/values";
import { stage } from "@/features/stage/stage";
import { createStore, useStore } from "@/lib/store";
import { isAnimated, valueAt, type Value } from "@/timeline/animate";
import { updateClips } from "@/timeline/edits";
import { isSame } from "@/timeline/merge";
import { settled } from "@/timeline/time";

/** The stretch of the timeline something is on, which what changes over it is timed from the start of. */
export type Span = { start: number; duration: number };

type Changing = {
  label?: string;
  /** Changes with the same one, right after each other, are undone together. */
  key?: string;
};

/** One value of what is picked, for a control to show and change: of one clip, or of several at once. */
export type Slot = {
  key: string;
  label: string;
  /** What it is by itself, which a reset puts back. */
  usual: JsonValue;
  /** What each thing picked has it at. */
  parts: { value: Value; span: Span }[];
  /** Changes each of them, given the value and where the playhead is in it. */
  change: (make: (value: Value, t: number) => Value, how?: Changing) => void;
};

/**
 * Where the playhead is while the video stands still, and where it was while it plays, so that nothing here is worked
 * out for every frame.
 */
export const still = createStore(playhead.get());
const follow = () => {
  if (!stage.get().playing) {
    still.set(playhead.get());
  }
};
playhead.subscribe(follow);
stage.subscribe(follow);

export function timeIn({ start, duration }: Span, at = playhead.get()): number {
  return settled(Math.min(duration, Math.max(0, at - start)));
}

export function isOn({ start, duration }: Span, at: number): boolean {
  return at >= start - 1e-6 && at <= start + duration + 1e-6;
}

let made = 0;
/** A key of its own for one change made in several parts. */
export const oneChange = () => `change-${(made += 1)}`;

/** A value as it shows at the playhead. It is only followed while something about it changes over time. */
export function useSlot(slot: Slot) {
  const animated = slot.parts.some(({ value }) => isAnimated(value));
  const at = useStore(still, (time) => (animated ? time : 0));
  return {
    animated,
    /** Whether there is a moment here to set it at, when it changes over time. */
    isHere: !animated || slot.parts.every(({ span }) => isOn(span, at)),
    value: shared(
      slot.parts.map(({ value, span }) => valueAt(value, timeIn(span, at))),
    ),
  };
}

export const isChanged = ({ parts, usual }: Slot): boolean =>
  parts.some(({ value }) => !isSame(value, usual));

/** Put values back to what they are by themselves, as one step to undo. */
export function resetSlots(slots: Slot[], name: string) {
  const key = oneChange();
  for (const slot of slots.filter(isChanged)) {
    slot.change(() => slot.usual, {
      label: `Reset ${name.toLowerCase()}`,
      key,
    });
  }
}

/** The clips that are picked. */
export type Picked = { id: string; clip: Clip }[];

export function changeClips(
  picked: Picked,
  label: string,
  change: (clip: Clip) => Clip,
  key: string | null = null,
) {
  const ids = picked.map(({ id }) => id);
  editSequence(
    label,
    (sequence) => updateClips(sequence, ids, change),
    key && `${key}:${ids.join()}`,
  );
}

/** A value kept somewhere in a clip, by how to read it there and how to write it. */
export function clipSlot(
  picked: Picked,
  key: string,
  label: string,
  usual: JsonValue,
  read: (clip: Clip) => Value,
  write: (clip: Clip, value: Value) => Clip,
): Slot {
  return {
    key,
    label,
    usual,
    parts: picked.map(({ clip }) => ({ value: read(clip), span: clip })),
    change: (make, how) =>
      changeClips(
        picked,
        how?.label ?? `Change ${label.toLowerCase()}`,
        (clip) => write(clip, make(read(clip), timeIn(clip))),
        how?.key ?? null,
      ),
  };
}

export const DEFAULT_LAYOUT: Layout = {
  x: 0.5,
  y: 0.5,
  scale: 1,
  rotation: 0,
  opacity: 1,
  fit: "contain",
  crop: [0, 0, 0, 0],
  blend: "normal",
};

export function layoutSlot(
  picked: Picked,
  name: keyof Layout,
  label: string,
): Slot {
  return clipSlot(
    picked,
    `layout.${name}`,
    label,
    DEFAULT_LAYOUT[name] as JsonValue,
    (clip) => clip.layout[name] as Value,
    (clip, value) => ({
      ...clip,
      layout: { ...clip.layout, [name]: value } as Layout,
    }),
  );
}

export const DEFAULT_SOUND: Sound = {
  gain_db: 0,
  pan: 0,
  fade_in: 0,
  fade_out: 0,
  muted: false,
};

export function soundSlot(
  picked: Picked,
  name: keyof Sound,
  label: string,
): Slot {
  return clipSlot(
    picked,
    `sound.${name}`,
    label,
    DEFAULT_SOUND[name] as JsonValue,
    (clip) => clip.sound[name],
    (clip, value) => ({
      ...clip,
      sound: { ...clip.sound, [name]: value } as Sound,
    }),
  );
}

/** Something with a component's parameters set on it: a clip's content, an effect, a transition. */
export type Host = {
  key: string;
  parts: { params: Record<string, Value>; span: Span }[];
  change: (
    label: string,
    make: (params: Record<string, Value>, t: number) => Record<string, Value>,
    key: string | null,
  ) => void;
};

export function paramSlot(host: Host, parameter: Parameter): Slot {
  const { id, label, default: usual } = parameter;
  const read = (params: Record<string, Value>) =>
    id in params ? params[id] : usual;
  return {
    key: `${host.key}.${id}`,
    label,
    usual,
    parts: host.parts.map(({ params, span }) => ({
      value: read(params),
      span,
    })),
    change: (make, how) =>
      host.change(
        how?.label ?? `Change ${label.toLowerCase()}`,
        (params, t) => withParam(params, parameter, make(read(params), t)),
        how?.key ?? null,
      ),
  };
}
