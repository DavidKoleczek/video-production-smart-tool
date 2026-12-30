import { callTool, type AppHotkey } from "@/connection/api";
import { useSettings } from "@/features/settings/settings";
import { createStore, useStore } from "@/lib/store";

/** Whether the hotkey that records works, as last read; null until it is. */
export const hotkey = createStore<AppHotkey | null>(null);

/** Read whether the hotkey works. With `hold` it is let go of for a moment, so its keys can be typed here. */
export async function refreshHotkey(hold = false): Promise<void> {
  try {
    hotkey.set(await callTool("read_app_hotkey", { hold }));
  } catch {
    // What shows stands in until the next read.
  }
}

/** The keys that record and stop, whatever program is in front; none when they do not work. */
export function useHotkey(): string | undefined {
  const keys = useSettings().settings.record_hotkey;
  const works = useStore(
    hotkey,
    (read) => read !== null && read.is_supported && read.problem === null,
  );
  return works ? (keys ?? undefined) : undefined;
}
