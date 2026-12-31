import { callTool, type Chat, type Reference } from "@/connection/api";
import { DEFAULT_CHATS } from "@/connection/api.gen";
import { describe } from "@/connection/errors";
import { activity, goingIn, readActivity } from "@/features/chat/activity";
import { agentIn, type Agent } from "@/features/chat/agents";
import {
  changeDraftOf,
  draft,
  goOnIn,
  marked,
  writeIn,
  type Attached,
  type Written,
} from "@/features/feedback/draft";
import { hasNotes } from "@/features/feedback/frames";
import {
  isSameReference,
  pointed,
  stamped,
} from "@/features/feedback/references";
import { flushVideo, video } from "@/features/video/video";
import { onChanged } from "@/features/video/watch";
import { createStore, useStore } from "@/lib/store";

/** A message on its way to an agent, whose process takes a moment to start. */
export type Pending = {
  /** The chat it goes in; null for a new one. */
  chat: string | null;
  text: string;
  references: Reference[];
  files: string[];
  /** The agent that starts on it; null when it goes to one at work, or there is none. */
  starts: Agent | null;
};

type State = {
  /** Newest first. */
  chats: Chat[];
  /** Whether they were read. */
  read: boolean;
  /** The chat that shows; null for one not started yet. */
  current: string | null;
  /** What the person points at and took off the message, for as long as they point at it. */
  left: Reference[];
  pending: Pending | null;
  /** The runs whose agent was asked to stop and has not yet. */
  stopping: ReadonlySet<string>;
  error: string | null;
};

const EMPTY: State = {
  chats: DEFAULT_CHATS.chats,
  read: false,
  current: null,
  left: [],
  pending: null,
  stopping: new Set(),
  error: null,
};
const chatsStore = createStore<State>(EMPTY);
let owner: string | null = null;

video.subscribe(() => {
  const id = video.get()?.id ?? null;
  if (id !== owner) {
    owner = id;
    chatsStore.set(EMPTY);
  }
});

const change = (next: Partial<State>) =>
  chatsStore.set((current) => ({ ...current, ...next }));

/** Take in the chats there are now, and stay in the one that shows while it is there. */
function takeIn(chats: Chat[], show: string | null) {
  const current = chats.some(({ id }) => id === show) ? show : null;
  const before = chatsStore.get().current;
  change({ chats, read: true, current });
  if (current !== before) {
    writeIn(current);
  }
}

/** Take in the chats once a message was sent in `chat`, which is the one with the id `is`. */
function takeInSent(chats: Chat[], chat: string | null, is: string) {
  // The person may have gone to another chat meanwhile.
  const { current } = chatsStore.get();
  if (current !== chat) {
    takeIn(chats, current);
    return;
  }
  if (chat === null) {
    // What they wrote since would otherwise stay behind.
    goOnIn(is);
  }
  takeIn(chats, is);
}

onChanged("chats", async () => {
  const id = video.get()?.id;
  if (!id) {
    return;
  }
  try {
    const { chats } = await callTool("read_chats", { video: id });
    if (id === owner) {
      // The one written in last comes up when the video opens, and the one that shows stays after that.
      const { read, current } = chatsStore.get();
      takeIn(chats, read ? current : (chats[0]?.id ?? null));
    }
  } catch (cause) {
    change({ error: describe(cause) });
  }
});

export const shownChat = (): string | null => chatsStore.get().current;

/** Show a chat, with what was written in it; null for a new one. */
export function showChat(current: string | null) {
  change({ current, error: null });
  writeIn(current);
}

export const dismissChatError = () => change({ error: null });

const isIn = (references: Reference[], reference: Reference) =>
  references.some((each) => isSameReference(each, reference));

/** Have `references` stay with the message being written, whatever the person points at next. */
export function pin(references: Reference[]) {
  const { kept } = draft.get();
  const added = references.filter((each) => !isIn(kept, each));
  if (added.length > 0) {
    draft.set((current) => ({ ...current, kept: [...kept, ...added] }));
  }
}

/** Take `references` off the message being written, also those that are only pointed at. */
export function leaveOut(references: Reference[]) {
  draft.set((current) => ({
    ...current,
    kept: current.kept.filter((each) => !isIn(references, each)),
  }));
  const { left } = chatsStore.get();
  change({
    left: [...left, ...references.filter((each) => isIn(pointed.get(), each))],
  });
}

/** What the person points at and did not take off or keep, which goes with the message as long as they do. */
export const liveOf = (
  now: Reference[],
  kept: Reference[],
  left: Reference[],
): Reference[] => now.filter((each) => !isIn(kept, each) && !isIn(left, each));

// Taken off for one time of pointing at it, so pointing at it again brings it back.
pointed.subscribe(() => {
  const { left } = chatsStore.get();
  const still = left.filter((each) => isIn(pointed.get(), each));
  if (still.length < left.length) {
    change({ left: still });
  }
});

/** Whether there is something to send: words, or a note at a mark, with every file that goes along here. */
export const saysSomething = ({ text, frames, files }: Written): boolean =>
  (text.trim() !== "" || hasNotes(frames)) &&
  files.every(({ path }) => path !== null);

/**
 * Send what is written, with the marked frames that were added, what was kept with it, and what the person points at.
 * Those frames are marked no more, while another message they were added to keeps them.
 */
export async function sendWritten(): Promise<void> {
  const written = draft.get();
  const chat = shownChat();
  const id = video.get()?.id;
  const live = liveOf(pointed.get(), written.kept, chatsStore.get().left);
  const take = (sent: Written) =>
    changeDraftOf(chat, (now) => ({
      text: now.text === sent.text ? "" : now.text,
      frames: now.frames.filter((each) => !sent.frames.includes(each)),
      kept: now.kept.filter((each) => !isIn(sent.kept, each)),
      files: now.files.filter((each) => !sent.files.includes(each)),
    }));
  take(written);
  const taken = marked.get().filter((each) => written.frames.includes(each));
  marked.set((now) => now.filter((each) => !taken.includes(each)));
  const references = [...written.frames, ...written.kept, ...live];
  const isSent = await send(
    chat,
    written.text.trim(),
    references,
    pathsOf(written.files),
  );
  if (!isSent && video.get()?.id === id) {
    // Back where it was, before what was written since.
    marked.set((now) => [...taken, ...now]);
    changeDraftOf(chat, (now) => ({
      text: [written.text, now.text].filter(Boolean).join("\n"),
      frames: [...written.frames, ...now.frames],
      kept: [...written.kept, ...now.kept],
      files: [...written.files, ...now.files],
    }));
  }
}

const pathsOf = (files: Attached[]): string[] =>
  files.flatMap(({ path }) => path ?? []);

/** Send `text` in the chat that shows, leaving what is written there; resolves with whether it was sent. */
export const sendRequest = (text: string): Promise<boolean> =>
  send(shownChat(), text, [], []);

/**
 * Send a message to the agent of a chat, which starts one unless it is at work, or only keep it where there is no agent;
 * resolves with whether it was, and the video is still open.
 */
async function send(
  chat: string | null,
  text: string,
  references: Reference[],
  files: string[],
): Promise<boolean> {
  const id = video.get()?.id;
  if (!id) {
    return false;
  }
  const { runs } = activity.get();
  const agent = agentIn(chat, runs);
  const starts = goingIn(runs, chat) ? null : agent;
  change({ pending: { chat, text, references, files, starts }, error: null });
  try {
    // What is pointed at has to be in the document the agent reads.
    await flushVideo();
    const said = {
      video: id,
      chat,
      text,
      references: stamped(references),
    };
    if (agent === null) {
      const { chats } = await callTool("send_message", said);
      if (id === owner) {
        takeInSent(chats, chat, chats[0].id);
      }
    } else {
      const asked = await callTool("ask_agent", {
        ...said,
        files,
        model: agent.model.id,
        reasoning_effort: agent.effort,
      });
      // Read first, so the message is followed by its agent rather than being alone for a moment.
      await readActivity();
      if (id === owner) {
        takeInSent(asked.chats.chats, chat, asked.chat);
      }
    }
    return id === owner;
  } catch (cause) {
    if (id === owner) {
      change({ error: describe(cause) });
    }
    return false;
  } finally {
    if (id === owner) {
      change({ pending: null });
    }
  }
}

/** Ask the agent of a chat to stop, which shows until it has. */
export async function stopAgent(chat: string, run: string): Promise<void> {
  const id = video.get()?.id;
  if (!id) {
    return;
  }
  const { stopping } = chatsStore.get();
  change({ stopping: new Set([...stopping, run]), error: null });
  try {
    await callTool("stop_agent", { video: id, chat });
  } catch (cause) {
    if (id === owner) {
      change({ stopping, error: describe(cause) });
    }
  }
}

/** Give a chat another name. An empty one leaves it the one it has. */
export async function renameChat(chat: Chat, typed: string): Promise<void> {
  const id = video.get()?.id;
  const title = typed.trim();
  if (!id || title === "" || title === chat.title) {
    return;
  }
  const rename = (title: string) =>
    change({
      chats: chatsStore
        .get()
        .chats.map((each) => (each.id === chat.id ? { ...each, title } : each)),
    });
  rename(title);
  try {
    await callTool("rename_chat", { video: id, chat: chat.id, name: title });
  } catch (cause) {
    if (id === owner) {
      rename(chat.title);
      change({ error: describe(cause) });
    }
  }
}

export async function deleteChat(chat: string): Promise<void> {
  const id = video.get()?.id;
  if (!id) {
    return;
  }
  try {
    const { chats } = await callTool("delete_chat", { video: id, chat });
    if (id === owner) {
      const { current } = chatsStore.get();
      takeIn(chats, current === chat ? (chats[0]?.id ?? null) : current);
    }
  } catch (cause) {
    change({ error: describe(cause) });
  }
}

/** A message as a prompt for an agent outside the app, with what it is about written out in full. */
export async function promptFor(
  chat: string,
  message: string,
): Promise<string | null> {
  const id = video.get()?.id;
  if (!id) {
    return null;
  }
  try {
    const { text } = await callTool("read_prompt", {
      video: id,
      chat,
      message,
    });
    return text;
  } catch (cause) {
    change({ error: describe(cause) });
    return null;
  }
}

export function useChats(): State {
  return useStore(chatsStore);
}
