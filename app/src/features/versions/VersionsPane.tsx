import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { Icon } from "@/components/ui/icon";
import {
  Menu,
  MenuContent,
  MenuGroupLabel,
  MenuItem,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from "@/components/ui/menu";
import { Notice } from "@/components/ui/notice";
import { Segmented } from "@/components/ui/segmented";
import { Switch } from "@/components/ui/switch";
import { Tooltip } from "@/components/ui/tooltip";
import type { Fork } from "@/connection/api";
import { COMMANDS } from "@/features/editor/commands";
import { closeHistory } from "@/features/editor/ui";
import { tryFrom, workOn } from "@/features/versions/acting";
import {
  branchesOnLineage,
  comparisonParentOf,
  forkNameOf,
  graphOf,
  headOf,
  isAlike,
  lineageOf,
  proposalsOf,
  skippedAutoBetween,
} from "@/features/versions/graph";
import { VersionDetails } from "@/features/versions/VersionDetails";
import { VersionRow } from "@/features/versions/VersionRow";
import {
  compareWith,
  dismissVersionsError,
  ensureVersionDocs,
  renameFork,
  stopComparing,
  useVersions,
  versionsStore,
} from "@/features/versions/versions";
import {
  authorName,
  givenLabel,
  shortVersion,
  versionName,
} from "@/features/versions/words";
import { WorkingNode } from "@/features/versions/WorkingNode";
import { gutterFor } from "@/features/versions/lanes";
import { video } from "@/features/video/video";
import { keysLabel } from "@/lib/keys";
import { createStore, useStore } from "@/lib/store";
import { lengthLabel } from "@/timeline/time";

/** Whether automatic safety snapshots show in the list; hidden by default so saved milestones stand out. */
const showsAutomatic = createStore(false);
/** Whether all forks are shown together in the multi-lane graph; kept while the app is open. */
const scopeMode = createStore<"fork" | "all">("fork");
/** Clean current-head version expanded inline to view its own changes; cleared whenever comparison starts. */
const inspectedSelf = createStore<string | null>(null);
/** Maximum number of visible versions whose documents are prefetched for inline 1-line summaries. */
const PREFETCH_LIMIT = 25;

versionsStore.subscribe(() => {
  if (versionsStore.get().comparing !== null && inspectedSelf.get() !== null) {
    inspectedSelf.set(null);
  }
});
video.subscribe(() => {
  if (inspectedSelf.get() !== null) {
    inspectedSelf.set(null);
  }
});

/** Fork switcher, inline rename, scope switch, and new-fork button under the panel title. */
function ForkBar({
  forks,
  current,
  scope,
  onScope,
  onStartFork,
}: {
  forks: Fork[];
  current: string | null;
  scope: "fork" | "all";
  onScope: (next: "fork" | "all") => void;
  onStartFork: () => void;
}) {
  const { history } = useVersions();
  const [typed, setTyped] = useState<string | null>(null);
  const renaming = useRef(false);
  const active = forks.find(({ id }) => id === current) ?? null;

  const headVersion = (headId: string) =>
    history.versions.find(({ id }) => id === headId) ?? null;

  if (typed !== null && active) {
    const commit = () => {
      const name = typed.trim();
      if (name && name !== active.name) {
        void renameFork(active.id, name);
      }
      setTyped(null);
    };
    return (
      <div className="flex h-9 shrink-0 items-center gap-1.5 border-b border-line px-2">
        <Icon name="fork" className="text-ink-muted" />
        <input
          autoFocus
          aria-label="Fork name"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          onFocus={(event) => event.target.select()}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              commit();
            } else if (event.key === "Escape") {
              setTyped(null);
            }
          }}
          className="h-6 min-w-0 flex-1 rounded-sm border border-ink bg-panel px-1.5 text-label text-ink outline-none"
        />
      </div>
    );
  }

  return (
    <div className="flex h-9 shrink-0 items-center gap-1.5 border-b border-line px-2">
      {active ? (
        <Menu
          onOpenChangeComplete={(open) => {
            if (!open && renaming.current) {
              renaming.current = false;
              setTyped(active.name);
            }
          }}
        >
          <MenuTrigger
            render={
              <Button size="sm" className="-ml-1 min-w-0 shrink px-1.5" />
            }
          >
            <Icon name="fork" className="text-ink-muted" />
            <span className="truncate">{active.name}</span>
            <Icon name="chevron" className="text-ink-muted" />
          </MenuTrigger>
          <MenuContent className="w-68">
            <MenuRadioGroup
              value={active.id}
              onValueChange={(id: string) => {
                const next = forks.find((each) => each.id === id);
                if (next && next.id !== active.id) {
                  void workOn(next);
                }
              }}
            >
              <MenuGroupLabel>Forks</MenuGroupLabel>
              {forks.map((each) => {
                const latest = headVersion(each.head);
                return (
                  <MenuRadioItem key={each.id} value={each.id} closeOnClick>
                    <span className="flex items-baseline gap-2">
                      <span className="min-w-0 flex-1 truncate">
                        {each.name}
                      </span>
                      {latest && (
                        <span className="shrink-0 mono-annotation text-ink-muted">
                          {shortVersion(latest)} ·{" "}
                          {lengthLabel(latest.duration)}
                        </span>
                      )}
                    </span>
                  </MenuRadioItem>
                );
              })}
            </MenuRadioGroup>
            <MenuSeparator />
            <MenuItem
              onClick={() => {
                renaming.current = true;
              }}
            >
              <Icon name="rename" className="text-ink-muted" />
              Rename &ldquo;{active.name}&rdquo;
            </MenuItem>
            <MenuItem onClick={onStartFork}>
              <Icon name="add" className="text-ink-muted" />
              New fork...
            </MenuItem>
          </MenuContent>
        </Menu>
      ) : (
        <span className="text-label text-ink-muted">Main</span>
      )}
      <span className="flex-1" />
      {forks.length > 1 && (
        <Segmented
          label="History scope"
          size="sm"
          value={scope}
          onChange={onScope}
          options={[
            { value: "fork", label: "This fork" },
            { value: "all", label: `All (${forks.length})` },
          ]}
        />
      )}
      <Tooltip content="New fork">
        <Button size="sm" icon aria-label="New fork" onClick={onStartFork}>
          <Icon name="add" />
        </Button>
      </Tooltip>
    </div>
  );
}

/** Inline form under the fork bar to create a new fork from the current state. */
function NewForkBar({
  changed,
  headTag,
  busy,
  onDone,
}: {
  changed: boolean;
  headTag: string | null;
  busy: boolean;
  onDone: () => void;
}) {
  const [name, setName] = useState("");
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (name.trim()) {
          void tryFrom(null, name.trim()).then((done) => done && onDone());
        }
      }}
      className="flex shrink-0 flex-col gap-1.5 border-b border-line bg-field/60 p-2.5"
    >
      <p className="text-caption text-ink-muted">
        New fork from {headTag ?? "current state"}
        {changed ? " (keeps current changes)" : ""}
      </p>
      <div className="flex items-center gap-1.5">
        <Input
          autoFocus
          aria-label="New fork name"
          placeholder="Name, e.g. Shorter cut"
          value={name}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              onDone();
            }
          }}
          className="h-6 flex-1"
        />
        <Button
          type="submit"
          size="sm"
          variant="primary"
          disabled={!name.trim() || busy}
        >
          Create
        </Button>
        <Button size="sm" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/**
 * The dedicated Version History panel: unified timeline of unsaved edits, saved checkpoints, branch callouts, inline
 * diff inspection, and fork management.
 */
export function VersionsPane() {
  const { history, loaded, busy, error, comparing } = useVersions();
  const saving = useStore(video, (open) => open?.saving ?? false);
  const automatic = useStore(showsAutomatic);
  const scope = useStore(scopeMode);
  const inspectingSelfId = useStore(inspectedSelf);
  const [creatingFork, setCreatingFork] = useState(false);

  const head = headOf(history);
  const changed = history.unsaved || saving;
  const multiFork = history.forks.length > 1;
  const showAll = multiFork && scope === "all";
  const proposals = showAll ? [] : proposalsOf(history);

  const linear = showAll ? [] : lineageOf(history, automatic);
  const graph = showAll ? graphOf(history, automatic) : null;
  const gutter = graph ? gutterFor(graph.lanes) : 28;
  const branches = showAll ? new Map() : branchesOnLineage(history, linear);
  const skippedAuto =
    showAll || automatic ? new Map() : skippedAutoBetween(history, linear);

  const autoCount = history.versions.filter(
    (version) => version.automatic && version.id !== head?.id,
  ).length;
  const hasToggleableAuto = autoCount > 0;

  // Prefetch snapshot documents for visible versions and their comparison parents so 1-line summaries populate cleanly.
  const visibleVersions = graph ? graph.rows.map((row) => row.version) : linear;
  const docIdsKey = visibleVersions
    .slice(0, PREFETCH_LIMIT)
    .flatMap((version) => {
      const parent = comparisonParentOf(history, version, automatic);
      return parent ? [version.id, parent.id] : [version.id];
    })
    .concat(
      comparing
        ? (() => {
            const parent = comparisonParentOf(
              history,
              comparing.version,
              automatic,
            );
            return parent
              ? [comparing.version.id, parent.id]
              : [comparing.version.id];
          })()
        : [],
    )
    .join(",");

  useEffect(() => {
    if (!loaded || !docIdsKey) {
      return;
    }
    ensureVersionDocs(docIdsKey.split(","));
  }, [loaded, docIdsKey]);

  // If the user is comparing a version that is not one of the visible rows (e.g. a fork proposal while in "This fork"
  // mode, or a hidden automatic snapshot), show its comparison card cleanly above the list.
  const visibleIds = new Set(visibleVersions.map(({ id }) => id));
  const comparingOutsideList =
    comparing !== null && !visibleIds.has(comparing.version.id);
  const comparingOutsideParent = comparingOutsideList
    ? comparisonParentOf(history, comparing.version, automatic)
    : null;
  const comparingOutsideFork = comparingOutsideList
    ? (history.forks.find(({ id }) => id === comparing.version.fork) ?? null)
    : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex h-9 shrink-0 items-center gap-2 border-b border-line px-3">
        <Icon name="version" className="text-ink-muted" />
        <h2 className="min-w-0 flex-1 truncate text-label font-medium text-ink">
          Version history
        </h2>
        <Tooltip
          content="Close version history"
          keys={keysLabel(COMMANDS.versionHistory.keys[0])}
        >
          <Button
            size="sm"
            icon
            aria-label="Close version history"
            onClick={closeHistory}
            className="-mr-1.5"
          >
            <Icon name="close" />
          </Button>
        </Tooltip>
      </header>

      {loaded && (
        <ForkBar
          forks={history.forks}
          current={history.current}
          scope={scope}
          onScope={scopeMode.set}
          onStartFork={() => setCreatingFork(true)}
        />
      )}

      {creatingFork && (
        <NewForkBar
          changed={changed}
          headTag={head ? shortVersion(head) : null}
          busy={busy}
          onDone={() => setCreatingFork(false)}
        />
      )}

      {error && (
        <Notice onDismiss={dismissVersionsError} className="m-2">
          {error}
        </Notice>
      )}

      {proposals.length > 0 && !comparingOutsideList && (
        <div className="flex shrink-0 flex-col border-b border-line bg-accent-soft/30">
          {proposals.map(({ fork, version }) => (
            <div key={fork.id} className="flex items-center gap-2 px-3 py-2">
              <Icon name="fork" className="shrink-0 text-accent-ink" />
              <span className="min-w-0 flex-1 truncate text-caption text-ink">
                {authorName(version)} saved{" "}
                <span className="mono-annotation">{shortVersion(version)}</span>{" "}
                on {fork.name}
              </span>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => void compareWith(version)}
              >
                Compare
              </Button>
            </div>
          ))}
        </div>
      )}

      {comparingOutsideList && comparing && (
        <section
          aria-label="Comparing version"
          className="shrink-0 border-b border-line bg-accent-soft/30 px-3 py-2.5"
        >
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-1.5">
                <span className="shrink-0 mono-value text-accent-ink">
                  {shortVersion(comparing.version)}
                </span>
                <span className="truncate text-label font-medium text-ink">
                  {givenLabel(comparing.version) ??
                    versionName(comparing.version)}
                </span>
              </div>
              <p className="truncate text-caption text-ink-muted">
                On {forkNameOf(history, comparing.version) ?? "another fork"} ·{" "}
                {authorName(comparing.version)} ·{" "}
                {lengthLabel(comparing.version.duration)}
              </p>
            </div>
            {comparingOutsideFork && (
              <Button
                size="sm"
                onClick={() => void workOn(comparingOutsideFork)}
              >
                Switch
              </Button>
            )}
            <Tooltip content="Stop comparing" keys="Esc">
              <Button
                size="sm"
                icon
                aria-label="Stop comparing"
                onClick={stopComparing}
                className="-mr-1"
              >
                <Icon name="close" />
              </Button>
            </Tooltip>
          </div>
          <VersionDetails
            version={comparing.version}
            parent={comparingOutsideParent}
            comparing={comparing}
            isNow={false}
          />
        </section>
      )}

      {loaded && (
        <ol
          aria-label="Versions"
          className="min-h-0 flex-1 overflow-y-auto pb-3"
        >
          <WorkingNode gutter={gutter} hasBelow={visibleVersions.length > 0} />
          {graph
            ? graph.rows.map((row) => {
                const isThisHead = row.version.id === head?.id;
                return (
                  <VersionRow
                    key={row.version.id}
                    version={row.version}
                    parent={comparisonParentOf(history, row.version, automatic)}
                    mode={{
                      kind: "graph",
                      row,
                      gutter,
                      current: history.current,
                    }}
                    isHead={isThisHead}
                    changed={changed}
                    isTaken={history.versions.some(
                      (each) =>
                        each !== row.version && isAlike(each, row.version),
                    )}
                    comparing={comparing?.version.id === row.version.id}
                    inspectingSelf={
                      !comparing && inspectingSelfId === row.version.id
                    }
                    onToggleInspectSelf={() =>
                      inspectedSelf.set((current) =>
                        current === row.version.id ? null : row.version.id,
                      )
                    }
                    busy={busy}
                  />
                );
              })
            : linear.map((version, index) => {
                const isThisHead = version.id === head?.id;
                return (
                  <VersionRow
                    key={version.id}
                    version={version}
                    parent={comparisonParentOf(history, version, automatic)}
                    mode={{
                      kind: "linear",
                      above: index > 0 || (index === 0 && changed),
                      aboveDashed: index === 0 && changed,
                      below: index < linear.length - 1,
                      branches: branches.get(version.id) ?? [],
                      skippedAuto: skippedAuto.get(version.id) ?? 0,
                      onShowAuto: () => showsAutomatic.set(true),
                    }}
                    isHead={isThisHead}
                    changed={changed}
                    isTaken={false}
                    comparing={comparing?.version.id === version.id}
                    inspectingSelf={
                      !comparing && inspectingSelfId === version.id
                    }
                    onToggleInspectSelf={() =>
                      inspectedSelf.set((current) =>
                        current === version.id ? null : version.id,
                      )
                    }
                    busy={busy}
                  />
                );
              })}
          {history.versions.length < 2 && !changed && (
            <li className="p-3 text-caption text-ink-muted">
              Edit the timeline, then save a version to mark a checkpoint you
              can compare, restore, or fork from.
            </li>
          )}
        </ol>
      )}

      {hasToggleableAuto && (
        <footer className="flex h-8 shrink-0 items-center border-t border-line px-3">
          <Switch checked={automatic} onChange={showsAutomatic.set}>
            Show auto-saves ({autoCount})
          </Switch>
        </footer>
      )}
    </div>
  );
}
