import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { Icon } from "@/components/ui/icon";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from "@/components/ui/menu";
import { Tooltip } from "@/components/ui/tooltip";
import type { Fork, Version } from "@/connection/api";
import { assetsNow } from "@/features/assets/assets";
import { componentsNow } from "@/features/library/components";
import { goBackTo, tryFrom, workOn } from "@/features/versions/acting";
import { DiscardDialog } from "@/features/versions/DiscardDialog";
import { ForkTag } from "@/features/versions/ForkTag";
import {
  forkNameOf,
  hasSameComponents,
  isDiscardable,
  type BranchOff,
  type Row,
} from "@/features/versions/graph";
import {
  ContinuationRail,
  LinearRail,
  PassingLines,
  VersionLines,
} from "@/features/versions/Lines";
import { planChangesBetween } from "@/features/plan/compare";
import { changesBetween } from "@/features/versions/review";
import { signedDelta, summarizeChanges } from "@/features/versions/summaries";
import { VersionDetails } from "@/features/versions/VersionDetails";
import {
  compareWith,
  stopComparing,
  useVersions,
  versionDocs,
} from "@/features/versions/versions";
import {
  authorName,
  givenLabel,
  shortVersion,
  versionName,
} from "@/features/versions/words";
import { useDocument } from "@/features/video/video";
import { countLabel } from "@/lib/format";
import { useStore } from "@/lib/store";
import { useAgo } from "@/lib/time";
import { cn } from "@/lib/utils";
import { lengthLabel } from "@/timeline/time";

const LINEAR_GUTTER = 28;

/** Inline form asking what to call a new fork started from `from`. */
function ForkForm({ from, onDone }: { from: Version; onDone: () => void }) {
  const [name, setName] = useState("");
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (name.trim()) {
          void tryFrom(from, name.trim()).then((done) => done && onDone());
        }
      }}
      className="flex items-center gap-1.5 pt-2"
    >
      <Input
        autoFocus
        aria-label="Fork name"
        placeholder={`Fork from ${shortVersion(from)}...`}
        value={name}
        onChange={(event) => setName(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            onDone();
          }
        }}
        className="h-6 flex-1"
      />
      <Button type="submit" size="sm" variant="primary" disabled={!name.trim()}>
        Fork
      </Button>
      <Button size="sm" onClick={onDone}>
        Cancel
      </Button>
    </form>
  );
}

/** Inline callout showing another fork that branched off this version in linear ("This fork") mode. */
function BranchCallout({
  branch,
  hasBelow,
  comparingId,
}: {
  branch: BranchOff;
  hasBelow: boolean;
  comparingId: string | null;
}) {
  const { fork, head, isProposal } = branch;
  const tag = shortVersion(head);
  const isComparing = comparingId === head.id;
  return (
    <div style={{ paddingLeft: LINEAR_GUTTER }} className="relative py-1 pr-3">
      {hasBelow && <ContinuationRail />}
      <span
        aria-hidden
        style={{ left: 14, width: LINEAR_GUTTER - 14 }}
        className="absolute top-0 h-5 border-b border-l border-line-control"
      />
      <div
        className={cn(
          "flex items-center gap-1.5 rounded-md border px-2 py-1 text-caption",
          isComparing
            ? "border-accent-ink/60 bg-accent-soft/50"
            : isProposal
              ? "border-accent-ink/35 bg-accent-soft/25"
              : "border-line bg-field/60",
        )}
      >
        <Icon
          name="fork"
          className={
            isComparing || isProposal ? "text-accent-ink" : "text-ink-muted"
          }
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-1.5">
            <span className="truncate font-medium text-ink">{fork.name}</span>
            <span className="shrink-0 mono-annotation text-ink-muted">
              {tag}
            </span>
          </div>
          <span className="block truncate text-ink-muted">
            {authorName(head)} · {lengthLabel(head.duration)}
          </span>
        </div>
        <Button
          size="sm"
          variant={isComparing ? "primary" : "secondary"}
          onClick={() =>
            isComparing ? stopComparing() : void compareWith(head)
          }
        >
          {isComparing ? "Comparing" : "Compare"}
        </Button>
        <Tooltip content={`Switch to ${fork.name}`}>
          <Button
            size="sm"
            onClick={() => void workOn(fork)}
            className="px-1.5 text-ink-muted hover:text-ink"
          >
            Switch
          </Button>
        </Tooltip>
      </div>
    </div>
  );
}

type Mode =
  | {
      kind: "linear";
      above: boolean;
      aboveDashed: boolean;
      below: boolean;
      branches: BranchOff[];
      skippedAuto: number;
      onShowAuto: () => void;
    }
  | { kind: "graph"; row: Row; gutter: number; current: string | null };

/** One snapshot row on the version rail: shows what changed in it and expands inline to compare or inspect. */
export function VersionRow({
  version,
  parent,
  mode,
  isHead,
  changed,
  isTaken,
  comparing,
  inspectingSelf,
  onToggleInspectSelf,
  busy,
}: {
  version: Version;
  /** Ancestor used to summarize what changed in this version; null for v1. */
  parent: Version | null;
  mode: Mode;
  /** Whether this is the newest snapshot on the active fork. */
  isHead: boolean;
  /** Whether there are uncommitted changes on top of the active fork's newest snapshot. */
  changed: boolean;
  /** Whether another version has identical contents, as after a proposal was restored. */
  isTaken: boolean;
  comparing: boolean;
  /** Whether the clean current head is expanded inline to view its own changes. */
  inspectingSelf: boolean;
  onToggleInspectSelf: () => void;
  busy: boolean;
}) {
  const { history, comparing: activeComparing } = useVersions();
  const docs = useStore(versionDocs);
  const currentDoc = useDocument();
  const [forking, setForking] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const when = useAgo(version.at);

  const tag = shortVersion(version);
  const label = givenLabel(version);
  const isNow = isHead && !changed;
  const isHeadWithUnsaved = isHead && changed;
  const isAgent = version.author.kind === "agent";
  const heads: Fork[] = mode.kind === "graph" ? mode.row.heads : [];
  const isProposal =
    mode.kind === "graph" &&
    isAgent &&
    !isTaken &&
    heads.length > 0 &&
    !heads.some(({ id }) => id === mode.current);
  const paddingLeft = mode.kind === "graph" ? mode.gutter : LINEAR_GUTTER;

  // Compute a concise 1-line summary of what changed in this version relative to its visible parent.
  const selfDoc = docs[version.id] ?? (isNow ? currentDoc : undefined);
  const parentDoc = parent ? docs[parent.id] : undefined;
  let changeSummary: string | null = null;
  if (!parent) {
    const clipCount = selfDoc
      ? Object.keys(selfDoc.sequences[selfDoc.main]?.clips ?? {}).length
      : undefined;
    changeSummary = summarizeChanges([], { hasParent: false, clipCount });
  } else if (selfDoc && parentDoc) {
    const diff = changesBetween(parentDoc, selfDoc, {
      assets: assetsNow(),
      components: componentsNow(),
    });
    changeSummary = summarizeChanges(
      [...diff, ...planChangesBetween(parentDoc, selfDoc)],
      { hasParent: true, components: !hasSameComponents(parent, version) },
    );
  }

  const delta = parent ? signedDelta(parent.duration, version.duration) : null;
  const otherForkLabel =
    mode.kind === "graph" && version.fork !== mode.current && heads.length === 0
      ? forkNameOf(history, version)
      : null;

  const comparingAsWorkingBase = comparing && isHeadWithUnsaved;
  // Comparing `head` with unsaved changes expands inside WorkingNode rather than duplicating the card here.
  const expandedInline =
    (comparing && !isHeadWithUnsaved) || (isNow && inspectingSelf);

  const inspect = () => {
    if (isNow) {
      stopComparing();
      onToggleInspectSelf();
    } else if (comparing) {
      stopComparing();
    } else {
      void compareWith(version, isHeadWithUnsaved ? "current" : "version");
    }
  };

  const menuItems = (
    <>
      <MenuItem
        disabled={isNow}
        onClick={() =>
          comparing
            ? stopComparing()
            : void compareWith(
                version,
                isHeadWithUnsaved ? "current" : "version",
              )
        }
      >
        <Icon name="compare" className="text-ink-muted" />
        {comparing ? "Stop comparing" : "Compare with current"}
      </MenuItem>
      {isHeadWithUnsaved && isDiscardable(history) ? (
        <MenuItem
          disabled={busy}
          onClick={() => setDiscarding(true)}
          className="text-danger"
        >
          <Icon name="reset" className="text-danger" />
          Discard changes to {tag}...
        </MenuItem>
      ) : (
        <MenuItem
          disabled={isNow || busy}
          onClick={() => void goBackTo(version)}
        >
          <Icon name="undo" className="text-ink-muted" />
          Restore {tag}
        </MenuItem>
      )}
      <MenuSeparator />
      <MenuItem onClick={() => setForking(true)}>
        <Icon name="fork" className="text-ink-muted" />
        Fork from {tag}...
      </MenuItem>
    </>
  );

  const linearHasBelow =
    mode.kind === "linear" && (mode.below || mode.skippedAuto > 0);

  return (
    <li>
      {mode.kind === "graph" && heads.length > 0 && (
        <div
          style={{ paddingLeft }}
          className="relative flex flex-wrap gap-1 pt-2 pr-3"
        >
          <PassingLines
            dashedLane0={
              isHead && changed && mode.row.lane === 0 && !mode.row.above
            }
            lanes={[
              ...mode.row.passing,
              ...mode.row.joining,
              ...(mode.row.above ? [mode.row.lane] : []),
            ]}
          />
          {heads.map((each) => (
            <ForkTag
              key={each.id}
              fork={each}
              current={each.id === mode.current}
            />
          ))}
        </div>
      )}
      <ContextMenu>
        <ContextMenuTrigger
          style={{ paddingLeft }}
          className={cn(
            "group relative pr-3 transition-colors",
            version.automatic && !expandedInline ? "py-1.5" : "py-2",
            expandedInline
              ? "bg-accent-soft/35"
              : comparingAsWorkingBase
                ? "bg-field/40"
                : comparing
                  ? "bg-accent-soft/50"
                  : isNow
                    ? "bg-accent-soft/20 hover:bg-accent-soft/35"
                    : "hover:bg-hover/70",
          )}
        >
          {mode.kind === "graph" ? (
            <VersionLines
              lane={mode.row.lane}
              above={mode.row.above}
              aboveDashed={
                isHead && changed && mode.row.lane === 0 && !mode.row.above
              }
              below={mode.row.below}
              passing={mode.row.passing}
              joining={mode.row.joining}
              mark={
                isHead ? "head" : version.automatic ? "automatic" : "version"
              }
              selected={
                expandedInline || (comparing && !comparingAsWorkingBase)
              }
            />
          ) : (
            <LinearRail
              above={mode.above}
              aboveDashed={mode.aboveDashed}
              below={linearHasBelow || mode.branches.length > 0}
              kind={
                isHead ? "head" : version.automatic ? "automatic" : "version"
              }
              selected={
                expandedInline || (comparing && !comparingAsWorkingBase)
              }
            />
          )}
          <div className="flex flex-col">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-expanded={expandedInline}
                aria-current={comparing || isNow || undefined}
                onClick={inspect}
                title={
                  isNow
                    ? inspectingSelf
                      ? "Hide version details"
                      : `Inspect changes in ${tag}`
                    : comparing
                      ? "Stop comparing"
                      : `Compare ${tag} with Current`
                }
                className="-mx-1 flex min-w-0 flex-1 cursor-default items-center gap-1.5 rounded-sm px-1 text-left focus-visible:focus-ring focus-visible:outline-none"
              >
                <span
                  className={cn(
                    "shrink-0 mono-value",
                    isHead || comparing || expandedInline
                      ? "text-accent-ink"
                      : "text-ink-muted",
                  )}
                >
                  {tag}
                </span>
                <span
                  className={cn(
                    "min-w-0 flex-1 truncate",
                    version.automatic
                      ? "text-ink-muted"
                      : isHead || expandedInline
                        ? "font-medium text-ink"
                        : "text-ink",
                  )}
                >
                  {label ?? versionName(version)}
                </span>
              </button>
              {comparing && !comparingAsWorkingBase ? (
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
              ) : expandedInline ? (
                <Tooltip content="Close details">
                  <Button
                    size="sm"
                    icon
                    aria-label="Close details"
                    onClick={onToggleInspectSelf}
                    className="-mr-1"
                  >
                    <Icon name="close" />
                  </Button>
                </Tooltip>
              ) : (
                <>
                  {comparingAsWorkingBase ? (
                    <span className="shrink-0 rounded-sm border border-accent-ink/40 bg-accent-soft/50 px-1.5 py-0.5 text-caption text-accent-ink">
                      Base
                    </span>
                  ) : isNow ? (
                    <span className="shrink-0 rounded-sm bg-accent-soft px-1.5 py-0.5 text-caption font-medium text-accent-ink">
                      Current
                    </span>
                  ) : version.automatic ? (
                    <span className="shrink-0 rounded-sm border border-line px-1 py-0.5 text-caption text-ink-muted">
                      Auto
                    </span>
                  ) : null}
                  {isProposal ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => void compareWith(version)}
                    >
                      Compare
                    </Button>
                  ) : (
                    <Menu>
                      <MenuTrigger
                        render={
                          <Button
                            size="sm"
                            icon
                            aria-label={`Actions for ${tag}`}
                            className="-mr-1 hidden group-focus-within:inline-flex group-hover:inline-flex aria-expanded:inline-flex"
                          />
                        }
                      >
                        <Icon name="more" />
                      </MenuTrigger>
                      <MenuContent align="end">{menuItems}</MenuContent>
                    </Menu>
                  )}
                </>
              )}
            </div>

            {changeSummary && !expandedInline && (
              <button
                type="button"
                tabIndex={-1}
                onClick={inspect}
                className="mt-0.5 block w-full cursor-default truncate text-left text-caption text-ink-muted"
              >
                {changeSummary}
              </button>
            )}

            <button
              type="button"
              tabIndex={-1}
              onClick={inspect}
              className="mt-0.5 flex w-full cursor-default items-baseline gap-1.5 text-left text-caption text-ink-muted"
            >
              <span className="min-w-0 flex-1 truncate">
                <span
                  className={
                    !version.automatic && isAgent
                      ? "font-medium text-ink"
                      : undefined
                  }
                >
                  {authorName(version)}
                </span>
                {otherForkLabel && (
                  <span className="text-ink-muted"> · {otherForkLabel}</span>
                )}
                {" · "}
                {when}
              </span>
              <span className="shrink-0 mono-annotation">
                {lengthLabel(version.duration)}
                {delta && <span className="ml-1 text-ink-faint">{delta}</span>}
              </span>
            </button>

            {expandedInline && (
              <VersionDetails
                version={version}
                parent={parent}
                comparing={comparing ? activeComparing : null}
                isNow={isNow}
                onForked={() => {
                  if (inspectingSelf) {
                    onToggleInspectSelf();
                  }
                }}
              />
            )}
          </div>
          {forking && (
            <ForkForm from={version} onDone={() => setForking(false)} />
          )}
        </ContextMenuTrigger>
        <ContextMenuContent>{menuItems}</ContextMenuContent>
      </ContextMenu>

      {mode.kind === "linear" &&
        mode.branches.map((branch, idx) => (
          <BranchCallout
            key={branch.fork.id}
            branch={branch}
            hasBelow={linearHasBelow || idx < mode.branches.length - 1}
            comparingId={activeComparing?.version.id ?? null}
          />
        ))}

      {mode.kind === "linear" && mode.skippedAuto > 0 && (
        <div
          style={{ paddingLeft: LINEAR_GUTTER }}
          className="relative py-1 pr-3"
        >
          <ContinuationRail />
          <button
            type="button"
            onClick={mode.onShowAuto}
            className="inline-flex cursor-default items-center gap-1 rounded-sm px-1.5 py-0.5 text-caption text-ink-muted hover:bg-hover hover:text-ink focus-visible:focus-ring focus-visible:outline-none"
          >
            <Icon name="clock" className="size-3 text-ink-faint" />
            <span>
              {countLabel(mode.skippedAuto, "auto-save")} hidden · Show
            </span>
          </button>
        </div>
      )}

      <DiscardDialog
        head={version}
        open={discarding}
        onOpenChange={setDiscarding}
      />
    </li>
  );
}
