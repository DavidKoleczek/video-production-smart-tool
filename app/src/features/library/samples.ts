import type {
  Clip,
  Component,
  Sequence,
  Track,
  VideoDocument,
} from "../../connection/api.gen.ts";
import { blankClip } from "../../timeline/edits.ts";

/** Where a component's picture is on a sheet of them, in pixels from the sheet's top left. */
export type Place = { ref: string; x: number; y: number; width: number };

// Small, since it is only ever seen small. The components size themselves by it.
const CANVAS = { width: 640, height: 360 };
const FPS = 30;
export const SHAPE = CANVAS.width / CANVAS.height;

const LENGTH = 4;
const TURN = 0.8;
// How long each side of a transition shows around it.
const SIDE = 0.9;
// Where in it a transition is told from the others: at its middle many are only a blur or a color.
const TELLING = 0.4;
// Words are set larger than they start out, or they could not be read at the size of a tile.
const LARGER = 2.2;
const LARGEST = 24;

type Values = Record<string, string | number>;

type Showing = {
  params?: Values;
  /** The part of it that has gone by when it shows best what it is. */
  at?: number;
  /** Whether its picture is smaller than the canvas, for what happens around one. */
  inset?: boolean;
};

/** What to set on those that come with the tool and do nothing to see until something is set, or little. */
const SHOWING: Record<string, Showing> = {
  "builtin/color": {
    params: { saturation: 40, temperature: 55, contrast: 25, exposure: -0.3 },
  },
  "builtin/dip-to-color": { at: 0.25 },
  "builtin/push-in": { params: { to: 150, x: 70, y: 40 }, at: 0.98 },
  "builtin/shadow": {
    params: { distance: 7, softness: 7, opacity: 60 },
    inset: true,
  },
  "builtin/shake": { params: { amount: 120 } },
  "builtin/shape": { params: { stroke_width: 2 } },
  "builtin/solid": { params: { color: "#d6c8f5" } },
};

/** Two pictures to tell apart at a glance, made from what comes with the tool. */
const SCENES: Record<"day" | "dusk", Values> = {
  day: {
    style: "hills",
    background: "#bcdcf7",
    first: "#9cc4ae",
    second: "#5f9680",
    third: "#f8e6a6",
  },
  dusk: {
    style: "hills",
    background: "#fbd3bc",
    first: "#c79ab8",
    second: "#7d5f95",
    third: "#f6806a",
  },
};

const track = (id: string): Track => ({
  id,
  kind: "visual",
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
});

const generated = (
  component: string,
  length: number,
  params: Values = {},
): Clip => ({
  ...blankClip("picture", 0, length),
  content: {
    type: "generated",
    component,
    params,
    source_in: 0,
    length: null,
    seed: 1,
    step: null,
  },
});

const sequence = (
  clips: Record<string, Clip>,
  rest: Partial<Sequence> = {},
): Sequence => ({
  name: null,
  tracks: [track("picture")],
  clips,
  transitions: {},
  markers: {},
  ...rest,
});

/** A larger size for what sets words by a part of the canvas's height. */
function largerWords({ params }: Component): Values {
  const size = params.find(({ id, unit }) => id === "size" && unit === "%");
  return size &&
    typeof size.default === "number" &&
    params.some(({ type }) => type === "text")
    ? { size: Math.max(size.default, Math.min(LARGEST, size.default * LARGER)) }
    : {};
}

/** A component at work on its own, with the moment that shows best what it is. */
function sampleOf(component: Component): { shown: Sequence; at: number } {
  const { kind, ref } = component;
  const { params = {}, at, inset = false } = SHOWING[ref] ?? {};
  if (kind === "generator") {
    const length = component.duration ?? LENGTH;
    const set = { ...largerWords(component), ...params };
    return {
      shown: sequence({ it: generated(ref, length, set) }),
      at: length * (at ?? 0.5),
    };
  }
  if (kind === "effect") {
    const picture = generated("builtin/backdrop", LENGTH, SCENES.day);
    const changed: Clip = {
      ...picture,
      layout: { ...picture.layout, scale: inset ? 0.7 : 1 },
      effects: [
        {
          id: "it",
          component: ref,
          params,
          source_in: 0,
          length: null,
          enabled: true,
        },
      ],
    };
    const ground = generated("builtin/solid", LENGTH, { color: "#eef2f6" });
    return {
      shown: inset
        ? sequence(
            { ground: { ...ground, track: "ground" }, picture: changed },
            { tracks: [track("ground"), track("picture")] },
          )
        : sequence({ picture: changed }),
      at: LENGTH * (at ?? 0.5),
    };
  }
  const turn = component.duration ?? TURN;
  const half = SIDE + turn / 2;
  return {
    shown: sequence(
      {
        from: generated("builtin/backdrop", half, SCENES.day),
        to: {
          ...generated("builtin/backdrop", half, SCENES.dusk),
          start: half,
        },
      },
      {
        transitions: {
          it: {
            left: "from",
            right: "to",
            duration: turn,
            align: "center",
            component: ref,
            params,
          },
        },
      },
    ),
    at: SIDE + turn * (at ?? TELLING),
  };
}

const documentOf = (sequences: Record<string, Sequence>): VideoDocument => ({
  format: 1,
  title: "",
  canvas: { ...CANVAS, background: "transparent" },
  fps: FPS,
  main: "main",
  sequences,
  meta: {},
});

export const lengthOfReel = ({ sequences }: VideoDocument) =>
  Math.max(
    ...Object.values(sequences.main.clips).map(
      ({ start, duration }) => start + duration,
    ),
  );

/** One component at work, to be played. */
export const reelOf = (component: Component): VideoDocument =>
  documentOf({ main: sampleOf(component).shown });

/** What a component is called on a sheet, which is how the stage says that it has a problem. */
export const nameOnSheet = (ref: string) => ref.replace("/", "-");

/**
 * Many components at once, each at its own moment and in its own place, on a sheet `height` pixels high and as wide as
 * the canvas's shape makes it. One stage draws them all, where one for each would take a page for each.
 */
export function sheetOf(
  components: Component[],
  places: Place[],
  height: number,
): VideoDocument {
  const width = height * SHAPE;
  const tracks: Track[] = [];
  const clips: Record<string, Clip> = {};
  const sequences: Record<string, Sequence> = {};
  for (const component of components) {
    const place = places.find(({ ref }) => ref === component.ref);
    if (!place) {
      continue;
    }
    const name = nameOnSheet(component.ref);
    const { shown, at } = sampleOf(component);
    const blank = blankClip(name, 0, 1);
    sequences[name] = shown;
    tracks.push(track(name));
    clips[name] = {
      ...blank,
      layout: {
        ...blank.layout,
        x: (place.x + place.width / 2) / width,
        y: (place.y + place.width / SHAPE / 2) / height,
        scale: place.width / width,
      },
      content: { type: "sequence", sequence: name, source_in: at },
    };
  }
  sequences.main = sequence(clips, { tracks });
  return documentOf(sequences);
}
