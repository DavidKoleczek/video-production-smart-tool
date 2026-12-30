import { useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Kbd } from "@/components/ui/kbd";
import { Segmented } from "@/components/ui/segmented";
import { Tooltip } from "@/components/ui/tooltip";
import { COMMANDS } from "@/features/editor/commands";
import type { PlanChange } from "@/features/plan/compare";
import { DiscardDialog } from "@/features/versions/DiscardDialog";
import { forkNameOf, headOf, isDiscardable } from "@/features/versions/graph";
import type { Reviewed } from "@/features/versions/review";
import {
  planPlace,
  planReview,
  review,
  showSide,
  stepChange,
  stepPlanChange,
  takeVersion,
} from "@/features/versions/reviewing";
import {
  stopComparing,
  useVersions,
  type Comparing,
} from "@/features/versions/versions";
import {
  changeWords,
  givenLabel,
  shortVersion,
} from "@/features/versions/words";
import { video } from "@/features/video/video";
import { countLabel } from "@/lib/format";
import { keysLabel } from "@/lib/keys";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

/** Which of the two shows. */
function SideSwitch({
  comparing: { version, showing },
  other,
}: {
  comparing: Comparing;
  other: string;
}) {
  return (
    <div className="flex shrink-0 items-center gap-1.5">
      <Segmented
        label="Which version shows"
        size="sm"
        value={showing}
        onChange={showSide}
        options={[
          { value: "current", label: other },
          { value: "version", label: shortVersion(version) },
        ]}
      />
      <Tooltip content={COMMANDS.compare.label}>
        <span>
          <Kbd>{keysLabel(COMMANDS.compare.keys[0])}</Kbd>
        </span>
      </Tooltip>
    </div>
  );
}

/** Goes from one change to the next, and says which one shows, or how many there are before any does. */
function StepButtons({
  count,
  at,
  onStep,
}: {
  count: number;
  at: number | null;
  onStep: (way: 1 | -1) => void;
}) {
  return (
    <div className="flex shrink-0 items-center">
      <Tooltip content="Previous change">
        <Button
          size="sm"
          icon
          aria-label="Previous change"
          disabled={count === 0}
          onClick={() => onStep(-1)}
        >
          <Icon name="chevron" className="rotate-90" />
        </Button>
      </Tooltip>
      <span
        role="status"
        className="min-w-12 text-center mono-annotation text-ink-muted"
      >
        {at === null ? countLabel(count, "change") : `${at + 1} of ${count}`}
      </span>
      <Tooltip content="Next change">
        <Button
          size="sm"
          icon
          aria-label="Next change"
          disabled={count === 0}
          onClick={() => onStep(1)}
        >
          <Icon name="chevron" className="-rotate-90" />
        </Button>
      </Tooltip>
    </div>
  );
}

/**
 * Contextual bar while a version is being compared, clearly distinguishing read-only snapshot preview from the live
 * Current timeline.
 */
export function CompareBar() {
  const { comparing } = useVersions();
  const { changes, at } = useStore(review);
  if (!comparing) {
    return null;
  }
  const { version, showing } = comparing;
  const change = at === null ? null : changes[at];
  return (
    <Bar
      comparing={comparing}
      isPreview={showing === "version"}
      start={<SideSwitch comparing={comparing} other="Current" />}
      steps={<StepButtons count={changes.length} at={at} onStep={stepChange} />}
    >
      {change ? (
        <ChangeSaid change={change} />
      ) : (
        <SideSaid version={version} showing={showing} />
      )}
    </Bar>
  );
}

/** The bar over two plans. With both of them in view, there is no other one to switch to. */
export function PlanCompareBar({ hasSwitch }: { hasSwitch: boolean }) {
  const { comparing } = useVersions();
  const compared = useStore(planReview);
  const place = useStore(planPlace);
  if (!comparing) {
    return null;
  }
  const { showing, since } = comparing;
  const changes = compared?.changes ?? [];
  const at = changes.findIndex(({ id }) => id === place?.id);
  return (
    <Bar
      comparing={comparing}
      isPreview={hasSwitch && showing === "version"}
      isOfPlan
      start={
        hasSwitch && (
          <SideSwitch
            comparing={comparing}
            other={since ? shortVersion(since) : "Current"}
          />
        )
      }
      steps={
        <StepButtons
          count={changes.length}
          at={at === -1 ? null : at}
          onStep={stepPlanChange}
        />
      }
    >
      {at !== -1 && <ChangeSaid change={changes[at]} />}
    </Bar>
  );
}

function ChangeSaid({ change }: { change: Reviewed | PlanChange }) {
  return (
    <>
      <span className="text-ink">{change.name}</span> {changeWords(change)}
    </>
  );
}

function SideSaid({
  version,
  showing,
}: Pick<Comparing, "version" | "showing">) {
  const { history } = useVersions();
  const label = givenLabel(version);
  const tag = shortVersion(version);
  const snapshotLabel = label ? `${tag} · ${label}` : tag;
  const otherFork =
    version.fork !== history.current ? forkNameOf(history, version) : null;
  return showing === "version" ? (
    <>
      Previewing <span className="text-ink">{snapshotLabel}</span>
      {otherFork ? ` (${otherFork})` : ""} · read-only
    </>
  ) : (
    <>
      Showing <span className="text-ink">Current</span> · comparing with{" "}
      {snapshotLabel}
    </>
  );
}

function Bar({
  comparing: { version },
  isPreview,
  isOfPlan = false,
  start,
  steps,
  children,
}: {
  comparing: Comparing;
  /** Whether what shows is the version, and not the video as it is. */
  isPreview: boolean;
  isOfPlan?: boolean;
  start: ReactNode;
  steps: ReactNode;
  children: ReactNode;
}) {
  const { history, busy } = useVersions();
  const saving = useStore(video, (open) => open?.saving ?? false);
  const [discarding, setDiscarding] = useState(false);

  const head = headOf(history);
  const changed = isDiscardable(history) || saving;
  // Discarding leaves the plan as it is, so over two plans it would not do what it says.
  const discards = !isOfPlan && changed && head?.id === version.id;

  return (
    <section
      aria-label="Compare"
      className={cn(
        "@container shrink-0 border-b transition-colors",
        isPreview
          ? "border-accent-ink/40 bg-accent-soft/35"
          : "border-line bg-panel",
      )}
    >
      <div className="flex h-9 items-center gap-2 px-2">
        {start}
        <span className="min-w-0 flex-1 truncate text-ink-muted @max-lg:invisible">
          {children}
        </span>
        {steps}
        {discards ? (
          <Button
            size="sm"
            variant="secondary"
            disabled={busy}
            onClick={() => setDiscarding(true)}
            className="@max-md:hidden"
          >
            Discard changes
          </Button>
        ) : (
          <Button
            size="sm"
            variant="secondary"
            disabled={busy}
            onClick={() => void takeVersion()}
            className="@max-md:hidden"
          >
            Restore {shortVersion(version)}
          </Button>
        )}
        <Tooltip content="Stop comparing" keys="Esc">
          <Button
            size="sm"
            icon
            aria-label="Stop comparing"
            onClick={stopComparing}
          >
            <Icon name="close" />
          </Button>
        </Tooltip>
      </div>
      <DiscardDialog
        head={head}
        open={discarding}
        onOpenChange={setDiscarding}
      />
    </section>
  );
}
