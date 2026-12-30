import { callTool, type Component } from "@/connection/api";
import { describe } from "@/connection/errors";
import { video } from "@/features/video/video";
import { onChanged } from "@/features/video/watch";
import { createStore, useStore } from "@/lib/store";

type State = {
  /** What the open video can use, by what a clip refers to it by. */
  components: Map<string, Component>;
  /** Changes when any component's code does. */
  code: string;
  error: string | null;
};

const EMPTY: State = { components: new Map(), code: "", error: null };
const store = createStore<State>(EMPTY);
let owner: string | null = null;

video.subscribe(() => {
  const id = video.get()?.id ?? null;
  if (id !== owner) {
    owner = id;
    store.set(EMPTY);
  }
});

async function load(code: string): Promise<void> {
  const id = video.get()?.id;
  if (!id) {
    return;
  }
  try {
    const { components } = await callTool("list_components", { video: id });
    if (id === owner) {
      store.set({
        components: new Map(components.map((each) => [each.ref, each])),
        code,
        error: null,
      });
    }
  } catch (cause) {
    store.set((current) => ({ ...current, error: describe(cause) }));
  }
}

onChanged("components", load);

/** Read them again, as for one that was made a moment ago. */
export const readComponents = () => load(store.get().code);

/** Copy a component into the video as its own, to be changed there; resolves with what a clip refers to it by. */
export async function copyComponent(
  ref: string,
  name: string,
): Promise<string | null> {
  const id = video.get()?.id;
  if (!id) {
    return null;
  }
  try {
    const made = await callTool("copy_component", { video: id, ref, name });
    await load(`${store.get().code}+${made.ref}`);
    return made.ref;
  } catch (cause) {
    store.set((current) => ({ ...current, error: describe(cause) }));
    return null;
  }
}

/** Show a component's folder in the system's file manager. */
export async function showComponent(ref: string): Promise<void> {
  const id = video.get()?.id;
  if (id) {
    await callTool("show_component", { video: id, ref }).catch(
      (cause: unknown) =>
        store.set((current) => ({ ...current, error: describe(cause) })),
    );
  }
}

export const dismissComponentsError = () =>
  store.set((current) => ({ ...current, error: null }));

export function useComponents(): State {
  return useStore(store);
}

export function componentsNow(): Map<string, Component> {
  return store.get().components;
}

export const componentsStore = store;
