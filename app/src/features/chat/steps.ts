import type { RunEvent } from "../../connection/api.gen.ts";

/** The icons a step can have, of those the app has. */
export type StepIcon =
  | "check"
  | "export"
  | "eye"
  | "file"
  | "file-edit"
  | "folder"
  | "image"
  | "import"
  | "layers"
  | "link-out"
  | "music"
  | "record"
  | "search"
  | "terminal"
  | "thought";

export type StepState = "running" | "done" | "failed" | "unfinished";

/**
 * One step as a row shows it: a plain verb, what it worked on, and how it went. A tool call, with what it was called
 * with and what came back; or a stretch of reasoning, with the agent's own summary of it when it gave one.
 */
export type Step = {
  kind: "tool" | "reasoning";
  key: string;
  /** The tool's name, as the agent called it. */
  name: string;
  verb: string;
  doing: string;
  icon: StepIcon;
  target: string;
  state: StepState;
  started: string;
  finished: string | null;
  error: string | null;
  input: Record<string, unknown>;
  output: string | null;
  summary: string | null;
};

type Words = { done: string; doing: string; icon: StepIcon };

/** A tool's verb for done and for under way, and its icon, by the name the agent gives the tool. */
const TOOLS: Record<string, Words> = {
  Bash: { done: "Ran", doing: "Running", icon: "terminal" },
  PowerShell: { done: "Ran", doing: "Running", icon: "terminal" },
  commandExecution: { done: "Ran", doing: "Running", icon: "terminal" },
  Read: { done: "Read", doing: "Reading", icon: "file" },
  Edit: { done: "Edited", doing: "Editing", icon: "file-edit" },
  Write: { done: "Wrote", doing: "Writing", icon: "file-edit" },
  fileChange: { done: "Edited", doing: "Editing", icon: "file-edit" },
  Glob: { done: "Searched", doing: "Searching", icon: "search" },
  Grep: { done: "Searched", doing: "Searching", icon: "search" },
  webSearch: { done: "Searched", doing: "Searching", icon: "search" },
  WebSearch: { done: "Searched", doing: "Searching", icon: "search" },
  WebFetch: { done: "Read", doing: "Reading", icon: "link-out" },
  Skill: { done: "Read the skill", doing: "Reading the skill", icon: "file" },
  ToolSearch: {
    done: "Looked up tools",
    doing: "Looking up tools",
    icon: "search",
  },
  imageView: { done: "Looked at", doing: "Looking at", icon: "eye" },
};

const PICTURE_MADE: Words = {
  done: "Made a picture",
  doing: "Making a picture",
  icon: "image",
};
const SOUND_MADE: Words = {
  done: "Made a sound",
  doing: "Making a sound",
  icon: "music",
};

/** The same for the commands of the tool and of those that come with it, which read better as what they do. */
const COMMANDS: Record<string, Words> = {
  "view-video": {
    done: "Looked at the video",
    doing: "Looking at the video",
    icon: "eye",
  },
  "view-assets": {
    done: "Looked at files",
    doing: "Looking at files",
    icon: "eye",
  },
  "speech-to-text": {
    done: "Wrote down what is said",
    doing: "Writing down what is said",
    icon: "music",
  },
  "check-video": {
    done: "Checked the video",
    doing: "Checking the video",
    icon: "check",
  },
  "read-video": {
    done: "Read the video",
    doing: "Reading the video",
    icon: "file",
  },
  "list-components": {
    done: "Looked through the library",
    doing: "Looking through the library",
    icon: "layers",
  },
  "list-assets": {
    done: "Listed the files",
    doing: "Listing the files",
    icon: "folder",
  },
  "import-assets": {
    done: "Added files",
    doing: "Adding files",
    icon: "import",
  },
  export: { done: "Exported", doing: "Exporting", icon: "export" },
  record: { done: "Recorded", doing: "Recording", icon: "record" },
  "record-terminal": {
    done: "Recorded a terminal",
    doing: "Recording a terminal",
    icon: "record",
  },
  "stop-recording": {
    done: "Ended the recording",
    doing: "Ending the recording",
    icon: "record",
  },
  "agent-browser": {
    done: "Used a web page",
    doing: "Using a web page",
    icon: "link-out",
  },
  "cua-driver": {
    done: "Used an app",
    doing: "Using an app",
    icon: "layers",
  },
  "send-input": {
    done: "Used an app",
    doing: "Using an app",
    icon: "layers",
  },
  "design-image": PICTURE_MADE,
  "draw-svg-image": PICTURE_MADE,
  "generate-chatgpt-image": PICTURE_MADE,
  "generate-elevenlabs-image": PICTURE_MADE,
  "generate-openai-image": PICTURE_MADE,
  "create-chatgpt-sfx": SOUND_MADE,
  "create-elevenlabs-sfx": SOUND_MADE,
  "produce-audio": SOUND_MADE,
};
const OWN_COMMAND =
  /\b(?:video-production|image-design|audio-production)(?:\.cmd|\.exe)?\s+([a-z][a-z-]+)/g;
const NAMING = ["rename-chat", "name-version"];
const PICTURE = /\.(png|jpe?g|gif|webp)$/i;
// The arguments that name what a call works on, in the order they are looked for.
const TARGET_ARGUMENTS = [
  "file_path",
  "path",
  "command",
  "pattern",
  "query",
  "url",
  "description",
  "skill",
  "prompt",
];

export function text(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

export function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function firstLine(value: string): string {
  return value.trim().split("\n")[0]?.trim() ?? "";
}

const fileName = (path: string): string =>
  path.split(/[\\/]/).filter(Boolean).pop() ?? path;

/** The commands of the tool, and of those that come with it, that a command runs, each once. */
function ownCommands(command: string): string[] {
  return [
    ...new Set([...command.matchAll(OWN_COMMAND)].map(([, name]) => name)),
  ];
}

/** Whether all a command does is name the chat or the version, which shows as what it is called. */
function onlyNames(command: string): boolean {
  const lines = command.split("\n").filter((line) => line.trim() !== "");
  const own = ownCommands(command);
  return (
    lines.length === 1 &&
    own.length === 1 &&
    NAMING.includes(own[0]) &&
    !/[;&|]/.test(command.replace(/"[^"]*"|'[^']*'/g, ""))
  );
}

/** What a call works on, from what it was called with. */
function targetOf(name: string, input: Record<string, unknown>): string {
  if (name === "fileChange" && Array.isArray(input.changes)) {
    const files = input.changes.map((change) =>
      fileName(text(record(change).path) ?? ""),
    );
    return [...new Set(files.filter(Boolean))].join(", ");
  }
  for (const argument of TARGET_ARGUMENTS) {
    const value = text(input[argument]);
    if (value?.trim()) {
      return argument.includes("path") ? fileName(value) : firstLine(value);
    }
  }
  return "";
}

/** The step a call to a tool is; null for one that is no step, as when the agent names its chat. */
export function toolStep(run: string, event: RunEvent): Step | null {
  const data = record(event.data.data);
  const name = text(data.tool_name) ?? "";
  const input = record(data.arguments);
  const command = text(input.command) ?? "";
  let words = TOOLS[name] ?? { done: name, doing: name, icon: "terminal" };
  let target = targetOf(name, input);
  if (words.icon === "terminal") {
    if (onlyNames(command)) {
      return null;
    }
    const own = ownCommands(command).filter((each) => !NAMING.includes(each));
    if (own.length === 1 && own[0] in COMMANDS) {
      words = COMMANDS[own[0]];
      target = "";
    }
  } else if (name === "Read" && PICTURE.test(target)) {
    words = TOOLS.imageView;
  }
  return {
    kind: "tool",
    key: `${run}:${text(data.tool_call_id) ?? event.time}`,
    name,
    verb: words.done,
    doing: words.doing,
    icon: words.icon,
    target,
    state: "running",
    started: event.time,
    finished: null,
    error: null,
    input,
    output: null,
    summary: null,
  };
}

export function reasoningStep(run: string, event: RunEvent): Step {
  return {
    kind: "reasoning",
    key: `${run}:reasoning:${event.time}`,
    name: "",
    verb: "Reasoned",
    doing: "Reasoning",
    icon: "thought",
    target: "",
    state: "running",
    started: event.time,
    finished: null,
    error: null,
    input: {},
    output: null,
    summary: null,
  };
}

/** Take what the agent said of its reasoning in as the step's summary, whose first line is what the row shows. */
export function summarize(step: Step, summary: string) {
  if (summary.trim()) {
    step.summary = summary;
    step.target = firstLine(summary)
      .replace(/^#+\s*/, "")
      .replace(/\*\*|__/g, "")
      .trim();
  }
}

/** Take in how a call ended. */
export function finish(step: Step, event: RunEvent) {
  const data = record(event.data.data);
  step.finished = event.time;
  step.output = text(data.result);
  step.state = data.success === false ? "failed" : "done";
  step.error =
    data.success === false
      ? (text(data.error) ?? firstLine(step.output ?? "")) || "It failed."
      : null;
}
