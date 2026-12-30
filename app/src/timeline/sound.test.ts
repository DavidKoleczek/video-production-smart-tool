import assert from "node:assert/strict";
import { test } from "node:test";

import type {
  Clip,
  Sequence,
  Track,
  VideoDocument,
} from "../connection/api.gen.ts";
import { duckAt, gainOf, soundsOf } from "./sound.ts";

type Rest = Partial<Clip["content"]> & { sound?: Partial<Clip["sound"]> };

function clip(
  track: string,
  start: number,
  duration: number,
  rest: Rest = {},
): Clip {
  const { sound, ...content } = rest;
  return {
    track,
    start,
    duration,
    content: {
      type: "media",
      asset: "assets/voice.wav",
      source_in: 0,
      speed: 1,
      loop: false,
      step: null,
      ...content,
    } as Clip["content"],
    enabled: true,
    sound: {
      gain_db: 0,
      pan: 0,
      fade_in: 0,
      fade_out: 0,
      muted: false,
      ...sound,
    },
  } as Clip;
}

function track(id: string, more: Partial<Track> = {}): Track {
  return {
    id,
    kind: "audio",
    muted: false,
    solo: false,
    gain_db: 0,
    duck: null,
    ...more,
  } as Track;
}

function video(sequences: Record<string, Partial<Sequence>>): VideoDocument {
  return {
    fps: 30,
    sequences: Object.fromEntries(
      Object.entries(sequences).map(([id, sequence]) => [
        id,
        { tracks: [], clips: {}, transitions: {}, markers: {}, ...sequence },
      ]),
    ),
  } as unknown as VideoDocument;
}

const near = (value: number, wanted: number) =>
  assert.ok(Math.abs(value - wanted) < 1e-6, `${value} is not ${wanted}`);

test("only files with sound are heard, from any track", () => {
  const document = video({
    main: {
      tracks: [track("v", { kind: "visual" }), track("a")],
      clips: {
        city: clip("v", 0, 2, { asset: "assets/city.mp4" } as Rest),
        photo: clip("v", 2, 2, { asset: "assets/photo.png" } as Rest),
        voice: clip("a", 1, 2),
        off: { ...clip("a", 4, 2), enabled: false },
        mute: clip("a", 6, 2, { sound: { muted: true } }),
      },
    },
  });
  assert.deepEqual(
    soundsOf(document, "main").map(({ path }) => path),
    ["city", "voice"],
  );
});

test("muted tracks are silent, and any solo silences the rest", () => {
  const heard = (more: Partial<Track>, other: Partial<Track>) =>
    soundsOf(
      video({
        main: {
          tracks: [track("a", more), track("b", other)],
          clips: { one: clip("a", 0, 1), two: clip("b", 0, 1) },
        },
      }),
      "main",
    ).map(({ path }) => path);
  assert.deepEqual(heard({ muted: true }, {}), ["two"]);
  assert.deepEqual(heard({ solo: true }, {}), ["one"]);
  assert.deepEqual(heard({ solo: true, muted: true }, {}), []);
});

test("a soloed track with nothing on it silences nothing", () => {
  const heard = (tracks: Track[]) =>
    soundsOf(
      video({ main: { tracks, clips: { one: clip("a", 0, 1) } } }),
      "main",
    ).map(({ path }) => path);
  assert.deepEqual(heard([track("a"), track("b", { solo: true })]), ["one"]);
  // What plays through it is on it as well.
  assert.deepEqual(
    heard([track("a", { into: "b" }), track("b", { solo: true })]),
    ["one"],
  );
});

test("gain is the clip's, its fades', and its track's together", () => {
  const document = video({
    main: {
      tracks: [track("a", { gain_db: -6 })],
      clips: {
        one: clip("a", 10, 4, {
          sound: { gain_db: 6, fade_in: 1, fade_out: 2 },
        }),
      },
    },
  });
  const [sounding] = soundsOf(document, "main");
  near(sounding.gainAt(10), 0);
  near(sounding.gainAt(10.5), Math.SQRT1_2);
  near(sounding.gainAt(11.5), 1);
  near(sounding.gainAt(13), Math.SQRT1_2);
  near(sounding.gainAt(14), 0);
  assert.equal(gainOf(-60), 0);
});

const LIMITER = {
  id: "ceiling",
  component: "builtin/limiter",
  params: {},
  source_in: 0,
  length: null,
  enabled: true,
};

test("a track that plays through another has the gain of both, and comes together with the rest for its effects", () => {
  const heard = (effects: Track["effects"]) =>
    soundsOf(
      video({
        main: {
          tracks: [
            track("hits", { gain_db: -6, into: "strike" }),
            track("siren", { into: "strike" }),
            track("strike", { gain_db: -3, effects }),
          ],
          clips: { hit: clip("hits", 1, 2), siren: clip("siren", 0, 4) },
        },
      }),
      "main",
    );
  const [plain] = heard([]);
  assert.equal(plain.bus, null);
  near(plain.gainAt(2), gainOf(-9));
  // One that is turned off is as if it was not there.
  assert.equal(heard([{ ...LIMITER, enabled: false }])[0].bus, null);

  const [hit, siren] = heard([LIMITER]);
  assert.deepEqual(
    [hit.bus?.path, siren.bus?.path],
    ["track:strike", "track:strike"],
  );
  near(hit.gainAt(2), gainOf(-6));
  near(hit.bus!.gainAt(2), gainOf(-3));
});

test("a track is as silent as those it plays through, and heard alone with them", () => {
  const heard = (hits: Partial<Track>, strike: Partial<Track>) =>
    soundsOf(
      video({
        main: {
          tracks: [
            track("hits", { into: "strike", ...hits }),
            track("strike", strike),
            track("voice"),
          ],
          clips: {
            hit: clip("hits", 0, 1),
            own: clip("strike", 0, 1),
            words: clip("voice", 0, 1),
          },
        },
      }),
      "main",
    ).map(({ path }) => path);
  assert.deepEqual(heard({}, { muted: true }), ["words"]);
  assert.deepEqual(heard({}, { solo: true }), ["hit", "own"]);
  assert.deepEqual(heard({ solo: true }, {}), ["hit"]);
  // One that comes back to itself still ends.
  assert.deepEqual(heard({}, { into: "hits" }), ["hit", "own", "words"]);
});

test("music steps down under what plays through the track it makes room for", () => {
  const sounds = soundsOf(
    video({
      main: {
        tracks: [
          track("take", { into: "voices" }),
          track("voices"),
          track("music", {
            duck: { under: ["voices"], gain_db: -12, attack: 0, release: 0 },
          }),
        ],
        clips: { words: clip("take", 2, 2), bed: clip("music", 0, 10) },
      },
    }),
    "main",
  );
  const bed = sounds.find(({ path }) => path === "bed")!;
  near(bed.gainAt(3), gainOf(-12));
  near(bed.gainAt(5), 1);
});

test("the keys of an effect go by its own clip, however deep that is nested", () => {
  const nested = {
    ...clip("v", 5, 4, { type: "sequence", sequence: "inner" } as Rest),
    effects: [LIMITER],
  };
  const deep = { ...clip("a", 1, 2), effects: [LIMITER] };
  const [sounding] = soundsOf(
    video({
      main: { tracks: [track("v", { kind: "visual" })], clips: { nested } },
      inner: { tracks: [track("a")], clips: { deep } },
    }),
    "main",
  );
  near(sounding.clockAt(7), 1);
  assert.equal(sounding.bus?.path, "nested");
  near(sounding.bus!.clockAt(7), 2);
});

test("a track is down before what it makes room for starts, and stays down across short gaps", () => {
  const stretches = [
    { start: 2, end: 3 },
    { start: 3.3, end: 4 },
  ];
  const at = (time: number) =>
    duckAt(stretches, { attack: 0.2, release: 0.6 }, time);
  near(at(1.8), 0);
  near(at(1.9), 0.5);
  near(at(2), 1);
  near(at(3.1), 5 / 6);
  near(at(3.2), 2 / 3);
  near(at(3.5), 1);
  near(at(4.3), 0.5);
  near(at(5), 0);
});

test("music steps down under a voice, but not under one that is not heard", () => {
  const document = (muted: boolean) =>
    video({
      main: {
        tracks: [
          track("voice", { muted }),
          track("music", {
            duck: { under: ["voice"], gain_db: -12, attack: 0.2, release: 0.6 },
          }),
        ],
        clips: { words: clip("voice", 2, 2), bed: clip("music", 0, 10) },
      },
    });
  const bed = (muted: boolean) =>
    soundsOf(document(muted), "main").find(({ path }) => path === "bed")!;
  near(bed(false).gainAt(3), gainOf(-12));
  near(bed(false).gainAt(1), 1);
  near(bed(true).gainAt(3), 1);
});

test("sounds cross over a transition as loud together as each alone, and none starts before its file does", () => {
  const document = video({
    main: {
      tracks: [track("a")],
      clips: {
        one: clip("a", 0, 2),
        two: clip("a", 2, 2, { source_in: 0.2 } as Rest),
      },
      transitions: {
        cross: {
          left: "one",
          right: "two",
          duration: 1,
          align: "center",
          component: "builtin/dissolve",
          params: {},
        },
      },
    },
  });
  const [one, two] = soundsOf(document, "main");
  assert.deepEqual([one.end, two.start, two.source], [2.5, 1.8, 0]);
  near(one.gainAt(2) ** 2 + two.gainAt(2) ** 2, 1);
  near(one.gainAt(1.4), 1);
  near(two.gainAt(2.6), 1);
});

test("what is nested is heard in the outer sequence's time, cut to its clip, with both gains", () => {
  const document = video({
    main: {
      tracks: [track("v", { kind: "visual" })],
      clips: {
        nest: clip("v", 5, 2, {
          type: "sequence",
          sequence: "inner",
          source_in: 1,
          sound: { gain_db: -6 },
        } as Rest),
      },
    },
    inner: {
      tracks: [track("a")],
      clips: {
        deep: clip("a", 0, 10, {
          source_in: 3,
          speed: 2,
          sound: { gain_db: -6 },
        } as Rest),
      },
    },
  });
  const [deep] = soundsOf(document, "main");
  assert.equal(deep.path, "nest/deep");
  assert.deepEqual([deep.start, deep.end, deep.source], [5, 7, 5]);
  near(deep.gainAt(6), gainOf(-12));
});
