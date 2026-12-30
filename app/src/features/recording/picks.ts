import type {
  RecordingDevice,
  RecordingPick,
  RecordingSources,
} from "../../connection/api.gen.ts";

/** Something to record: a window by its id, or a monitor by its number. */
export type Source = { window: string } | { monitor: number };

const isSame = (one: Source, other: Source) =>
  JSON.stringify(one) === JSON.stringify(other);

export const has = (sources: Source[], source: Source): boolean =>
  sources.some((each) => isSame(each, source));

/** One added, or taken out when it is in. */
export const toggled = (sources: Source[], source: Source): Source[] =>
  has(sources, source)
    ? sources.filter((each) => !isSame(each, source))
    : [...sources, source];

/**
 * Which of what was picked last can be recorded now. A window that was opened again since has another id, and is the
 * only one of its program, as the server finds it for the hotkey.
 */
export function sourcesOf(
  picks: RecordingPick[],
  { windows, monitors }: RecordingSources,
): Source[] {
  const found = picks.flatMap((pick): Source[] => {
    if (pick.monitor !== null) {
      const { monitor } = pick;
      return monitors.some(({ number }) => number === monitor)
        ? [{ monitor }]
        : [];
    }
    const same = windows.filter(({ program }) => program === pick.program);
    const window =
      same.find(({ id }) => id === pick.window) ??
      (same.length === 1 ? same[0] : undefined);
    return window ? [{ window: window.id }] : [];
  });
  return found.filter((each, index) => !has(found.slice(0, index), each));
}

/**
 * The id of the microphone or camera to record with: the one that was picked, or the default in its place while it is not
 * connected, as the server takes it for the hotkey; null when none is wanted, or there.
 */
export function deviceOf(
  pick: string | null,
  devices: RecordingDevice[],
): string | null {
  if (pick === null) {
    return null;
  }
  return (devices.find(({ id }) => id === pick) ?? devices[0])?.id ?? null;
}

/** What is listed now, with what was there before in the order it had, so it stays where the person saw it. */
export function inPlace(
  before: RecordingSources | null,
  now: RecordingSources,
): RecordingSources {
  const known = before?.windows ?? [];
  const place = (id: string) => known.findIndex((each) => each.id === id);
  const windows = now.windows.toSorted(
    (one, other) => place(one.id) - place(other.id),
  );
  return { ...now, windows };
}

/** `sources` as they are kept, to be found again by `sourcesOf`. */
export function picksOf(
  sources: Source[],
  { windows }: RecordingSources,
): RecordingPick[] {
  return sources.map((source) =>
    "monitor" in source
      ? { window: null, program: "", monitor: source.monitor }
      : {
          window: source.window,
          program:
            windows.find(({ id }) => id === source.window)?.program ?? "",
          monitor: null,
        },
  );
}
