import { useEffect } from "react";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Notice } from "@/components/ui/notice";
import { Tooltip } from "@/components/ui/tooltip";
import type { AppExport } from "@/connection/api";
import {
  askExport,
  endExport,
  exporting,
  followExport,
  isGoing,
  showExport,
} from "@/features/exporting/exporting";
import { video } from "@/features/video/video";
import { machineName } from "@/lib/paths";
import { poll } from "@/lib/poll";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { lengthOf } from "@/timeline/time";

const GOING_MS = 400;

/** How much of the export is done, and what cancels it, as wide as the button it takes the place of. */
function Progress({ last, busy }: { last: AppExport; busy: boolean }) {
  const percent = Math.floor(last.done * 100);
  return (
    <div
      role="group"
      aria-label="Export"
      className="relative flex h-6 w-23 items-center overflow-hidden rounded-md border border-line bg-field pl-1.5 max-[1100px]:w-17"
    >
      <span
        role="progressbar"
        aria-label={`Exporting ${last.video}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        title={`Exporting ${last.video}`}
        className="flex min-w-0 flex-1 items-center gap-1.5"
      >
        <Icon name="export" className="text-accent-ink max-[1100px]:hidden" />
        <span className="mono-value">{percent}%</span>
      </span>
      <Tooltip content="Cancel the export">
        <Button
          size="sm"
          icon
          aria-label="Cancel the export"
          disabled={busy}
          onClick={() => void endExport()}
        >
          <Icon name="close" />
        </Button>
      </Tooltip>
      <span
        aria-hidden
        className="absolute inset-x-0 bottom-0 h-0.5 origin-left bg-accent transition-transform"
        style={{ transform: `scaleX(${last.done})` }}
      />
    </div>
  );
}

/** What the export made, or why it made nothing, under the button until it is dismissed. */
function Outcome({ last, isOther }: { last: AppExport; isOther: boolean }) {
  const { exported, problem, video: id } = last;
  return (
    <div
      role="status"
      className="absolute top-full right-0 z-40 mt-2 rounded-md bg-raised text-label shadow-popover"
    >
      {exported && (
        <div className="flex items-center gap-1.5 p-1.5 pl-3 whitespace-nowrap">
          <Icon name="check" className="text-accent-ink" />
          <span title={exported.file} className="mr-1.5 max-w-70 truncate">
            {machineName(exported.file)}
          </span>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void showExport()}
          >
            <Icon name="folder" />
            Show in folder
          </Button>
          <Button
            size="sm"
            icon
            aria-label="Dismiss"
            onClick={() => void endExport()}
          >
            <Icon name="close" />
          </Button>
        </div>
      )}
      {problem !== null && (
        <Notice
          title={isOther ? `${id} was not exported.` : "Export failed."}
          onDismiss={() => void endExport()}
          className="w-90 whitespace-pre-line"
        >
          {problem}
        </Notice>
      )}
    </div>
  );
}

/** Exports the open video, and shows how far that is, and then where the file is, or why there is none. */
export function ExportControl() {
  const { last, busy } = useStore(exporting);
  const open = useStore(video, (current) => current?.id ?? null);
  const isEmpty = useStore(
    video,
    (current) =>
      !current ||
      lengthOf(current.document.sequences[current.document.main]) === 0,
  );
  const going = isGoing(last);
  useEffect(() => {
    if (going) {
      return poll(followExport, GOING_MS);
    }
    const read = () => void followExport();
    read();
    // Another page of the app may have started one.
    window.addEventListener("focus", read);
    return () => window.removeEventListener("focus", read);
  }, [going]);

  return (
    <div className={cn("relative flex", !open && !last && "hidden")}>
      {last && going ? (
        <Progress last={last} busy={busy === "cancelling"} />
      ) : (
        <Tooltip content="Export to an MP4">
          <Button
            size="sm"
            aria-label="Export"
            disabled={isEmpty}
            onClick={() => void askExport()}
            className="w-23 max-[1100px]:w-6 max-[1100px]:px-0"
          >
            <Icon name="export" />
            <span className="max-[1100px]:hidden">Export</span>
          </Button>
        </Tooltip>
      )}
      {last && !going && <Outcome last={last} isOther={last.video !== open} />}
    </div>
  );
}
