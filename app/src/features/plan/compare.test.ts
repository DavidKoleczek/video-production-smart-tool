import assert from "node:assert/strict";
import { test } from "node:test";

import type { VideoDocument } from "../../connection/api.gen.ts";
import { changesOf, comparedSections, planChangesBetween } from "./compare.ts";
import { blankSection } from "./plan.ts";
import type { PlanSection, VideoPlan } from "./types.ts";

const section = (id: string, overrides: Partial<PlanSection> = {}) =>
  blankSection(id, [], { id, title: id.toUpperCase(), ...overrides });

const plan = (...sections: PlanSection[]): VideoPlan => ({
  version: 2,
  wpm: 140,
  sections,
});

const rows = (before: VideoPlan, after: VideoPlan) =>
  comparedSections(before, after).map(({ id, change, isMoved }) => [
    id,
    change,
    isMoved,
  ]);

test("a removed section stays where it was, before what was added there", () => {
  assert.deepEqual(
    rows(
      plan(section("a"), section("b"), section("c")),
      plan(section("a"), section("new"), section("c")),
    ),
    [
      ["a", null, false],
      ["b", "removed", false],
      ["new", "added", false],
      ["c", null, false],
    ],
  );
});

test("sections removed from the start keep their order", () => {
  assert.deepEqual(
    rows(plan(section("a"), section("b"), section("c")), plan(section("c"))),
    [
      ["a", "removed", false],
      ["b", "removed", false],
      ["c", null, false],
    ],
  );
});

test("only the section that was moved is told as moved", () => {
  const before = plan(
    section("a"),
    section("b"),
    section("c"),
    section("d", { summary: "Old." }),
  );
  const after = plan(
    section("d", { summary: "New." }),
    section("a"),
    section("b"),
    section("c"),
  );
  assert.deepEqual(rows(before, after), [
    ["d", "changed", true],
    ["a", null, false],
    ["b", null, false],
    ["c", null, false],
  ]);
  assert.deepEqual(changesOf(comparedSections(before, after)), [
    {
      what: "section",
      id: "d",
      change: "changed",
      name: "D",
      detail: "moved from 4, summary",
    },
  ]);
});

test("of two sections that swapped, the one with another number is told as moved", () => {
  const before = plan(
    section("a"),
    section("gone"),
    section("b"),
    section("c"),
  );
  const after = plan(section("a"), section("c"), section("b"));
  assert.deepEqual(
    changesOf(comparedSections(before, after)).map(({ id, detail }) => [
      id,
      detail,
    ]),
    [
      ["gone", ""],
      ["c", "moved from 4"],
    ],
  );
});

test("a changed section says what is different in it", () => {
  const cue = { id: "name", at: "0:01", text: "Ada" };
  const changes = changesOf(
    comparedSections(
      plan(
        section("a", { duration: 4, narration: "One.", onScreenText: [cue] }),
      ),
      plan(
        section("a", {
          duration: 6,
          narration: "Two.",
          onScreenText: [{ ...cue, at: "0:02" }],
          bullets: "- A point.",
        }),
      ),
    ),
  );
  assert.deepEqual(
    changes.map(({ detail }) => detail),
    ["length, on-screen text, narration, details"],
  );
});

test("how a plan is shown is not a change", () => {
  const before = plan(section("a"));
  const after = { ...plan(section("a", { collapsed: true })), wpm: 180 };
  assert.deepEqual(changesOf(comparedSections(before, after)), []);
});

test("a section without a title goes by its number", () => {
  const changes = changesOf(
    comparedSections(
      plan(section("a")),
      plan(section("a"), section("b", { title: " " })),
    ),
  );
  assert.deepEqual(
    changes.map(({ change, name }) => [change, name]),
    [["added", "Section 2"]],
  );
});

test("a video without a plan is compared as one with nothing in it", () => {
  const without = { meta: {} } as VideoDocument;
  const withPlan = {
    meta: { plan: { sections: [{ id: "a", title: "Intro" }] } },
  } as unknown as VideoDocument;
  const told = (before: VideoDocument, after: VideoDocument) =>
    planChangesBetween(before, after).map(({ change, name }) => [change, name]);
  assert.deepEqual(told(without, withPlan), [["added", "Intro"]]);
  assert.deepEqual(told(withPlan, without), [["removed", "Intro"]]);
  assert.deepEqual(told(without, without), []);
});
