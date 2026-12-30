import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
import { Notice } from "@/components/ui/notice";
import { callTool, type ChangedVideo } from "@/connection/api";
import { describe } from "@/connection/errors";
import {
  changedThings,
  changesLabel,
  goToIn,
  useChanges,
} from "@/features/chat/changed";
import { openPlace } from "@/features/chat/opening";
import { say } from "@/features/editor/ui";
import { EXPORTS } from "@/features/assets/tree";
import { ReferenceChips } from "@/features/feedback/ReferenceChips";
import { takeBack } from "@/features/versions/acting";
import { headOf } from "@/features/versions/graph";
import {
  compareWith,
  stopComparing,
  useVersions,
} from "@/features/versions/versions";
import { shortVersion, versionTitle } from "@/features/versions/words";
import { useOpenedVideo } from "@/features/video/video";
import { joined, machineName } from "@/lib/paths";

async function showExport(video: string) {
  try {
    await callTool("show_exports", { video });
  } catch (cause) {
    say(describe(cause));
  }
}

/** Compares the video with what it was before the agent, and takes back what the agent did. */
function TakeBack({
  changed,
  isWorkedOn,
}: {
  changed: ChangedVideo;
  /** Whether an agent is at work in the video, whose work would be taken back halfway. */
  isWorkedOn: boolean;
}) {
  const { history, comparing, busy } = useVersions();
  const [asking, setAsking] = useState(false);
  const [isTaken, setIsTaken] = useState(false);
  const before = history.versions.find(({ id }) => id === changed.before);
  const after = changed.version ?? before;
  // Once there are newer ones, going back would take those back as well.
  if (!before || isTaken || headOf(history)?.id !== after?.id) {
    return null;
  }
  const isCompared = comparing?.version.id === before.id;
  const take = async () => {
    setAsking(false);
    if (await takeBack(changed, before)) {
      stopComparing();
      // One without a version leaves no newer one behind that says so.
      setIsTaken(changed.version === null);
    }
  };
  return (
    <>
      {changed.version && (
        <Button
          size="sm"
          variant="secondary"
          aria-pressed={isCompared}
          onClick={() =>
            isCompared ? stopComparing() : void compareWith(before, "current")
          }
        >
          <Icon name="compare" />
          Compare
        </Button>
      )}
      <Button
        size="sm"
        variant="secondary"
        disabled={busy || isWorkedOn}
        onClick={() => (changed.with_person ? setAsking(true) : void take())}
      >
        <Icon name="undo" />
        Take back
      </Button>
      <Dialog open={asking} onOpenChange={setAsking}>
        <DialogContent
          title="Take back what the agent did?"
          className="max-w-100"
        >
          <p className="px-5 py-4">
            What you changed while it worked is taken back too.
          </p>
          <DialogFooter className="justify-end">
            <Button size="lg" onClick={() => setAsking(false)}>
              Keep it
            </Button>
            <Button size="lg" variant="primary" onClick={() => void take()}>
              Take back
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** What an agent changed in a video: how much, which clips, and what to do about it. */
export function ChangedLine({
  changed,
  isWorkedOn,
}: {
  changed: ChangedVideo;
  isWorkedOn: boolean;
}) {
  const open = useOpenedVideo();
  const changes = useChanges(changed);
  const isHere = changed.video === open.id;
  const things = changes ? changedThings(changes) : [];
  const {
    version,
    problems,
    export: file,
    export_problem: unexported,
  } = changed;
  return (
    <li className="flex shrink-0 flex-col gap-1.5 rounded-md border border-line px-2.5 py-2">
      <p className="flex min-w-0 items-baseline gap-2">
        {version && (
          <span className="shrink-0 mono-value text-accent-ink">
            {shortVersion(version)}
          </span>
        )}
        <span
          title={version?.label}
          className="min-w-0 flex-1 truncate text-label"
        >
          {!isHere
            ? changed.title
            : version
              ? versionTitle(version)
              : "Updated without a new version"}
        </span>
        <span className="shrink-0 text-caption text-ink-muted">
          {changes && changesLabel(changes)}
        </span>
      </p>
      {things.length > 0 && isHere && (
        <div className="flex max-w-full flex-wrap gap-1">
          <ReferenceChips references={things} />
        </div>
      )}
      {problems.length > 0 && (
        <Notice title="Still wrong with it.">
          {problems.map(({ where, message }, index) => (
            <p key={index}>
              {where}: {message}
            </p>
          ))}
        </Notice>
      )}
      {unexported && <Notice title="Not exported.">{unexported}</Notice>}
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        {isHere ? (
          <TakeBack changed={changed} isWorkedOn={isWorkedOn} />
        ) : (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => goToIn(changed.video, things[0] ?? null)}
          >
            <Icon name="film" />
            Open
          </Button>
        )}
        {file && (
          <span className="flex max-w-full min-w-0 items-center">
            <Button
              size="sm"
              title={`Play ${machineName(file)}`}
              onClick={() =>
                openPlace({
                  kind: "export",
                  video: changed.video,
                  path: joined(EXPORTS, machineName(file)),
                })
              }
              className="min-w-0"
            >
              <Icon name="export" />
              <span className="truncate">{machineName(file)}</span>
            </Button>
            <Button
              size="sm"
              icon
              aria-label={`Show ${machineName(file)} in its folder`}
              title="Show in folder"
              onClick={() => void showExport(changed.video)}
            >
              <Icon name="folder" />
            </Button>
          </span>
        )}
      </div>
    </li>
  );
}
