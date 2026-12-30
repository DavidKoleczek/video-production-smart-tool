import type { JsonValue } from "../connection/api.gen.ts";

/** A rectangle on the canvas, in its pixels. */
export type Rect = { x: number; y: number; width: number; height: number };

/** The moment a component draws. `video-production list-components --help` has what each field means to who writes one. */
export type Frame = {
  t: number;
  duration: number;
  progress: number;
  params: Record<string, JsonValue>;
  width: number;
  height: number;
  fps: number;
  playing: boolean;
  /** For an effect: where the picture it applies to is; null when that has no edges of its own, as a title. */
  box?: Rect | null;
};

export type Context = {
  width: number;
  height: number;
  fps: number;
  seed: number;
  random: () => number;
  params: Record<string, JsonValue>;
  asset: (path: string) => string;
  component: (path: string) => string;
  /** What a generator draws in. */
  root?: HTMLElement;
  /** What an effect applies to. */
  element?: HTMLElement;
  /** The sides of a transition. */
  from?: HTMLElement | null;
  to?: HTMLElement | null;
  /** What an effect or a transition draws in, over everything. */
  overlay?: HTMLElement;
  /** Where an effect on sound makes its nodes. */
  audio?: BaseAudioContext;
};

/** What the setup of an effect on sound gives. The stage sets the controls by the parameters of the same names. */
export type SoundState = {
  input: AudioNode;
  output: AudioNode;
  controls?: Record<string, AudioParam>;
};

export type ComponentCue = { id: string; at: number; label: string };

/** What a component's module exports by default. */
export type ComponentModule = {
  setup?: (context: Context) => unknown;
  /** Every component but an effect on sound has one. */
  render?: (frame: Frame, state: unknown) => unknown;
  cues?: (
    params: Record<string, JsonValue>,
    duration: number,
  ) => ComponentCue[];
  bounds?: (state: unknown) => Element | null;
  dispose?: (state: unknown) => void;
};
