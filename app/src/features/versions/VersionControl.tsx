import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Tooltip } from "@/components/ui/tooltip";
import { COMMANDS } from "@/features/editor/commands";
import { historyOpen, toggleHistory } from "@/features/editor/ui";
import { keepVersion } from "@/features/versions/acting";
import { headOf, proposalsOf } from "@/features/versions/graph";
import { workingDiff } from "@/features/versions/reviewing";
import { useVersions } from "@/features/versions/versions";
import { shortVersion } from "@/features/versions/words";
import { flushVideo, video } from "@/features/video/video";
import { countLabel } from "@/lib/format";
import { keysLabel } from "@/lib/keys";
import { useStore } from "@/lib/store";

/**
 * The single versioning strip in the top bar: one toggle for the Version History panel showing the active fork and
 * latest snapshot, paired with the direct Save action.
 */
export function VersionControl() {
  const { history, loaded, busy } = useVersions();
  const isHistoryOpen = useStore(historyOpen);
  const saving = useStore(video, (open) => open?.saving ?? false);
  const writeError = useStore(video, (open) => open?.error ?? null);
  const diff = useStore(workingDiff);

  if (!loaded) {
    return null;
  }

  const { versions, forks, current } = history;
  const head = headOf(history);
  const fork = forks.find(({ id }) => id === current);
  const changed = history.unsaved || saving;
  const proposals = proposalsOf(history);
  const nextNumber = Math.max(0, ...versions.map(({ number }) => number)) + 1;
  const headTag = head ? shortVersion(head) : null;
  const save = COMMANDS.saveVersion;
  const historyCmd = COMMANDS.versionHistory;
  const unsaved = diff.changes.length + diff.plan.length;

  const statusText = changed
    ? head && diff.headId === head.id && unsaved > 0
      ? `${countLabel(unsaved, "unsaved change")} since ${headTag}`
      : headTag
        ? `Unsaved changes since ${headTag}`
        : "Not saved as a version yet"
    : proposals.length > 0
      ? `${countLabel(proposals.length, "agent proposal")} to review`
      : headTag
        ? `Up to date with ${headTag}`
        : "No versions yet";

  return (
    <div className="flex min-w-0 items-center gap-1.5">
      {writeError ? (
        <Tooltip content={writeError}>
          <Button
            size="sm"
            onClick={() => void flushVideo()}
            className="text-danger"
          >
            <Icon name="warning" />
            Not saved. Try again
          </Button>
        </Tooltip>
      ) : changed ? (
        <Tooltip
          content={`Save as v${nextNumber}`}
          keys={keysLabel(save.keys[0])}
        >
          <Button
            size="sm"
            variant="secondary"
            disabled={busy}
            onClick={() => void keepVersion()}
          >
            <Icon name="save" />
            Save
          </Button>
        </Tooltip>
      ) : head ? (
        <Tooltip content={`All changes are saved in ${headTag}`}>
          <span
            role="status"
            className="inline-flex h-6 items-center gap-1 px-1.5 text-caption whitespace-nowrap text-ink-muted"
          >
            <Icon name="check" />
            Saved
          </span>
        </Tooltip>
      ) : null}

      <Tooltip
        content={`Version history · ${statusText}`}
        keys={keysLabel(historyCmd.keys[0])}
      >
        <Button
          size="sm"
          aria-label={
            head && fork
              ? `Version history: ${fork.name} ${headTag}`
              : "Version history"
          }
          aria-pressed={isHistoryOpen}
          onClick={toggleHistory}
          className="min-w-0 shrink px-1.5 font-normal"
        >
          <Icon
            name="version"
            className={isHistoryOpen ? "text-accent-ink" : "text-ink-muted"}
          />
          {head && fork ? (
            <>
              <span className="max-w-28 truncate">{fork.name}</span>
              <span className="mono-value text-ink-muted">{headTag}</span>
            </>
          ) : (
            <span className="text-ink-muted">History</span>
          )}
          {changed ? (
            <span aria-hidden className="size-1.5 shrink-0 bg-accent" />
          ) : proposals.length > 0 ? (
            <span
              aria-hidden
              className="rounded-sm bg-accent-soft px-1 mono-annotation text-accent-ink"
            >
              +{proposals.length}
            </span>
          ) : null}
        </Button>
      </Tooltip>
    </div>
  );
}
