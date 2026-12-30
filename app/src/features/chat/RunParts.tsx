import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { LoadingMark } from "@/components/ui/loading-mark";
import { Notice } from "@/components/ui/notice";
import { ProgressBar } from "@/components/ui/progress-bar";
import type { RunRecord } from "@/connection/api";
import { effortLabel, modelLabel, useOffered } from "@/features/chat/agents";
import { ChangedLine } from "@/features/chat/ChangedLine";
import { doingNow, type Turn } from "@/features/chat/thread";
import { between, useAgo, useElapsed } from "@/lib/time";

/** How a run ended: what it changed, what kept it from its end, and what it took. */
export function RunEnd({
  run,
  isWorkedOn,
}: {
  run: RunRecord;
  isWorkedOn: boolean;
}) {
  const { models } = useOffered();
  const when = useAgo(run.finished ?? run.started);
  const took = run.finished ? between(run.started, run.finished) : null;
  return (
    <>
      {run.changed.map((changed) => (
        <ChangedLine
          key={changed.video}
          changed={changed}
          isWorkedOn={isWorkedOn}
        />
      ))}
      {run.status === "cancelled" && (
        <li className="shrink-0">
          <Notice tone="neutral" title="Stopped." />
        </li>
      )}
      {(run.status === "failed" || run.status === "timed-out") && (
        <li className="shrink-0">
          <Notice title={run.status === "failed" ? "Failed." : "Timed out."}>
            {run.error}
          </Notice>
        </li>
      )}
      <li className="shrink-0 mono-annotation text-ink-muted">
        {[
          modelLabel(models, run.model),
          effortLabel(run.reasoning_effort).toLowerCase(),
          took,
          when,
        ]
          .filter(Boolean)
          .join(" · ")}
      </li>
    </>
  );
}

/** In view while an agent works, above the message: what it does now, how long it has been at it, and Stop. */
export function LiveStrip({
  turn,
  stopping,
  onStop,
}: {
  turn: Turn & { run: RunRecord };
  stopping: boolean;
  onStop: () => void;
}) {
  const elapsed = useElapsed(turn.run.started);
  const doing = stopping ? "Stopping" : doingNow(turn);
  return (
    <div className="relative flex shrink-0 items-center gap-2 border-t border-line bg-accent-soft py-1.5 pr-2 pl-3">
      <ProgressBar className="-top-px" />
      <LoadingMark size={12} />
      <span
        role="status"
        title={doing}
        className="min-w-0 flex-1 truncate text-label"
      >
        {doing}
      </span>
      <span className="shrink-0 mono-annotation text-ink">{elapsed}</span>
      <Button
        variant="secondary"
        size="sm"
        disabled={stopping}
        onClick={onStop}
      >
        <Icon name="stop" />
        Stop
      </Button>
    </div>
  );
}
