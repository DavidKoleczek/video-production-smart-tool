import assert from "node:assert/strict";
import { test } from "node:test";

import type { Component, Parameter } from "../../connection/api.gen.ts";
import { sectionsOf, settingsOf } from "./sections.ts";

function component(
  ref: string,
  kind: Component["kind"],
  category: string | null,
  labels: string[] = [],
): Component {
  return {
    format: 1,
    kind,
    medium: "picture",
    title: ref.slice(ref.indexOf("/") + 1),
    description: "",
    category,
    runtime: "module",
    entry: "index.js",
    duration: null,
    params: labels.map((label) => ({ label }) as Parameter),
    ref,
    directory: "",
    problem: null,
  };
}

const LIBRARY = [
  component("builtin/sprout", "generator", "Animation"),
  component("builtin/title", "generator", "Titles"),
  component("builtin/map", "generator", "Maps"),
  component("builtin/wipe", "transition", "Plain"),
  component("shared/logo", "generator", "Titles"),
  component("local/title-card", "generator", "Titles"),
  component("local/burn", "transition", null),
];
const titles = (kind: Component["kind"], query = "") =>
  sectionsOf(LIBRARY, kind, query).map(({ title, components }) => [
    title,
    ...components.map(({ ref }) => ref),
  ]);

test("the video's own come first, then the shared ones, then the rest by heading", () => {
  assert.deepEqual(titles("generator"), [
    ["This video's own", "local/title-card"],
    ["Shared in this workspace", "shared/logo"],
    ["Titles", "builtin/title"],
    ["Animation", "builtin/sprout"],
    ["Maps", "builtin/map"],
  ]);
});

test("looking for something goes through every kind", () => {
  assert.deepEqual(titles("generator", "wipe"), [
    ["Transitions, plain", "builtin/wipe"],
  ]);
  assert.deepEqual(titles("effect", "title"), [
    ["This video's own", "local/title-card"],
    ["Shared in this workspace", "shared/logo"],
    ["Titles", "builtin/title"],
  ]);
});

test("what can be set is said in a sentence", () => {
  const said = (...labels: string[]) =>
    settingsOf(component("builtin/a", "effect", null, labels));
  assert.equal(said("Amount"), "Amount.");
  assert.equal(said("Amount", "Size"), "Amount and size.");
  assert.equal(said("A", "B", "C", "D", "E"), "A, b, c, d, and e.");
  assert.equal(said("A", "B", "C", "D", "E", "F"), "A, b, c, d, and 2 more.");
});
