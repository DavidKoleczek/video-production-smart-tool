import { updateSettings, settingsNow } from "@/features/settings/settings";
import { createStore } from "@/lib/store";

/** What is open over the editor. */
export type Overlay =
  "shortcuts" | "videos" | "new-video" | "record" | "export" | null;

export const overlay = createStore<Overlay>(null);
/** Whether the dedicated Version History panel is open on the right. */
export const historyOpen = createStore(false);
/** Whether the monitor has the window, with only what goes along with it in time under it. */
export const expanded = createStore(false);
/** What the left pane shows. */
export const leftPane = createStore<"files" | "refs" | "library" | "chats">(
  "files",
);
/** A short word on something that did not go as asked, or that is worth knowing; it goes by itself. */
export const word = createStore<{ text: string; seq: number } | null>(null);

let seq = 0;

/** Say something in passing, along the bottom. */
export function say(text: string) {
  word.set({ text, seq: (seq += 1) });
}

export type SidePane = "files" | "chat" | "inspector";

export function toggleExpanded() {
  if (!expanded.get() && document.activeElement instanceof HTMLElement) {
    // What had the focus is out of sight, or the button for this, which would keep the arrow keys to itself.
    document.activeElement.blur();
  }
  expanded.set((current) => !current);
}

export function togglePane(pane: SidePane) {
  // A pane that is open is out of sight then, and is asked for rather than closed.
  if (expanded.get()) {
    expanded.set(false);
    openPane(pane);
    return;
  }
  // Clicking Chat while Version History is shown returns to Chat rather than hiding the column.
  if (pane === "chat" && historyOpen.get()) {
    historyOpen.set(false);
    if (!settingsNow().chat.open) {
      updateSettings((settings) => ({
        ...settings,
        chat: { ...settings.chat, open: true },
      }));
    }
    return;
  }
  updateSettings((settings) => ({
    ...settings,
    [pane]: { ...settings[pane], open: !settings[pane].open },
  }));
}

export function openPane(pane: SidePane) {
  if (pane === "chat" && historyOpen.get()) {
    historyOpen.set(false);
  }
  if (!settingsNow()[pane].open) {
    updateSettings((settings) => ({
      ...settings,
      [pane]: { ...settings[pane], open: true },
    }));
  }
}

export function toggleHistory() {
  const isSeen = historyOpen.get() && !expanded.get();
  expanded.set(false);
  historyOpen.set(!isSeen);
}

export function openHistory() {
  historyOpen.set(true);
}

export function closeHistory() {
  historyOpen.set(false);
}

let writeInChat: () => void = () => {};

/** Have `focus` put the cursor in the chat's message when it is asked for. */
export function onWriteInChat(focus: () => void) {
  writeInChat = focus;
}

/** Open the chat with the cursor in its message. */
export function goToChat() {
  expanded.set(false);
  historyOpen.set(false);
  openPane("chat");
  // Once the pane has rendered, when it was closed.
  requestAnimationFrame(() => writeInChat());
}
