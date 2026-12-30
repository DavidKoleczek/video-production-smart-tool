import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { LoadingMark } from "@/components/ui/loading-mark";
import { Notice } from "@/components/ui/notice";
import { APART_MS, type FrameBox } from "@/features/monitor/view";
import { openings, reopenStage, stage } from "@/features/stage/stage";
import { flushVideo } from "@/features/video/video";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

// Past this the new one is held up as well, as when something else keeps the process going.
const GIVE_UP_MS = APART_MS + 10_000;
// Shorter than this it would only flash.
const LOADING_MS = 250;

/** What shows over the frame while there is no picture, or none that is up to date. */
export function Waiting({ frame }: { frame: FrameBox }) {
  const stuck = useStore(stage, (state) => state.stuck);
  const ready = useStore(stage, (state) => state.ready);
  const isReopening = useStore(openings) > 0 && !ready;
  return stuck ? (
    <Stuck frame={frame} />
  ) : isReopening ? (
    <Reopening frame={frame} />
  ) : (
    <Loading frame={frame} />
  );
}

/** What draws the video no longer answers, which only a new one does something about. */
function Stuck({ frame }: { frame: FrameBox }) {
  const { left, top, width, height } = frame;
  return (
    <div
      className="absolute grid place-items-center p-4"
      style={{ left, top, width, height }}
    >
      <Notice
        title="The picture stopped answering."
        className="max-w-96 shadow-popover"
      >
        <p>
          A component may never finish. Undo the last change or remove its clip,
          then open the picture again.
        </p>
        <Button
          variant="secondary"
          size="sm"
          // Not to play as well, which a click does on the whole screen.
          onClick={(event) => {
            event.stopPropagation();
            reopenStage();
          }}
          className="mt-2"
        >
          <Icon name="loop" />
          Open again
        </Button>
      </Notice>
    </div>
  );
}

/** While the stage is made anew, which takes a while, and when that comes to nothing. */
function Reopening({ frame }: { frame: FrameBox }) {
  const [isOver, setIsOver] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setIsOver(true), GIVE_UP_MS);
    return () => clearTimeout(timer);
  }, []);
  const { left, top, width, height } = frame;
  return (
    <div
      className="absolute grid place-items-center p-4"
      style={{ left, top, width, height }}
    >
      {isOver ? (
        <Notice
          title="The picture still doesn't answer."
          className="max-w-96 shadow-popover"
        >
          <p>
            Reload the page to start it over. Your work is saved, but what you
            could undo is forgotten.
          </p>
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              void flushVideo().then(() => window.location.reload())
            }
            className="mt-2"
          >
            Reload the page
          </Button>
        </Notice>
      ) : (
        <p
          role="status"
          className="flex items-center gap-2 rounded-md bg-raised px-2.5 py-1.5 text-label shadow-popover"
        >
          <LoadingMark size={12} />
          Opening the picture again. This takes a few seconds.
        </p>
      )}
    </div>
  );
}

/** Something is still loading: all of the stage, over the frame, or a part of the picture, in its corner. */
function Loading({ frame }: { frame: FrameBox }) {
  const ready = useStore(stage, (state) => state.ready);
  const loading = useStore(stage, (state) => state.loading);
  const [isLate, setIsLate] = useState(false);
  const waits = loading || !ready;
  useEffect(() => {
    if (!waits) {
      return;
    }
    const timer = setTimeout(() => setIsLate(true), LOADING_MS);
    return () => {
      clearTimeout(timer);
      setIsLate(false);
    };
  }, [waits]);
  if (!waits || !isLate) {
    return null;
  }
  const { left, top, width, height } = frame;
  return (
    <div
      role="status"
      aria-label="Loading the picture"
      className={cn(
        "pointer-events-none absolute flex",
        ready ? "items-start justify-end p-2" : "items-center justify-center",
      )}
      style={{ left, top, width, height }}
    >
      <LoadingMark size={ready ? 12 : 48} />
    </div>
  );
}
