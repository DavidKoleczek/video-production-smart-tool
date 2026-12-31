import assert from "node:assert/strict";
import { test } from "node:test";

import type {
  Chat,
  Message,
  RunEvent,
  RunRecord,
} from "../../connection/api.gen.ts";
import { doingNow, turnsOf, type Block } from "./thread.ts";

let ids = 0;
const message = (id: string, rest: Partial<Message> = {}): Message => ({
  id,
  at: "2026-03-02T10:00:00Z",
  author: { kind: "person", name: null },
  text: id,
  references: [],
  files: [],
  run: null,
  is_answer: false,
  ...rest,
});
const chat = (...messages: Message[]): Chat => ({
  id: "chat",
  title: "Chat",
  is_named: false,
  at: "2026-03-02T10:00:00Z",
  messages,
});
const run = (id: string, status: RunRecord["status"]): RunRecord => ({
  id,
  prompt: "",
  chat: "chat",
  model: "gpt-6.3-astra",
  reasoning_effort: "high",
  export: true,
  makes_with: {},
  session_id: "session",
  goes_on: false,
  status,
  pid: 1,
  started: "2026-03-02T10:00:00Z",
  finished: null,
  usage: { input_tokens: 0, cached_input_tokens: 0, output_tokens: 0 },
  known: {},
  changed: [],
  error: null,
});
const event = (
  kind: RunEvent["kind"],
  data: Record<string, unknown> = {},
): RunEvent => ({
  time: new Date(Date.UTC(2026, 2, 2, 10, 0, (ids += 1))).toISOString(),
  kind,
  text: "",
  data,
});
const does = (kind: string, data: Record<string, unknown> = {}, text = "") =>
  event("agent", { kind, text, data });
const calls = (id: string, command: string) =>
  does("tool_call", {
    tool_call_id: id,
    tool_name: "commandExecution",
    arguments: { command },
  });
const answers = (id: string, success = true, error = "") =>
  does("tool_result", { tool_call_id: id, success, result: "", error });

const kinds = (blocks: Block[]) => blocks.map(({ kind }) => kind);

test("a run shows what was asked, said, and done, in the order it came", () => {
  const did = [
    event("started"),
    calls("name", 'video-production rename-chat --name "Longer; title"'),
    answers("name"),
    does("reasoning_started"),
    does("reasoning", {}, "**Look first**\nThen change it."),
    calls("look", "video-production view-video --video demo --at 3"),
    answers("look"),
    event("steered", { message: "Slower", error: null }),
    calls("list", "ls"),
    answers("list", false, "No such folder"),
    calls(
      "picture",
      'image-design generate-chatgpt-image "A hill" --name a.png',
    ),
    answers("picture"),
    calls("version", 'video-production name-version --name "Longer"'),
    answers("version"),
    does("message", {}, "It is longer."),
    event("finished", { status: "done" }),
  ];
  const asked = chat(
    message("Longer", { run: "one" }),
    message("Slower", { run: "one" }),
    message("It is longer.", { run: "one", is_answer: true }),
  );

  const [turn, ...others] = turnsOf(
    asked,
    [run("one", "done")],
    new Map([["one", did]]),
  );

  assert.equal(others.length, 0);
  assert.deepEqual(kinds(turn.blocks), [
    "message",
    "started",
    "steps",
    "message",
    "steps",
    "said",
    "ended",
  ]);
  assert.deepEqual(
    turn.steps.map(({ verb, target, state, error }) => [
      verb,
      target,
      state,
      error,
    ]),
    [
      ["Reasoned", "Look first", "done", null],
      ["Looked at the video", "", "done", null],
      ["Ran", "ls", "failed", "No such folder"],
      ["Made a picture", "", "done", null],
    ],
  );
  assert.equal(turn.live, false);
});

test("while an agent is at work it says what it does, and what it has yet to take in", () => {
  const events = [
    event("started"),
    calls("check", "video-production check-video --video demo"),
  ];
  const asked = chat(
    message("Longer", { run: "two" }),
    message("Slower", { run: "two" }),
  );
  const at = (more: RunEvent[]) =>
    turnsOf(
      asked,
      [run("two", "running")],
      new Map([["two", [...events, ...more]]]),
    )[0];

  const working = at([]);
  const exporting = at([
    answers("check"),
    does("message", {}, "Done."),
    event("checking", { exports: true }),
  ]);
  const steered = [
    answers("check"),
    event("checking", { exports: true }),
    event("steered", { message: "Slower", error: null }),
  ];
  const told = at(steered);
  const goingOn = at([
    ...steered,
    calls("look", "video-production view-video --video demo"),
  ]);

  assert.equal(doingNow(working), "Checking the video");
  const last = working.blocks.at(-1);
  assert.ok(last?.kind === "message" && last.steering && last.waiting);
  assert.equal(doingNow(exporting), "Exporting the video");
  assert.equal(doingNow(told), "Working");
  assert.equal(doingNow(goingOn), "Looking at the video");
  assert.equal(kinds(goingOn.blocks).includes("ended"), false);
});

test("an agent that has shown nothing since the last message is thinking", () => {
  const at = (...more: RunEvent[]) =>
    kinds(
      turnsOf(
        chat(
          message("Longer", { run: "four" }),
          message("Slower", { run: "four" }),
        ),
        [run("four", "running")],
        new Map([["four", [event("started"), ...more]]]),
      )[0].blocks,
    );
  const looks = calls("look", "ls");
  const steered = event("steered", { message: "Slower", error: null });
  const missed = event("steered", { message: "Slower", error: "Gone." });

  // The message has yet to reach the agent, which shows on it.
  assert.deepEqual(at(), ["message", "started", "message"]);
  assert.deepEqual(at(looks, steered), [
    "message",
    "started",
    "steps",
    "message",
    "thinking",
  ]);
  assert.equal(at(looks, missed).includes("thinking"), false);
  assert.equal(at(steered, looks).includes("thinking"), false);
  assert.equal(at(steered, event("checking")).includes("thinking"), false);
});

test("a run says which agent a session was started with, and not when it goes on in one", () => {
  const first = {
    ...run("five", "running"),
    session_id: null,
  };
  const at = (second: Partial<RunRecord>) =>
    turnsOf(
      chat(
        message("Longer", { run: "five" }),
        message("Slower", { run: "six" }),
      ),
      [first, { ...run("six", "running"), ...second }],
      new Map([
        ["five", [event("started")]],
        ["six", [event("started")]],
      ]),
    ).map(({ blocks }) => kinds(blocks));
  const starts = ["message", "started", "thinking"];
  const goesOn = ["message", "thinking"];

  // Until its agent is there, whether a later one goes on is not known.
  assert.deepEqual(at({ session_id: null }), [starts, goesOn]);
  assert.deepEqual(at({ goes_on: true }), [starts, goesOn]);
  assert.deepEqual(at({}), [starts, starts]);
});

test("a run whose process is gone has ended, with what it was at left unfinished", () => {
  const [turn] = turnsOf(
    chat(message("Longer", { run: "three" })),
    [run("three", "failed")],
    new Map([["three", [event("started"), calls("look", "ls")]]]),
  );

  assert.deepEqual(kinds(turn.blocks), [
    "message",
    "started",
    "steps",
    "ended",
  ]);
  assert.equal(turn.steps[0].state, "unfinished");
});

test("messages without a run here show as they were kept", () => {
  const turns = turnsOf(
    chat(
      message("Longer", { run: "elsewhere" }),
      message("It is.", { run: "elsewhere", is_answer: true }),
      message("Only a note"),
    ),
    [],
    new Map(),
  );

  assert.deepEqual(
    turns.map(({ run, blocks }) => [run, kinds(blocks)]),
    [
      [null, ["message"]],
      [null, ["message"]],
      [null, ["message"]],
    ],
  );
});
