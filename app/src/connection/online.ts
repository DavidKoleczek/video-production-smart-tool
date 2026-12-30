import { useSyncExternalStore } from "react";

import { AppError } from "@/connection/errors";

/** What a call fails with when the server does not answer. */
export const UNREACHABLE = "unreachable";
// How often the server is asked whether it answers again, while it does not.
const RECONNECT_EVERY_MS = 2000;

const listeners = new Set<() => void>();
let online = true;
let timer: ReturnType<typeof setTimeout> | undefined;

function set(next: boolean) {
  if (next === online) {
    return;
  }
  online = next;
  for (const listener of listeners) {
    listener();
  }
}

async function ask() {
  try {
    await fetch("/api/health", { cache: "no-store" });
    set(true);
  } catch {
    clearTimeout(timer);
    timer = setTimeout(() => void ask(), RECONNECT_EVERY_MS);
  }
}

/** What `call` answers. When the server does not answer any more, it fails with `UNREACHABLE`. */
export async function answered(call: Promise<Response>): Promise<Response> {
  try {
    const response = await call;
    set(true);
    return response;
  } catch {
    set(false);
    void ask();
    throw new AppError(
      "Video Production's server gave no answer.",
      UNREACHABLE,
    );
  }
}

/** Calls `listener` each time the server stops answering or answers again. */
export function onOnlineChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const isOnline = (): boolean => online;

/** Whether the server answers. */
export function useOnline(): boolean {
  return useSyncExternalStore(onOnlineChange, () => online);
}
