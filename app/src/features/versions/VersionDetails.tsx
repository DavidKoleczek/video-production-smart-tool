import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { Icon } from "@/components/ui/icon";
import { Segmented } from "@/components/ui/segmented";
import type { Version, VideoDocument } from "@/connection/api";
import { assetsNow } from "@/features/assets/assets";
import { componentsNow } from "@/features/library/components";
import { tryFrom } from "@/features/versions/acting";
import {
  forkNameOf,
  hasSameComponents,
  isAlike,
} from "@/features/versions/graph";
import { planChangesBetween, type PlanChange } from "@/features/plan/compare";
import { changesBetween } from "@/features/versions/review";
import {
  goToChange,
  goToNewestPlanChange,
  goToPlanChange,
  goToSnapshotChange,
  planPlace,
  review,
  takeVersion,
  type Reviewed,
} from "@/features/versions/reviewing";
import {
  countChanges,
  formatChangeCounts,
  lengthComparison,
} from "@/features/versions/summaries";
import {
  compareSince,
  useVersions,
  versionDocs,
  type Comparing,
} from "@/features/versions/versions";
import { changeWords, shortVersion } from "@/features/versions/words";
import { useDocument } from "@/features/video/video";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { lengthOf, timecode } from "@/timeline/time";

const BADGE: Record<
  Reviewed["change"],
  { symbol: string; label: string; className: string }
> = {
  added: {
    symbol: "+",
    label: "Added",
    className: "border-accent-ink/35 bg-accent-soft text-accent-ink",
  },
  changed: {
    symbol: "~",
    label: "Edited",
    className: "border-line-control bg-field text-ink",
  },
  removed: {
    symbol: "-",
    label: "Removed",
    className: "border-danger/35 bg-danger-soft text-danger",
  },
};

/** One scannable row inside a version change list, jumping to its moment or its section of the plan on click. */
export function ChangeListRow({
  change,
  isShown,
  onGo,
}: {
  change: Reviewed | PlanChange;
  isShown: boolean;
  onGo: () => void;
}) {
  const { fps, main, sequences } = useDocument();
  const row = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (isShown) {
      row.current?.scrollIntoView({ block: "nearest" });
    }
  }, [isShown]);
  const badge = BADGE[change.change];
  return (
    <li>
      <button
        ref={row}
        type="button"
        aria-current={isShown || undefined}
        onClick={onGo}
        className={cn(
          "relative flex w-full cursor-default items-start gap-2 rounded-sm px-2 py-1.5 text-left transition-colors focus-visible:focus-ring focus-visible:outline-none",
          isShown
            ? "bg-accent-soft before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-accent-ink"
            : "hover:bg-hover",
        )}
      >
        <span
          aria-label={badge.label}
          className={cn(
            "mt-0.5 grid size-4 shrink-0 place-items-center rounded-sm border mono-annotation leading-none",
            badge.className,
          )}
        >
          {badge.symbol}
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span
            className={cn(
              "truncate text-label",
              change.change === "removed"
                ? "text-ink-muted line-through"
                : "text-ink",
            )}
          >
            {change.name}
          </span>
          <span className="truncate text-caption text-ink-muted">
            {changeWords(change)}
            {change.what !== "section" &&
              change.sequence !== main &&
              `, in ${sequences[change.sequence]?.name ?? change.sequence}`}
          </span>
        </span>
        <span className="mt-0.5 shrink-0 mono-annotation text-ink-muted">
          {change.what === "section" ? "Plan" : timecode(change.at, fps)}
        </span>
      </button>
    </li>
  );
}

/** What differs on the timeline, then in the plan. */
function ChangeRows({
  changes,
  plan,
  at,
  section,
  onGo,
  onGoToSection,
}: {
  changes: Reviewed[];
  plan: PlanChange[];
  /** The one of `changes` that shows, and the section of the plan that does. */
  at: number | null;
  section: string | null;
  onGo: (index: number) => void;
  onGoToSection: (id: string) => void;
}) {
  return (
    <>
      {changes.map((change, index) => (
        <ChangeListRow
          key={`${change.sequence}/${change.what}/${change.id}`}
          change={change}
          isShown={index === at}
          onGo={() => onGo(index)}
        />
      ))}
      {plan.map((change) => (
        <ChangeListRow
          key={`plan/${change.id}`}
          change={change}
          isShown={change.id === section}
          onGo={() => onGoToSection(change.id)}
        />
      ))}
    </>
  );
}

/** Inline scrollable diff list for working changes (`vHead to Current`), rendered inside `WorkingNode`. */
export function WorkingDiffList({ head }: { head: Version }) {
  const { changes, plan, at } = useStore(review);
  const section = useStore(planPlace, (place) => place?.id ?? null);
  const { unsaved_parts: parts } = useVersions().history;
  const document = useDocument();
  const currentLength = lengthOf(document.sequences[document.main]);
  const headTag = shortVersion(head);
  const lengthNote = lengthComparison(head.duration, currentLength, "Current");
  const counts = formatChangeCounts(countChanges([...changes, ...plan]));

  return (
    <div className="flex flex-col gap-1.5 rounded-md border border-line bg-panel p-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 px-1 text-caption text-ink-muted">
        <span className="mono-annotation text-ink">{headTag} to Current</span>
        <span>
          {counts || (parts.includes("components") && "Component changes")}
          {lengthNote ? ` · ${lengthNote}` : ""}
        </span>
      </div>
      {changes.length + plan.length > 0 ? (
        <ol
          aria-label="Unsaved changes"
          className="max-h-56 overflow-y-auto border-t border-line pt-1"
        >
          <ChangeRows
            changes={changes}
            plan={plan}
            at={at}
            section={section}
            onGo={goToChange}
            onGoToSection={goToPlanChange}
          />
        </ol>
      ) : (
        <p className="border-t border-line px-1 pt-1.5 text-caption text-ink-muted">
          {parts.includes("components")
            ? `Local component files changed since ${headTag}.`
            : `Same timeline and plan as ${headTag}.`}
        </p>
      )}
    </div>
  );
}

/**
 * Inline inspection card for a saved version: shows either how it compares to Current (`vs Current`) or what changed
 * inside the snapshot itself (`In vN`), plus Restore and Fork actions.
 */
export function VersionDetails({
  version,
  parent,
  comparing,
  isNow,
  onForked,
}: {
  version: Version;
  /** The ancestor this version's own changes are measured against; null for v1. */
  parent: Version | null;
  /** Set when this version is actively being compared on the monitor and timeline. */
  comparing: Comparing | null;
  /** True when this version is the clean current state of the video. */
  isNow: boolean;
  onForked?: () => void;
}) {
  const { history, busy } = useVersions();
  const docs = useStore(versionDocs);
  const {
    changes: compareChanges,
    plan: comparePlan,
    at,
    isOlder,
  } = useStore(review);
  const section = useStore(planPlace, (place) => place?.id ?? null);
  const currentDoc = useDocument();
  const [forking, setForking] = useState(false);
  const [forkName, setForkName] = useState("");

  const tag = shortVersion(version);
  const parentTag = parent ? shortVersion(parent) : null;
  const selfDoc: VideoDocument | undefined =
    comparing?.document ?? docs[version.id] ?? (isNow ? currentDoc : undefined);
  const parentDoc: VideoDocument | undefined = parent
    ? docs[parent.id]
    : undefined;

  const selfChanges: Reviewed[] | null =
    parent && parentDoc && selfDoc
      ? changesBetween(parentDoc, selfDoc, {
          assets: assetsNow(),
          components: componentsNow(),
        })
      : null;

  const selfPlan: PlanChange[] =
    parentDoc && selfDoc ? planChangesBetween(parentDoc, selfDoc) : [];

  const effectiveScope = comparing && !comparing.since ? "current" : "self";
  const canToggleScope = !isNow && parent !== null;
  const currentLength = lengthOf(currentDoc.sequences[currentDoc.main]);

  const forkLabel = forkNameOf(history, version);
  const directionHeading =
    effectiveScope === "self"
      ? parentTag
        ? `${parentTag} to ${tag}`
        : `Initial snapshot (${tag})`
      : isOlder
        ? `${tag} to Current`
        : forkLabel && version.fork !== history.current
          ? `Current to ${tag} (${forkLabel})`
          : `Current to ${tag}`;

  const lengthNote =
    effectiveScope === "self"
      ? parent
        ? lengthComparison(parent.duration, version.duration, tag)
        : null
      : isOlder
        ? lengthComparison(version.duration, currentLength, "Current")
        : lengthComparison(currentLength, version.duration, tag);

  const activeChanges =
    effectiveScope === "self" ? (selfChanges ?? []) : compareChanges;
  const activePlan = effectiveScope === "self" ? selfPlan : comparePlan;
  const counts = formatChangeCounts(
    countChanges([...activeChanges, ...activePlan]),
  );

  const startFork = () => {
    const trimmed = forkName.trim();
    if (!trimmed) {
      return;
    }
    void tryFrom(version, trimmed).then((done) => {
      if (done) {
        setForking(false);
        setForkName("");
        onForked?.();
      }
    });
  };

  return (
    <div className="mt-2 flex flex-col gap-2 rounded-md border border-line-control/70 bg-panel p-2.5">
      {canToggleScope && (
        <Segmented
          label="Change view"
          size="sm"
          full
          value={effectiveScope}
          onChange={(next) => compareSince(next === "self" ? parent : null)}
          options={[
            {
              value: "current",
              label: `vs Current (${compareChanges.length + comparePlan.length})`,
            },
            {
              value: "self",
              label:
                selfChanges !== null
                  ? `In ${tag} (${selfChanges.length + selfPlan.length})`
                  : `In ${tag}`,
            },
          ]}
        />
      )}

      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 px-0.5 text-caption text-ink-muted">
        <span className="mono-annotation text-ink">{directionHeading}</span>
        <span>
          {counts}
          {counts && lengthNote ? " · " : ""}
          {lengthNote ?? (counts ? "" : "Same length")}
        </span>
      </div>

      {effectiveScope === "self" && !parent ? (
        <p className="border-t border-line px-0.5 pt-2 text-caption text-ink-muted">
          Starting point of the video.
        </p>
      ) : effectiveScope === "self" && selfChanges === null ? (
        <p className="border-t border-line px-0.5 pt-2 text-caption text-ink-muted">
          Loading changes from {parentTag}...
        </p>
      ) : activeChanges.length + activePlan.length > 0 ? (
        <ol
          aria-label="Changes"
          className="max-h-60 overflow-y-auto border-t border-line pt-1"
        >
          <ChangeRows
            changes={activeChanges}
            plan={activePlan}
            at={effectiveScope === "current" ? at : null}
            section={section}
            onGo={(index) =>
              effectiveScope === "current"
                ? goToChange(index)
                : goToSnapshotChange(activeChanges[index])
            }
            onGoToSection={(id) =>
              comparing || !parent
                ? goToPlanChange(id)
                : void goToNewestPlanChange(parent, id)
            }
          />
        </ol>
      ) : (
        <p className="border-t border-line px-0.5 pt-2 text-caption text-ink-muted">
          {effectiveScope === "self"
            ? parent && isAlike(parent, version)
              ? "Same files as previous version."
              : parent && hasSameComponents(parent, version)
                ? "Same timeline and plan as previous version."
                : "Only local component files changed."
            : "Same timeline and plan as Current."}
        </p>
      )}

      <div className="flex flex-col gap-1.5 border-t border-line pt-2">
        {forking ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              startFork();
            }}
            className="flex items-center gap-1.5"
          >
            <Input
              autoFocus
              aria-label="Fork name"
              placeholder={`Fork from ${tag}, e.g. Shorter`}
              value={forkName}
              onChange={(event) => setForkName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  setForking(false);
                }
              }}
              className="h-6 flex-1"
            />
            <Button
              type="submit"
              size="sm"
              variant="primary"
              disabled={!forkName.trim() || busy}
            >
              Fork
            </Button>
            <Button size="sm" onClick={() => setForking(false)}>
              Cancel
            </Button>
          </form>
        ) : (
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-1.5">
              {!isNow && (
                <Button
                  size="sm"
                  variant="primary"
                  disabled={busy}
                  onClick={() => void takeVersion()}
                >
                  Restore {tag}
                </Button>
              )}
              <Button
                size="sm"
                variant="secondary"
                disabled={busy}
                onClick={() => setForking(true)}
              >
                <Icon name="fork" />
                {isNow ? `Fork from ${tag}` : "Fork"}
              </Button>
            </div>
            {!isNow && (
              <p className="text-caption text-ink-muted">
                Restoring saves a new version without erasing history.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
