import assert from "node:assert/strict";
import { test } from "node:test";

import type { Clip, Sequence, Track } from "../../connection/api.gen.ts";
import { blankClip } from "../../timeline/edits.ts";
import { layoutOf } from "./rows.ts";
import {
  bareCutAt,
  clipsInside,
  decibelsOf,
  detailOf,
  fadeHandles,
  heightOf,
  hitAt,
  transitionBox,
  type Scene,
} from "./zones.ts";

const track = (id: string, kind: Track["kind"]): Track => ({
  id,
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
});

const clip = (on: string, start: number, duration: number): Clip => ({
  ...blankClip(on, start, duration),
  content: {
    type: "media",
    asset: "assets/a.mp4",
    source_in: 0,
    speed: 1,
    loop: false,
    step: null,
  },
});

/** Two shots that touch, a third after a gap, and sound under them, at 100 pixels a second. */
function scene(change: Partial<Scene> = {}): Scene {
  const sequence: Sequence = {
    name: null,
    tracks: [track("video", "visual"), track("voice", "audio")],
    clips: {
      a: clip("video", 0, 2),
      b: clip("video", 2, 2),
      c: clip("video", 6, 1),
      said: clip("voice", 1, 4),
    },
    transitions: {},
    markers: {},
  };
  return {
    sequence,
    layout: layoutOf(sequence),
    scale: 100,
    fps: 30,
    picked: new Set(),
    hasSound: (id) => id === "said",
    ...change,
  };
}

const yOf = ({ layout }: Scene, id: string, at = 0.25) => {
  const row = layout.rows.find((each) => each.track.id === id)!;
  return row.top + row.height * at;
};

test("an edge trims, a cut rolls, and the rest moves", () => {
  const now = scene();
  const at = (x: number) => hitAt(now, x, yOf(now, "video"));
  assert.deepEqual(at(100), { what: "clip", id: "a", zone: "body" });
  assert.deepEqual(at(4), { what: "clip", id: "a", zone: "start" });
  assert.deepEqual(at(194), { what: "clip", id: "a", zone: "end" });
  assert.deepEqual(at(198), { what: "cut", left: "a", right: "b" });
  assert.deepEqual(at(202), { what: "cut", left: "a", right: "b" });
  assert.deepEqual(at(206), { what: "clip", id: "b", zone: "start" });
  assert.deepEqual(at(402), { what: "clip", id: "b", zone: "end" });
  assert.deepEqual(at(500), { what: "lane", track: "video" });
  assert.equal(hitAt(now, 100, 2).what, "outside");
});

test("a narrow clip keeps a middle to move it by", () => {
  const now = scene({ scale: 9 });
  const y = yOf(now, "video");
  assert.deepEqual(hitAt(now, 58.5, y), {
    what: "clip",
    id: "c",
    zone: "body",
  });
  assert.deepEqual(hitAt(now, 55, y), { what: "clip", id: "c", zone: "start" });
  assert.deepEqual(hitAt(now, 62, y), { what: "clip", id: "c", zone: "end" });
});

test("fades are taken under the name, clear of the edge that trims", () => {
  const now = scene();
  const { top } = now.layout.rows[1];
  const said = (x: number, y: number) => hitAt(now, x, top + y);
  assert.deepEqual(said(114, 20), {
    what: "clip",
    id: "said",
    zone: "fade-in",
  });
  assert.deepEqual(said(486, 20), {
    what: "clip",
    id: "said",
    zone: "fade-out",
  });
  assert.deepEqual(said(104, 20), { what: "clip", id: "said", zone: "start" });
  assert.deepEqual(said(114, 40), { what: "clip", id: "said", zone: "body" });
  const faded = { sound: { ...now.sequence.clips.said.sound, fade_in: 1 } };
  assert.equal(fadeHandles(faded, 400, 100).start, 100);
});

test("the volume line is only there on a clip that is picked", () => {
  const now = scene();
  const row = now.layout.rows[1];
  const y = row.top + 4 + 16 + (row.height - 8 - 16) / 2;
  assert.deepEqual(hitAt(now, 300, y), {
    what: "clip",
    id: "said",
    zone: "body",
  });
  assert.deepEqual(hitAt({ ...now, picked: new Set(["said"]) }, 300, y), {
    what: "clip",
    id: "said",
    zone: "volume",
  });
});

test("a line's height and its loudness are the same thing", () => {
  assert.equal(heightOf(0), 0.5);
  assert.ok(Math.abs(decibelsOf(heightOf(-9)) + 9) < 1e-9);
  assert.equal(decibelsOf(0), -60);
  assert.ok(Math.abs(decibelsOf(1) - 12.04) < 0.01);
});

test("a transition is over its cut, wide enough to take, and has edges to pull", () => {
  const now = scene();
  const sequence: Sequence = {
    ...now.sequence,
    transitions: {
      mix: {
        left: "a",
        right: "b",
        duration: 1,
        align: "center",
        component: "builtin/dissolve",
        params: {},
      },
    },
  };
  assert.deepEqual(transitionBox(sequence, "mix", 100), {
    left: 150,
    width: 100,
  });
  assert.deepEqual(transitionBox(sequence, "mix", 4), { left: 6, width: 4 });
  const y = yOf(now, "video");
  const at = (x: number) => hitAt({ ...now, sequence }, x, y);
  assert.deepEqual(at(200), { what: "transition", id: "mix", zone: "body" });
  assert.deepEqual(at(152), { what: "transition", id: "mix", zone: "start" });
  assert.deepEqual(at(247), { what: "transition", id: "mix", zone: "end" });
  assert.equal(bareCutAt({ ...now, sequence }, 200, y), null);
});

test("a cut offers a transition when there is room beside it", () => {
  const now = scene();
  const y = yOf(now, "video");
  assert.equal(bareCutAt(now, 208, y)?.right, "b");
  assert.equal(bareCutAt(now, 230, y), null);
  assert.equal(bareCutAt(now, 600, y), null);
  assert.equal(bareCutAt({ ...now, scale: 10 }, 20, y), null);
});

test("a box takes whatever it touches", () => {
  const { sequence, layout } = scene();
  const inside = (from: number, to: number, bottom: number) =>
    clipsInside(sequence, layout, { from, to, top: 0, bottom });
  assert.deepEqual(inside(1.5, 2.5, 60), ["a", "b"]);
  assert.deepEqual(inside(2.5, 6.5, 200), ["b", "c", "said"]);
  assert.deepEqual(inside(4.2, 5.8, 60), []);
});

test("detail falls away as a clip gets narrow", () => {
  assert.deepEqual(detailOf(10), {
    face: false,
    icon: false,
    name: false,
    badges: false,
    duration: false,
  });
  assert.deepEqual(detailOf(45), {
    face: true,
    icon: true,
    name: true,
    badges: false,
    duration: false,
  });
  assert.ok(detailOf(200).duration);
});
