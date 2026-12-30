import assert from "node:assert/strict";
import { test } from "node:test";

import { fullName, modelIn, type ModelsOfKind } from "./mediaChoice.ts";

const images: ModelsOfKind = {
  kind: "image",
  models: [
    { id: "openai/a", provider: "OpenAI", label: "A", problem: null },
    { id: "chatgpt", provider: "ChatGPT", label: null, problem: null },
  ],
  default: "openai/a",
  setup: "https://example.com",
};

test("a kind goes by the tool's own choice until one that is offered is picked", () => {
  assert.equal(modelIn(images, undefined)?.id, "openai/a");
  assert.equal(modelIn(images, "chatgpt")?.id, "chatgpt");
  assert.equal(modelIn(images, "openai/gone")?.id, "openai/a");
  assert.equal(modelIn({ ...images, default: null }, undefined), null);
});

test("a model is named with its provider, which is enough when that chooses its own", () => {
  assert.deepEqual(images.models.map(fullName), ["OpenAI, A", "ChatGPT"]);
});
