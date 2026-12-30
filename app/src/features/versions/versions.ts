import {
  callTool,
  type Version,
  type VersionHistory,
  type VideoDocument,
} from "@/connection/api";
import { DEFAULT_VERSION_HISTORY } from "@/connection/api.gen";
import { describe } from "@/connection/errors";
import { closeHistory } from "@/features/editor/ui";
import { headOf } from "@/features/versions/graph";
import {
  flushVideo,
  replaceVideo,
  settleSaves,
  video,
} from "@/features/video/video";
import { onChanged } from "@/features/video/watch";
import { createStore, useStore } from "@/lib/store";

/** The version the video is being compared with, and which of the two shows. */
export type Comparing = {
  version: Version;
  document: VideoDocument;
  showing: "current" | "version";
  /**
   * The version before it, while what the version itself changed is looked at, or null while that is what differs from
   * the video as it is.
   */
  since: Version | null;
};

type State = {
  history: VersionHistory;
  loaded: boolean;
  /** What is under way, such as a restore or discard. */
  busy: boolean;
  error: string | null;
  comparing: Comparing | null;
  /** The document of the current fork's newest version, cached while there are unsaved changes. */
  headDocument: { id: string; document: VideoDocument } | null;
};

const EMPTY: State = {
  history: DEFAULT_VERSION_HISTORY,
  loaded: false,
  busy: false,
  error: null,
  comparing: null,
  headDocument: null,
};
const store = createStore<State>(EMPTY);
/** Immutable snapshot documents loaded for the open video, keyed by version id. */
export const versionDocs = createStore<Record<string, VideoDocument>>({});

let owner: string | null = null;
let loadingHeadId: string | null = null;
const inFlight = new Set<string>();
const DOC_CONCURRENCY = 4;

video.subscribe(() => {
  const id = video.get()?.id ?? null;
  if (id !== owner) {
    owner = id;
    loadingHeadId = null;
    inFlight.clear();
    store.set(EMPTY);
    versionDocs.set({});
    if (id === null) {
      closeHistory();
    }
  }
});

const change = (next: Partial<State>) =>
  store.set((current) => ({ ...current, ...next }));

function cacheDoc(videoId: string, versionId: string, document: VideoDocument) {
  if (videoId !== owner) {
    return;
  }
  const current = versionDocs.get();
  if (current[versionId] === document) {
    return;
  }
  versionDocs.set({ ...current, [versionId]: document });
}

/**
 * Lazily loads immutable snapshot documents into `versionDocs` for per-version change summaries and parent diffs.
 * Safe to call repeatedly; cached and in-flight ids are skipped.
 */
export function ensureVersionDocs(ids: string[]) {
  const videoId = video.get()?.id;
  if (!videoId) {
    return;
  }
  const cached = versionDocs.get();
  const pending = [...new Set(ids)].filter(
    (each) => !(each in cached) && !inFlight.has(each),
  );
  if (pending.length === 0) {
    return;
  }
  for (const each of pending) {
    inFlight.add(each);
  }
  let cursor = 0;
  const worker = async () => {
    while (cursor < pending.length) {
      const versionId = pending[cursor];
      cursor += 1;
      try {
        const { document } = await callTool("read_version", {
          video: videoId,
          version: versionId,
        });
        cacheDoc(videoId, versionId, document);
      } catch {
        // Non-fatal: rows omit their per-version summary when a snapshot cannot be read.
      } finally {
        inFlight.delete(versionId);
      }
    }
  };
  const workers = Math.min(DOC_CONCURRENCY, pending.length);
  for (let index = 0; index < workers; index += 1) {
    void worker();
  }
}

async function syncHeadDocument(id: string, history: VersionHistory) {
  const head = headOf(history);
  if (!head) {
    loadingHeadId = null;
    if (store.get().headDocument !== null) {
      change({ headDocument: null });
    }
    return;
  }
  const current = store.get().headDocument;
  if (current?.id === head.id) {
    return;
  }
  if (!history.unsaved) {
    if (current !== null) {
      change({ headDocument: null });
    }
    return;
  }
  const cached = versionDocs.get()[head.id];
  if (cached) {
    change({ headDocument: { id: head.id, document: cached } });
    return;
  }
  if (loadingHeadId === head.id) {
    return;
  }
  loadingHeadId = head.id;
  try {
    const { document } = await callTool("read_version", {
      video: id,
      version: head.id,
    });
    cacheDoc(id, head.id, document);
    if (id === owner && headOf(store.get().history)?.id === head.id) {
      change({ headDocument: { id: head.id, document } });
    }
  } catch {
    // Non-fatal: the summary falls back to "Changed since vN" when the head document cannot be read.
  } finally {
    if (loadingHeadId === head.id) {
      loadingHeadId = null;
    }
  }
}

async function changing(
  ask: (id: string) => Promise<VersionHistory>,
  { replace = false, flush = true } = {},
): Promise<boolean> {
  const id = video.get()?.id;
  if (!id) {
    return false;
  }
  change({ busy: true, error: null });
  try {
    if (flush) {
      // A version is of what the server has, so it is given what was changed here first.
      await flushVideo();
    } else {
      await settleSaves();
    }
    const history = await ask(id);
    if (id !== owner) {
      return false;
    }
    if (replace) {
      await replaceVideo();
    }
    if (id !== owner) {
      return false;
    }
    const head = headOf(history);
    const keepHeadDoc =
      store.get().headDocument?.id === head?.id
        ? store.get().headDocument
        : null;
    change({
      history,
      loaded: true,
      busy: false,
      headDocument: keepHeadDoc,
    });
    void syncHeadDocument(id, history);
    return true;
  } catch (cause) {
    if (id === owner) {
      change({ busy: false, error: describe(cause) });
    }
    return false;
  }
}

async function load(): Promise<void> {
  const id = video.get()?.id;
  if (!id) {
    return;
  }
  try {
    const history = await callTool("list_versions", { video: id });
    if (id === owner) {
      const head = headOf(history);
      const keepHeadDoc =
        store.get().headDocument?.id === head?.id
          ? store.get().headDocument
          : null;
      change({ history, loaded: true, headDocument: keepHeadDoc });
      void syncHeadDocument(id, history);
    }
  } catch (cause) {
    change({ error: describe(cause) });
  }
}

onChanged("versions", load);
export const loadVersions = load;

export const saveVersion = (label: string) =>
  changing((id) => callTool("save_version", { video: id, label }));

/** Discard uncommitted changes and return cleanly to the current fork's newest version. */
export async function discardChanges(): Promise<boolean> {
  const done = await changing(
    (id) => callTool("discard_changes", { video: id }),
    { replace: true, flush: false },
  );
  if (done) {
    const { comparing, history } = store.get();
    if (comparing && comparing.version.id === headOf(history)?.id) {
      change({ comparing: null });
    }
  }
  return done;
}

/** Have the video be as it was at `version`, as a new version on top, so the ones since stay. */
export const restoreVersion = (version: string) =>
  changing((id) => callTool("restore_version", { video: id, version }), {
    replace: true,
  });

/** Start another line of versions from `version`, and work on it. */
export const forkVersion = (version: string | null, name: string) =>
  changing((id) => callTool("fork_version", { video: id, version, name }), {
    replace: true,
  });

export const switchFork = (fork: string) =>
  changing((id) => callTool("switch_fork", { video: id, fork }), {
    replace: true,
  });

export const renameFork = (fork: string, name: string) =>
  changing((id) => callTool("rename_fork", { video: id, fork, name }));

/** Show a version beside the video as it is, to look from one to the other. */
export async function compareWith(
  version: Version,
  showing: "current" | "version" = "version",
): Promise<void> {
  const id = video.get()?.id;
  if (!id) {
    return;
  }
  const cached =
    versionDocs.get()[version.id] ??
    (store.get().headDocument?.id === version.id
      ? store.get().headDocument?.document
      : undefined);
  if (cached) {
    change({
      comparing: { version, document: cached, showing, since: null },
      error: null,
    });
    return;
  }
  try {
    const { document } = await callTool("read_version", {
      video: id,
      version: version.id,
    });
    cacheDoc(id, version.id, document);
    if (id === owner) {
      change({
        comparing: { version, document, showing, since: null },
        error: null,
      });
    }
  } catch (cause) {
    change({ error: describe(cause) });
  }
}

export const showCompared = (showing: "current" | "version") =>
  store.set((current) =>
    current.comparing
      ? { ...current, comparing: { ...current.comparing, showing } }
      : current,
  );

/** Look at what the version changed `since` another, or null for what differs from the video as it is. */
export function compareSince(since: Version | null) {
  if (since) {
    ensureVersionDocs([since.id]);
  }
  store.set((current) =>
    current.comparing
      ? { ...current, comparing: { ...current.comparing, since } }
      : current,
  );
}

export const stopComparing = () => change({ comparing: null });

export const dismissVersionsError = () => change({ error: null });

export const versionsStore = store;

export function useVersions(): State {
  return useStore(store);
}
