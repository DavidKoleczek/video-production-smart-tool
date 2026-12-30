import {
  callTool,
  saveOnLeave,
  type Draft,
  type Reference,
} from "@/connection/api";
import { describe } from "@/connection/errors";
import { carriedOver, isBlank } from "@/features/feedback/frames";
import { refreshed } from "@/features/feedback/references";
import { onFlush, video } from "@/features/video/video";
import { machineName } from "@/lib/paths";
import { createStore } from "@/lib/store";

const SAVE_DELAY_MS = 400;

/** A file that goes with a message, for the agent to look at. */
export type Attached = {
  /** What it is known by here: its path on this computer once it is there. */
  id: string;
  name: string;
  /** Null while it is still on its way up, and when it did not arrive. */
  path: string | null;
  /** Why it did not arrive, when it did not. */
  error: string | null;
};

/** The message the person is writing in a chat, with what goes with it, until they send it. */
export type Written = {
  text: string;
  /** The marked frames they added. One that is still in `marked` is the same there and here. */
  frames: Reference[];
  /** What else they kept with it, whatever they point at next. */
  kept: Reference[];
  files: Attached[];
};

export const NOTHING: Written = { text: "", frames: [], kept: [], files: [] };
/** That of the chat that shows. */
export const draft = createStore<Written>(NOTHING);
/** The frames they marked, in the order they did, for any chat, until a message with them is sent. */
export const marked = createStore<Reference[]>([]);
/** Why the last change to these could not be saved. */
export const draftError = createStore<string | null>(null);

// What stands for the chat that is not started yet, which has no id.
const NEW = "";
let owner: string | null = null;
let chat = NEW;
// What is written in each chat, by its id, and what the server has of it, so anything else waits to be saved.
let drafts = new Map<string, Written>();
let saved = new Map<string, Written>();
let savedMarked: Reference[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;
let saving: Promise<void> = Promise.resolve();

export const changeDraft = (next: Partial<Written>) =>
  draft.set((current) => ({ ...current, ...next }));

/** Change what is written in a chat, also when it is not the one that shows. */
export function changeDraftOf(
  id: string | null,
  change: (written: Written) => Written,
) {
  const key = id ?? NEW;
  if (key === chat) {
    draft.set(change);
  } else {
    drafts.set(key, change(drafts.get(key) ?? NOTHING));
    queueSave();
  }
}

/** Change the frames that are marked, also in the messages they were added to. */
export function changeMarked(change: (frames: Reference[]) => Reference[]) {
  const before = marked.get();
  const now = change(before);
  marked.set(now);
  for (const [id, { frames }] of [...drafts]) {
    const next = carriedOver(frames, before, now);
    if (next !== frames) {
      changeDraftOf(id, (written) => ({ ...written, frames: next }));
    }
  }
}

/** Have what is written be in another chat, with what was written there before; null for one not started yet. */
export function writeIn(id: string | null) {
  chat = id ?? NEW;
  draft.set(drafts.get(chat) ?? NOTHING);
}

/** Have what is written in the chat that was not started yet go on in `id`, which is what it became. */
export function goOnIn(id: string) {
  drafts.set(id, drafts.get(NEW) ?? NOTHING);
  drafts.set(NEW, NOTHING);
  queueSave();
}

const attachedAs = (path: string): Attached => ({
  id: path,
  name: machineName(path),
  path,
  error: null,
});

const sentAs = ({ text, frames, kept, files }: Written): Draft => ({
  text,
  references: [...frames, ...kept],
  files: files.flatMap(({ path }) => path ?? []),
});

/** One frame of `among` for each that is the same as it, which is how a message knows those that are still marked. */
const shared = (frames: Reference[], among: Reference[]): Reference[] =>
  frames.map(
    (each) =>
      among.find((one) => JSON.stringify(one) === JSON.stringify(each)) ?? each,
  );

/** `frames` without the notes nothing was written in, as when the page was closed on one. */
const withoutBlanks = (frames: Reference[]): Reference[] =>
  frames
    .map((each) =>
      each.marks.some(isBlank)
        ? { ...each, marks: each.marks.filter((mark) => !isBlank(mark)) }
        : each,
    )
    .filter(({ marks }) => marks.length > 0);

const readFrom = ({ text, references, files }: Draft): Written => ({
  text,
  frames: shared(
    references.filter(({ marks }) => marks.length > 0),
    marked.get(),
  ),
  kept: references.filter(({ marks }) => marks.length === 0),
  files: files.map(attachedAs),
});

video.subscribe(() => {
  const open = video.get();
  const id = open?.id ?? null;
  if (id !== owner) {
    clearTimeout(timer);
    owner = id;
    savedMarked = withoutBlanks(open?.drafts.marked ?? []);
    marked.set(savedMarked);
    drafts = new Map(
      open
        ? [
            [NEW, readFrom(open.drafts)],
            ...Object.entries(open.drafts.chats).map(
              ([each, kept]): [string, Written] => [each, readFrom(kept)],
            ),
          ]
        : [],
    );
    saved = new Map(drafts);
    writeIn(null);
    draftError.set(null);
    return;
  }
  // What is kept with the message is shown as the video has it until it is sent.
  const { kept } = draft.get();
  if (kept.length > 0) {
    const now = kept.map(refreshed);
    if (JSON.stringify(now) !== JSON.stringify(kept)) {
      changeDraft({ kept: now });
    }
  }
});

draft.subscribe(() => {
  if (owner !== null && draft.get() !== (drafts.get(chat) ?? NOTHING)) {
    drafts.set(chat, draft.get());
    queueSave();
  }
});

marked.subscribe(() => {
  if (marked.get() !== savedMarked) {
    queueSave();
  }
});

function queueSave() {
  clearTimeout(timer);
  timer = setTimeout(() => void flush(), SAVE_DELAY_MS);
}

const unsaved = (): [string, Written][] =>
  [...drafts].filter(([each, written]) => written !== saved.get(each));

const argumentsFor = (id: string, each: string, written: Written) => ({
  video: id,
  chat: each === NEW ? null : each,
  draft: sentAs(written),
});

async function save(): Promise<void> {
  const id = owner;
  if (id === null) {
    return;
  }
  try {
    const frames = marked.get();
    if (frames !== savedMarked) {
      await callTool("save_marked", { video: id, frames });
      if (id !== owner) {
        return;
      }
      savedMarked = frames;
      draftError.set(null);
    }
    for (const [each, written] of unsaved()) {
      await callTool("save_draft", argumentsFor(id, each, written));
      if (id !== owner) {
        return;
      }
      saved.set(each, written);
      draftError.set(null);
    }
  } catch (cause) {
    if (id === owner) {
      draftError.set(`What you are writing isn't saved. ${describe(cause)}`);
    }
  }
}

async function flush(): Promise<void> {
  clearTimeout(timer);
  saving = saving.then(save);
  await saving;
}

onFlush(flush);

window.addEventListener("pagehide", () => {
  if (owner === null) {
    return;
  }
  if (marked.get() !== savedMarked) {
    saveOnLeave("save_marked", { video: owner, frames: marked.get() });
  }
  for (const [each, written] of unsaved()) {
    saveOnLeave("save_draft", argumentsFor(owner, each, written));
  }
});
