import type {
  Chat,
  Message,
  RunEvent,
  RunRecord,
} from "../../connection/api.gen.ts";
import {
  finish,
  reasoningStep,
  record,
  summarize,
  text,
  toolStep,
  type Step,
} from "./steps.ts";

/** One part of a turn, in the order they came. */
export type Block =
  | {
      kind: "message";
      key: string;
      message: Message;
      /** Whether it was sent to the agent while it worked. */
      steering: boolean;
      /** Whether the agent has yet to take it in. */
      waiting: boolean;
      /** Why it did not reach the agent, when it did not. */
      failed: string | null;
    }
  /** Its agent started a new session, rather than going on in that of the run before. */
  | { kind: "started"; key: string; run: RunRecord }
  /** Its agent has the last message, and has shown nothing since. */
  | { kind: "thinking"; key: string }
  | { kind: "said"; key: string; text: string }
  | {
      kind: "steps";
      key: string;
      steps: Step[];
      started: string;
      finished: string | null;
      state: "running" | "done";
      /** Nothing has followed it yet in a run that goes on, so it stays open. */
      latest: boolean;
    }
  | { kind: "ended"; key: string; run: RunRecord };

/** A message, and what an agent did about it when one was asked. */
export type Turn = {
  key: string;
  /** The run it is; null for a message that is only kept, or whose run is on another computer. */
  run: RunRecord | null;
  blocks: Block[];
  steps: Step[];
  /** Whether its agent is at work. */
  live: boolean;
  /** Whether the agent is done, and the video is checked, or exported too. */
  after: "checking" | "exporting" | null;
};

export type Events = ReadonlyMap<string, RunEvent[]>;

function messageBlock(message: Message, steering = false): Block {
  return {
    kind: "message",
    key: message.id,
    message,
    steering,
    waiting: false,
    failed: null,
  };
}

const latestOf = (steps: Step[]): string =>
  steps
    .map((step) => step.finished ?? step.started)
    .reduce((a, b) => (Date.parse(b) > Date.parse(a) ? b : a));

/** Whether a run is known to have started a session. Its record says so a moment after the run began, but the first in a
 * chat has none to go on in. */
const startsSession = (run: RunRecord, isFirst: boolean): boolean =>
  !run.goes_on &&
  (run.session_id !== null || (isFirst && run.status === "running"));

function turnOf(
  run: RunRecord,
  events: RunEvent[],
  messages: Message[],
  isStart: boolean,
): Turn {
  const [asked, ...others] = messages;
  const isOver = events.some(
    ({ kind }) => kind === "finished" || kind === "failed",
  );
  const turn: Turn = {
    key: run.id,
    run,
    blocks: asked ? [messageBlock(asked)] : [],
    steps: [],
    // Its last event is written a moment before its record says that it ended.
    live: run.status === "running" && !isOver,
    after: null,
  };
  if (isStart) {
    turn.blocks.push({ kind: "started", key: `${run.id}:started`, run });
  }
  const byId = new Map(others.map((message) => [message.id, message]));
  const byKey = new Map<string, Step>();
  // The reasoning that has not ended yet.
  let thinking: Step | null = null;
  const addStep = (step: Step) => {
    let block = turn.blocks.at(-1);
    if (block?.kind !== "steps") {
      block = {
        kind: "steps",
        key: `${run.id}:${turn.blocks.length}`,
        steps: [],
        started: step.started,
        finished: null,
        state: "done",
        latest: false,
      };
      turn.blocks.push(block);
    }
    block.steps.push(step);
    turn.steps.push(step);
  };
  const stopThinking = (time: string) => {
    if (thinking) {
      thinking.finished = time;
      thinking = null;
    }
  };

  for (const event of events) {
    if (event.kind === "steered") {
      // One that reaches the agent has it go on, and the check is made again after.
      turn.after = event.data.error ? turn.after : null;
      const message = byId.get(text(event.data.message) ?? "");
      byId.delete(message?.id ?? "");
      if (message) {
        turn.blocks.push({
          kind: "message",
          key: message.id,
          message,
          steering: true,
          waiting: false,
          failed: text(event.data.error),
        });
      }
    } else if (event.kind === "checking") {
      turn.after = event.data.exports === true ? "exporting" : "checking";
    }
    if (event.kind !== "agent") {
      continue;
    }
    // Whatever the agent does means it goes on, as after a message sent during the check.
    turn.after = null;
    const said = text(event.data.text) ?? "";
    switch (event.data.kind) {
      case "reasoning_started":
        stopThinking(event.time);
        thinking = reasoningStep(run.id, event);
        addStep(thinking);
        break;
      case "reasoning":
        if (!thinking && said.trim()) {
          thinking = reasoningStep(run.id, event);
          addStep(thinking);
        }
        if (thinking) {
          summarize(thinking, said);
          stopThinking(event.time);
        }
        break;
      case "tool_call": {
        stopThinking(event.time);
        const step = toolStep(run.id, event);
        if (step) {
          byKey.set(step.key, step);
          addStep(step);
        }
        break;
      }
      case "tool_result": {
        const id = text(record(event.data.data).tool_call_id);
        const step = byKey.get(`${run.id}:${id}`);
        if (step) {
          finish(step, event);
        }
        break;
      }
      case "message":
        stopThinking(event.time);
        if (said.trim()) {
          turn.blocks.push({
            kind: "said",
            key: `${run.id}:said:${event.time}`,
            text: said,
          });
        }
        break;
    }
  }

  // Those that no event is about: on their way to the agent, or never there when it was gone.
  for (const message of byId.values()) {
    if (!message.is_answer) {
      turn.blocks.push({
        ...(messageBlock(message, true) as Extract<Block, { kind: "message" }>),
        waiting: turn.live,
      });
    }
  }
  for (const step of turn.steps) {
    if (step.state === "running") {
      step.state =
        step.finished !== null ? "done" : turn.live ? "running" : "unfinished";
    }
  }
  const last = turn.blocks.at(-1);
  for (const block of turn.blocks) {
    if (block.kind === "steps") {
      block.state = block.steps.some(({ state }) => state === "running")
        ? "running"
        : "done";
      block.finished = latestOf(block.steps);
      block.latest = turn.live && turn.after === null && block === last;
    }
  }
  const isUnanswered =
    last?.kind === "started" ||
    (last?.kind === "message" && !last.waiting && last.failed === null);
  if (turn.live && turn.after === null && isUnanswered) {
    turn.blocks.push({ kind: "thinking", key: `${run.id}:thinking` });
  }
  if (!turn.live) {
    turn.blocks.push({ kind: "ended", key: `${run.id}:ended`, run });
  }
  return turn;
}

/** A message with no run to show, as when no agent was asked. */
const plainTurn = (message: Message): Turn => ({
  key: message.id,
  run: null,
  blocks: [messageBlock(message)],
  steps: [],
  live: false,
  after: null,
});

// The turn last made of each run, and what it was made from, so one that has not changed keeps its turn.
const made = new Map<string, { from: unknown[]; turn: Turn }>();

/** The turns of a chat, oldest first. */
export function turnsOf(chat: Chat, runs: RunRecord[], events: Events): Turn[] {
  const byRun = new Map<string, Message[]>();
  for (const message of chat.messages) {
    if (message.run !== null) {
      byRun.set(message.run, [...(byRun.get(message.run) ?? []), message]);
    }
  }
  const first = runs.find((run) => run.chat === chat.id);
  const turns: Turn[] = [];
  const shown = new Set<string>();
  for (const message of chat.messages) {
    const run = runs.find(({ id }) => id === message.run);
    const did = events.get(message.run ?? "");
    if (!run || !did) {
      turns.push(plainTurn(message));
      continue;
    }
    if (shown.has(run.id)) {
      continue;
    }
    shown.add(run.id);
    const messages = byRun.get(run.id)!;
    const isStart = startsSession(run, run === first);
    const from = [did, run.status, messages.length, isStart];
    let kept = made.get(run.id);
    if (!kept || kept.from.some((each, index) => each !== from[index])) {
      kept = { from, turn: turnOf(run, did, messages, isStart) };
      made.set(run.id, kept);
    }
    turns.push(kept.turn);
  }
  return turns;
}

/** What a turn that goes on does now. */
export function doingNow(turn: Turn): string {
  if (turn.after) {
    return turn.after === "exporting"
      ? "Exporting the video"
      : "Checking the video";
  }
  const step = turn.steps.findLast(({ state }) => state === "running");
  return step ? `${step.doing} ${step.target}`.trim() : "Working";
}
