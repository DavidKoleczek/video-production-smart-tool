const IS_MAC = /mac|iphone|ipad/i.test(navigator.platform);

/** What of a key press tells which keys it is, as an event has it or the stage sends it on. */
export type Press = Pick<
  KeyboardEvent,
  "key" | "code" | "ctrlKey" | "shiftKey" | "altKey" | "metaKey"
>;

/** Whether Ctrl is held, or on a Mac the key that stands for it there. */
export function hasControl(
  event: Pick<KeyboardEvent, "ctrlKey" | "metaKey">,
): boolean {
  return IS_MAC ? event.metaKey : event.ctrlKey;
}

const NAMES: Record<string, string> = {
  Space: " ",
  Left: "ArrowLeft",
  Right: "ArrowRight",
  Up: "ArrowUp",
  Down: "ArrowDown",
};

/** Whether a press is `keys`, such as "Ctrl+Shift+Z", "S", or "?". */
export function isPress(press: Press, keys: string): boolean {
  const parts = keys.split("+");
  // "Ctrl++" would split into nothing for the plus itself, which no command uses.
  const named = parts.pop() ?? "";
  const key = NAMES[named] ?? named;
  const letter = /^[A-Z]$/.test(key);
  return (
    hasControl(press) === parts.includes("Ctrl") &&
    press.altKey === parts.includes("Alt") &&
    // A sign such as ? is typed with Shift on some keyboards and without on others.
    (press.shiftKey === parts.includes("Shift") ||
      (!letter && key.length === 1 && key !== " ")) &&
    (letter
      ? press.key.toUpperCase() === key || press.code === `Key${key}`
      : press.key === key)
  );
}

/** Keys as the person's keyboard names them. */
export function keysLabel(keys: string): string {
  return IS_MAC
    ? keys.replace("Ctrl+", "⌘").replace("Shift+", "⇧").replace("Alt+", "⌥")
    : keys;
}

/** Whether a key pressed in `target` belongs to it rather than to the app: typing, or a popup's own keys. */
export function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  return (
    target.isContentEditable ||
    target.closest(
      "input:not([type=range]):not([type=checkbox]), textarea, select, [role=dialog], [role=alertdialog], [role=menu], [role=listbox]",
    ) !== null
  );
}
