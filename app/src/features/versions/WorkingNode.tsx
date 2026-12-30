import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { Icon } from "@/components/ui/icon";
import { discardWorkingChanges, keepVersion } from "@/features/versions/acting";
import { headOf, isDiscardable } from "@/features/versions/graph";
import { WorkingRail } from "@/features/versions/Lines";
import { workingDiff } from "@/features/versions/reviewing";
import { signedDelta, summarizeChanges } from "@/features/versions/summaries";
import { WorkingDiffList } from "@/features/versions/VersionDetails";
import {
  compareWith,
  stopComparing,
  useVersions,
} from "@/features/versions/versions";
import { shortVersion } from "@/features/versions/words";
import { useDocument, video } from "@/features/video/video";
import { useStore } from "@/lib/store";
import { lengthOf } from "@/timeline/time";

const LINEAR_GUTTER = 28;

/**
 * Top node of the version timeline representing live uncommitted edits on top of the active fork's newest snapshot.
 * Connects straight down into that snapshot on the rail so working changes and saved history read as one sequence.
 */
export function WorkingNode({
  gutter = LINEAR_GUTTER,
  hasBelow,
}: {
  gutter?: number;
  hasBelow: boolean;
}) {
  const { history, busy, comparing } = useVersions();
  const saving = useStore(video, (open) => open?.saving ?? false);
  const diff = useStore(workingDiff);
  const document = useDocument();
  const [label, setLabel] = useState("");
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);

  const head = headOf(history);
  const changed = history.unsaved || saving;
  if (!changed) {
    return null;
  }

  const nextNumber =
    Math.max(0, ...history.versions.map(({ number }) => number)) + 1;
  const headTag = head ? shortVersion(head) : null;
  const comparingHead = head !== null && comparing?.version.id === head.id;
  const comparingOther = comparing !== null && !comparingHead;
  const currentLength = lengthOf(document.sequences[document.main]);
  const delta = head ? signedDelta(head.duration, currentLength) : null;

  const working = [...diff.changes, ...diff.plan];

  const summary = !head
    ? "Not saved as a version yet"
    : diff.headId === head.id
      ? working.length > 0
        ? summarizeChanges(working, { hasParent: true })
        : saving
          ? `Changed since ${headTag}`
          : history.unsaved_parts.includes("components")
            ? `Component changes since ${headTag}`
            : `Plan changes since ${headTag}`
      : `Changed since ${headTag}`;

  const save = async () => {
    setConfirmingDiscard(false);
    if (await keepVersion(label.trim())) {
      setLabel("");
    }
  };

  const discard = async () => {
    if (await discardWorkingChanges()) {
      setConfirmingDiscard(false);
      setLabel("");
    }
  };

  if (comparingOther) {
    return (
      <li
        style={{ paddingLeft: gutter }}
        className="relative border-b border-line bg-field/60 py-2 pr-3"
      >
        <WorkingRail below={hasBelow} />
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <span className="block truncate text-label text-ink">
              Unsaved changes
            </span>
            <span className="block truncate text-caption text-ink-muted">
              {summary}
              {delta ? ` · ${delta}` : ""}
            </span>
          </div>
          <Button
            size="sm"
            variant="secondary"
            disabled={busy}
            onClick={() => void save()}
          >
            Save v{nextNumber}
          </Button>
        </div>
      </li>
    );
  }

  return (
    <li
      aria-label="Unsaved changes"
      style={{ paddingLeft: gutter }}
      className="relative border-b border-line bg-field/60 py-2.5 pr-3"
    >
      <WorkingRail below={hasBelow} />
      <div className="flex flex-col gap-2">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline gap-x-1.5">
              <span className="text-label font-medium text-ink">
                Unsaved changes
              </span>
              {headTag && (
                <span className="mono-annotation text-ink-muted">
                  since {headTag}
                  {delta ? (
                    <span className="text-accent-ink"> · {delta}</span>
                  ) : null}
                </span>
              )}
            </div>
            <p className="truncate text-caption text-ink-muted">{summary}</p>
          </div>
          {head && (
            <Button
              size="sm"
              aria-pressed={comparingHead}
              onClick={() =>
                comparingHead
                  ? stopComparing()
                  : void compareWith(head, "current")
              }
            >
              {comparingHead ? "Hide diff" : "Diff"}
            </Button>
          )}
        </div>

        {comparingHead && head && <WorkingDiffList head={head} />}

        {confirmingDiscard && head && isDiscardable(history) ? (
          <div className="flex flex-col gap-2 rounded-md border border-danger/40 bg-danger-soft/50 p-2">
            <p className="text-caption text-ink">
              Remove unsaved edits and return to{" "}
              <span className="mono-annotation">{headTag}</span>?
            </p>
            <div className="flex items-center justify-end gap-1.5">
              <Button
                size="sm"
                disabled={busy}
                onClick={() => setConfirmingDiscard(false)}
              >
                Cancel
              </Button>
              <Button
                size="sm"
                variant="danger"
                disabled={busy}
                onClick={() => void discard()}
              >
                Discard changes
              </Button>
            </div>
          </div>
        ) : (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
            className="flex flex-col gap-1.5"
          >
            <Input
              aria-label="Version name"
              placeholder="Name this version (optional)"
              value={label}
              onChange={(event) => setLabel(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.currentTarget.blur();
                }
              }}
              className="h-7 w-full"
            />
            <div className="flex items-center gap-1.5">
              <Button
                type="submit"
                size="sm"
                variant="primary"
                disabled={busy}
                className="flex-1"
              >
                <Icon name="save" />
                Save as v{nextNumber}
              </Button>
              {head && isDiscardable(history) && (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => setConfirmingDiscard(true)}
                >
                  Discard
                </Button>
              )}
            </div>
          </form>
        )}
      </div>
    </li>
  );
}
