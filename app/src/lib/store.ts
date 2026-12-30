import { useSyncExternalStore } from "react";

/** A value kept outside of components, for what several of them read or change. */
export type Store<Value> = {
  get: () => Value;
  set: (next: Value | ((current: Value) => Value)) => void;
  subscribe: (listener: () => void) => () => void;
};

export function createStore<Value>(initial: Value): Store<Value> {
  const listeners = new Set<() => void>();
  let value = initial;
  return {
    get: () => value,
    set(next) {
      const changed =
        typeof next === "function"
          ? (next as (current: Value) => Value)(value)
          : next;
      if (changed === value) {
        return;
      }
      value = changed;
      for (const listener of listeners) {
        listener();
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** The store's value, rerendering when it changes. */
export function useStore<Value>(store: Store<Value>): Value;
/** A part of the store's value, rerendering when that part does. `pick` returns something kept, not made anew. */
export function useStore<Value, Part>(
  store: Store<Value>,
  pick: (value: Value) => Part,
): Part;
export function useStore<Value, Part>(
  store: Store<Value>,
  pick?: (value: Value) => Part,
): Value | Part {
  return useSyncExternalStore(store.subscribe, () =>
    pick ? pick(store.get()) : store.get(),
  );
}
