import assert from "node:assert/strict";
import { test } from "node:test";

import type {
  Clip,
  Sequence,
  Track,
  Transition,
  VideoDocument,
} from "../connection/api.gen.ts";
import { paramsAt } from "./animate.ts";
import { splitClip } from "./edits.ts";
import { evaluate, within } from "./evaluate.ts";

const LAYOUT: Clip["layout"] = {
  x: 0.5,
  y: 0.5,
  scale: 1,
  rotation: 0,
  opacity: 1,
  fit: "contain",
  crop: [0, 0, 0, 0],
  blend: "normal",
};
const SOUND: Clip["sound"] = {
  gain_db: 0,
  pan: 0,
  fade_in: 0,
  fade_out: 0,
  muted: false,
};

function clip(
  track: string,
  start: number,
  duration: number,
  content: Partial<Clip["content"]> = {},
): Clip {
  const kinds = {
    media: {
      type: "media",
      asset: "assets/city.mp4",
      source_in: 0,
      speed: 1,
      loop: false,
      step: null,
    },
    generated: {
      type: "generated",
      component: "builtin/title",
      params: {},
      source_in: 0,
      length: null,
      seed: 0,
      step: null,
    },
    sequence: { type: "sequence", sequence: "inner", source_in: 0 },
  };
  return {
    track,
    start,
    duration,
    content: {
      ...kinds[content.type ?? "media"],
      ...content,
    } as Clip["content"],
    name: null,
    color: null,
    enabled: true,
    layout: LAYOUT,
    sound: SOUND,
    effects: [],
    note: null,
    meta: {},
  };
}

function track(id: string, more: Partial<Track> = {}): Track {
  return {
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
    ...more,
  };
}

function sequence(
  tracks: Track[],
  clips: Record<string, Clip>,
  transitions: Record<string, Partial<Transition>> = {},
): Sequence {
  return {
    name: null,
    tracks,
    clips,
    transitions: Object.fromEntries(
      Object.entries(transitions).map(([id, transition]) => [
        id,
        {
          left: null,
          right: null,
          duration: 1,
          align: "center",
          component: "builtin/dissolve",
          params: {},
          ...transition,
        },
      ]),
    ),
    markers: {},
  };
}

function video(sequences: Record<string, Sequence>, fps = 30): VideoDocument {
  return {
    format: 1,
    title: "Test",
    canvas: { width: 1920, height: 1080, background: "#000000" },
    fps,
    main: "main",
    sequences,
    meta: {},
  };
}

/** The paths of what is on screen, from the bottom to the top. */
const shown = (document: VideoDocument, time: number) =>
  evaluate(document, "main", time).rows.flatMap((row) =>
    row.layers.map((layer) => layer.path),
  );

test("tracks are drawn from the bottom to the top, without those that are hidden or only sound", () => {
  const document = video({
    main: sequence(
      [
        track("under"),
        track("off", { hidden: true }),
        track("over"),
        track("voice", { kind: "audio" }),
      ],
      {
        title: clip("over", 0, 2, { type: "generated" }),
        city: clip("under", 0, 2),
        gone: clip("off", 0, 2),
        words: clip("voice", 0, 2, { type: "media", asset: "assets/a.wav" }),
      },
    ),
  });
  assert.deepEqual(shown(document, 1), ["city", "title"]);
});

test("a cut belongs to the clip after it, and a disabled clip leaves its place empty", () => {
  const document = video({
    main: sequence([track("v")], {
      a: clip("v", 0, 1),
      b: clip("v", 1, 1),
      c: { ...clip("v", 2, 1), enabled: false },
    }),
  });
  assert.deepEqual(shown(document, 1 - 1 / 30), ["a"]);
  assert.deepEqual(shown(document, 1), ["b"]);
  assert.deepEqual(shown(document, 2.5), []);
  assert.deepEqual(shown(document, 3), []);
});

test("a clip's file time follows its speed and where it starts in the file", () => {
  const document = video({
    main: sequence([track("v")], {
      a: clip("v", 1, 4, { type: "media", source_in: 10, speed: 2 }),
    }),
  });
  const [layer] = evaluate(document, "main", 2.5).rows[0].layers;
  assert.equal(layer.t, 1.5);
  assert.equal(layer.at, 13);
});

test("a file is held at its ends, and goes around when it loops", () => {
  assert.equal(within(-0.5, 4, false), 0);
  assert.equal(within(5, 4, false), 4);
  assert.equal(within(5, 4, true), 1);
  assert.equal(within(-1, 4, true), 3);
});

test("a transition draws both sides over its whole window, each by its own time", () => {
  const document = video({
    main: sequence(
      [track("v")],
      {
        a: clip("v", 0, 2),
        b: clip("v", 2, 2, { type: "media", source_in: 5 }),
      },
      { cross: { left: "a", right: "b", duration: 1 } },
    ),
  });
  const at = (time: number) => evaluate(document, "main", time).rows[0];
  assert.equal(at(1.4).turn, null);
  const middle = at(2);
  assert.deepEqual(
    middle.layers.map(({ path, t, at }) => [path, t, at]),
    [
      ["a", 2, 2],
      ["b", 0, 5],
    ],
  );
  assert.equal(middle.turn?.progress, 0.5);
  assert.deepEqual([middle.turn?.from, middle.turn?.to], ["a", "b"]);
  const early = at(1.5);
  assert.equal(early.turn?.progress, 0);
  assert.equal(early.layers[1].at, 4.5);
  assert.equal(at(2.5).turn, null);
});

test("a transition without its cut, or with a side turned off, does without them", () => {
  const apart = video({
    main: sequence(
      [track("v")],
      { a: clip("v", 0, 1), b: clip("v", 2, 1) },
      { cross: { left: "a", right: "b" } },
    ),
  });
  assert.equal(evaluate(apart, "main", 0.8).rows[0].turn, null);
  const off = video({
    main: sequence(
      [track("v")],
      { a: clip("v", 0, 1), b: { ...clip("v", 1, 1), enabled: false } },
      { cross: { left: "a", right: "b" } },
    ),
  });
  const { turn, layers } = evaluate(off, "main", 1.2).rows[0];
  assert.deepEqual([turn?.from, turn?.to, layers.length], ["a", null, 1]);
});

test("a generated clip stretches with its clip until it has a length", () => {
  const document = video({
    main: sequence([track("v")], {
      a: clip("v", 1, 4, { type: "generated" }),
      b: clip("v", 5, 2, { type: "generated", source_in: 1, length: 9 }),
    }),
  });
  const at = (time: number) =>
    evaluate(document, "main", time).rows[0].layers[0];
  assert.deepEqual([at(2).at, at(2).length], [1, 4]);
  assert.deepEqual([at(6).at, at(6).length, at(6).t], [2, 9, 1]);
});

test("the parts of a split draw exactly what the whole did, parameters and held drawings too", () => {
  const whole = clip("v", 0.5, 4, {
    type: "generated",
    step: 8,
    params: {
      size: {
        $keys: [
          { t: 0, v: 0, ease: "in-out" },
          { t: 3, v: 90, ease: "linear" },
        ],
      },
    },
  });
  const before = sequence([track("v")], { a: whole });
  // Not on a step, so the right part starts in the middle of a drawing.
  const split = splitClip(before, "a", 2.1, {
    fps: 30,
    sourceLength: () => null,
  });
  assert.equal(split.ids.length, 1);
  const drawn = (each: Sequence, frame: number) => {
    const [layer] = evaluate(video({ main: each }), "main", frame / 30).rows[0]
      .layers;
    const { content } = layer.clip;
    assert.equal(content.type, "generated");
    return {
      at: layer.at,
      length: layer.length,
      params:
        content.type === "generated"
          ? paramsAt([], content.params, layer.held)
          : {},
    };
  };
  for (let frame = 15; frame < 135; frame += 1) {
    const [was, is] = [drawn(before, frame), drawn(split.sequence, frame)];
    assert.equal(is.at, was.at, `frame ${frame}`);
    assert.equal(is.length, was.length);
    assert.ok(
      Math.abs(Number(is.params.size) - Number(was.params.size)) < 1e-3,
      `frame ${frame}`,
    );
  }
  assert.equal(
    evaluate(video({ main: split.sequence }), "main", 3).rows[0].layers[0].id,
    split.ids[0],
  );
});

test("a step holds the content while the clip itself goes on", () => {
  const document = video(
    {
      main: sequence([track("v")], {
        a: clip("v", 0, 2, { type: "generated", step: 12 }),
      }),
    },
    24,
  );
  const at = (frame: number) =>
    evaluate(document, "main", frame / 24).rows[0].layers[0];
  assert.equal(at(2).at, at(3).at);
  assert.notEqual(at(3).at, at(4).at);
  assert.notEqual(at(2).t, at(3).t);
});

test("a nested sequence is drawn at its own time, and held on its last frame", () => {
  const document = video({
    main: sequence([track("v")], {
      nest: clip("v", 1, 5, {
        type: "sequence",
        sequence: "inner",
        source_in: 0.5,
      }),
    }),
    inner: sequence([track("i")], { deep: clip("i", 0, 2) }),
  });
  const inner = (time: number) =>
    evaluate(document, "main", time).rows[0].layers[0].nested;
  assert.equal(inner(2)?.rows[0].layers[0].path, "nest/deep");
  assert.equal(inner(2)?.time, 1.5);
  assert.equal(inner(5)?.rows[0].layers[0].t, 1.966667);
});

test("sequences nested in a circle end", () => {
  const document = video({
    main: sequence([track("v")], {
      nest: clip("v", 0, 1, { type: "sequence", sequence: "main" }),
    }),
  });
  let depth = 0;
  let picture = evaluate(document, "main", 0, 1).rows[0].layers[0].nested;
  while (picture) {
    depth += 1;
    picture = picture.rows[0].layers[0].nested;
  }
  assert.equal(depth, 8);
});

test("what is near comes as it will first be drawn, or as it last was", () => {
  const document = video({
    main: sequence(
      [track("v")],
      {
        a: clip("v", 0, 1),
        b: clip("v", 1, 1),
        c: clip("v", 2, 1, { type: "media", source_in: 3 }),
        d: clip("v", 9, 1),
      },
      { cross: { left: "b", right: "c", duration: 0.4 } },
    ),
  });
  const { near } = evaluate(document, "main", 1.2, 1).rows[0];
  assert.deepEqual(
    near.map(({ id, at }) => [id, at]),
    [
      ["a", 0.966667],
      ["c", 2.8],
    ],
  );
  assert.deepEqual(evaluate(document, "main", 1.2).rows[0].near, []);
});
