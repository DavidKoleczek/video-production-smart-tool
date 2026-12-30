import assert from "node:assert/strict";
import test from "node:test";

import type { Asset, Clip, VideoDocument } from "../../connection/api.gen.ts";
import {
  addAssetEntry,
  addSection,
  addTextCue,
  composeInitialPrompt,
  computeTimings,
  hasPlan,
  moveSection,
  readPlan,
  removeAssetEntry,
  removeSection,
  removeTextCue,
  resolveExistingSectionVideo,
  sectionCut,
  starterPlan,
  titleFromPrompt,
  updateSection,
  writePlan,
} from "./plan.ts";

function emptyDocument(): VideoDocument {
  return {
    format: 1,
    title: "Demo",
    canvas: { width: 1920, height: 1080, background: "#000000" },
    fps: 30,
    main: "main",
    sequences: {
      main: {
        name: null,
        tracks: [
          {
            id: "video",
            kind: "visual",
            name: "Video",
            hidden: false,
            muted: false,
            solo: false,
            locked: false,
            gain_db: 0,
            duck: null,
            into: null,
            height: null,
            effects: [],
          },
          {
            id: "overlay",
            kind: "visual",
            name: "Overlay",
            hidden: false,
            muted: false,
            solo: false,
            locked: false,
            gain_db: 0,
            duck: null,
            into: null,
            height: null,
            effects: [],
          },
        ],
        clips: {},
        transitions: {},
        markers: {},
      },
    },
    meta: {},
  };
}

function videoAsset(path: string, duration = 20): Asset {
  return {
    path,
    kind: "video",
    size_bytes: 1024,
    modified: "2026-12-28T00:00:00Z",
    duration,
    width: 1920,
    height: 1080,
    fps: 30,
    has_audio: true,
  };
}

function videoClip(start: number, duration: number): Clip {
  return {
    track: "video",
    start,
    duration,
    content: {
      type: "media",
      asset: "assets/demo.mp4",
      source_in: 5,
      speed: 1,
      loop: false,
      step: null,
    },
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
    name: "Opening shot",
    color: null,
    enabled: true,
    note: null,
    meta: {},
  };
}

test("Plan round-trips compactly through document.meta.plan", () => {
  const doc = emptyDocument();
  assert.equal(hasPlan(doc), false);

  let plan = starterPlan();
  const introId = plan.sections[0].id;
  plan = updateSection(plan, introId, {
    summary: "Open with the sound before showing the app.",
    duration: 4,
    transitionOut: "Hard cut into the workspace",
    narration: "[measured] Hello world.",
    bullets: "- Show waveform\n- Hold on impact",
  });
  plan = addTextCue(plan, introId, {
    at: "0:00",
    text: "What does an airlock sound like?",
  }).plan;
  plan = addAssetEntry(plan, introId, {
    asset: "assets/recordings/01.mp4",
    description: "Opening waveform clip",
  }).plan;

  const saved = writePlan(doc, plan);
  assert.equal(hasPlan(saved), true);

  const read = readPlan(saved);
  assert.equal(read.version, 2);
  assert.equal(read.sections.length, 1);
  assert.equal(read.sections[0].title, "Intro");
  assert.equal(read.sections[0].onScreenText[0].at, "0:00");
  assert.equal(read.sections[0].assets[0].asset, "assets/recordings/01.mp4");
  assert.equal(read.sections[0].bullets, "- Show waveform\n- Hold on impact");

  // Default/empty fields are omitted in stored metadata.
  const rawPlan = saved.meta.plan as Record<string, unknown>;
  assert.equal("version" in rawPlan, false);
  assert.equal("wpm" in rawPlan, false);
  const rawSection = (rawPlan.sections as Record<string, unknown>[])[0];
  assert.equal("transitionIn" in rawSection, false);
  assert.equal("collapsed" in rawSection, false);
});

test("section CRUD, reordering, and narration timing work predictably", () => {
  let plan = starterPlan();
  const introId = plan.sections[0].id;
  plan = updateSection(plan, introId, { duration: 4 });

  const second = addSection(plan, "Voice demo", introId, {
    narration:
      "[measured] One two three four five six seven eight nine ten eleven twelve thirteen fourteen.",
  });
  plan = second.plan;
  const third = addSection(plan, "Outro", second.sectionId, { duration: 3 });
  plan = third.plan;

  const timings = computeTimings(plan);
  assert.equal(timings.bySection.get(introId)?.duration, 4);
  assert.equal(timings.bySection.get(second.sectionId)?.source, "narration");
  assert.equal(timings.bySection.get(second.sectionId)?.words, 14);
  assert.equal(timings.bySection.get(second.sectionId)?.duration, 6);
  assert.equal(timings.totalDuration, 13);

  const moved = moveSection(plan, third.sectionId, 0);
  assert.deepEqual(
    moved.sections.map((section) => section.title),
    ["Outro", "Intro", "Voice demo"],
  );

  const withoutCue = removeTextCue(
    addTextCue(plan, introId, { at: "0:01", text: "Hi" }).plan,
    introId,
    "text",
  );
  assert.equal(withoutCue.sections[0].onScreenText.length, 0);

  const withoutAsset = removeAssetEntry(
    addAssetEntry(plan, introId, { description: "Demo clip" }).plan,
    introId,
    "asset",
  );
  assert.equal(withoutAsset.sections[0].assets.length, 0);

  const shrunk = removeSection(plan, second.sectionId);
  assert.equal(shrunk.sections.length, 2);
});

test("resolveExistingSectionVideo returns null when timeline has no overlapping clips and frames when it does", () => {
  const doc = emptyDocument();
  let plan = starterPlan();
  const introId = plan.sections[0].id;
  plan = updateSection(plan, introId, { duration: 4 });
  const body = addSection(plan, "Body", introId, { duration: 6 });
  plan = body.plan;

  const timings = computeTimings(plan);
  const assets = new Map([["assets/demo.mp4", videoAsset("assets/demo.mp4")]]);

  // Empty timeline -> nothing exists for either section.
  assert.equal(
    resolveExistingSectionVideo(
      plan.sections[0],
      timings.bySection.get(introId),
      doc.sequences.main,
      assets,
    ),
    null,
  );

  // Add a clip covering only the first 4 seconds (Intro).
  doc.sequences.main.clips.opening = videoClip(0, 4);

  const introExisting = resolveExistingSectionVideo(
    plan.sections[0],
    timings.bySection.get(introId),
    doc.sequences.main,
    assets,
  );
  assert.ok(introExisting);
  assert.equal(introExisting.clipCount, 1);
  assert.ok(introExisting.frames.length >= 1);
  assert.equal(introExisting.frames[0].asset.path, "assets/demo.mp4");

  // Body (4s..10s) still has no clips -> null.
  const bodyExisting = resolveExistingSectionVideo(
    plan.sections[1],
    timings.bySection.get(body.sectionId),
    doc.sequences.main,
    assets,
  );
  assert.equal(bodyExisting, null);
});

test("sectionCut covers a section on whole frames, up to the end of the timeline", () => {
  const { main } = emptyDocument().sequences;
  const intro = starterPlan().sections[0].id;
  const start = updateSection(starterPlan(), intro, {
    title: "Intro",
    duration: 4.01,
  });
  const { plan, sectionId: body } = addSection(start, "", intro, {
    duration: 6,
  });
  const cut = (section: string) => sectionCut(plan, section, main, 30);

  assert.equal(cut(intro), null);

  main.clips.opening = videoClip(0, 8);
  assert.deepEqual(cut(intro), {
    section: intro,
    label: "Intro",
    from: 0,
    to: 4,
  });
  assert.deepEqual(cut(body), {
    section: body,
    label: "Section 2",
    from: 4,
    to: 8,
  });
  assert.equal(cut("gone"), null);

  // A scene on the timeline says where the section is, over the estimate.
  main.markers.scene = { start: 5, duration: 2, label: "Intro", color: null };
  assert.deepEqual(cut(intro), {
    section: intro,
    label: "Intro",
    from: 5,
    to: 7,
  });
});

test("composeInitialPrompt and titleFromPrompt handle freeform prompt and length", () => {
  assert.equal(
    composeInitialPrompt("Show the app workflow", "about 60 seconds"),
    "Show the app workflow\n\nLength: about 60 seconds",
  );
  assert.equal(composeInitialPrompt("  ", "30s"), "Length: 30s");
  assert.equal(titleFromPrompt(""), "Untitled");
  assert.equal(
    titleFromPrompt("# Demo video for audio tool\nMore details"),
    "Demo video for audio tool",
  );
});
