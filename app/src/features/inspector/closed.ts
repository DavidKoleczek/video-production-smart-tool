import { createStore, useStore } from "@/lib/store";

// Explicit user open/close choices, by group id, so opening or closing one carries to the next selection while
// untouched groups follow their default state.
const overrides = createStore<ReadonlyMap<string, boolean>>(new Map());

export function setGroupClosed(name: string, next: boolean) {
  overrides.set((current) => {
    const kept = new Map(current);
    kept.set(name, next);
    return kept;
  });
}

export function useClosed(
  name: string,
  defaultClosed = false,
): [closed: boolean, set: (closed: boolean) => void] {
  const isClosed = useStore(
    overrides,
    (current) => current.get(name) ?? defaultClosed,
  );
  return [isClosed, (next) => setGroupClosed(name, next)];
}
