import { useEffect } from "react";

import { Button } from "@/components/ui/button";
import { Icon, type IconName } from "@/components/ui/icon";
import { LoadingMark } from "@/components/ui/loading-mark";
import { Meter } from "@/components/ui/meter";
import { Tooltip } from "@/components/ui/tooltip";
import { refreshHotkey, useHotkey } from "@/features/recording/hotkey";
import {
  followRecording,
  pickSource,
  recording,
  stopRecording,
} from "@/features/recording/recording";
import { video } from "@/features/video/video";
import { clockLabel } from "@/lib/format";
import { poll } from "@/lib/poll";
import { useStore } from "@/lib/store";

// Often enough for the level to follow the sound.
const GOING_MS = 150;

/** How loud the sound that is recorded is, so silence shows before it is too late. */
function Level({
  icon,
  label,
  level,
}: {
  icon: IconName;
  label: string;
  level: number;
}) {
  return (
    <span title={label} className="flex items-center gap-1 text-ink-muted">
      <Icon name={icon} />
      <Meter label={label} level={level} />
    </span>
  );
}

/** Starts a recording, and while one goes on shows how long it is, how loud, and what stops it. */
export function RecordControl() {
  const { going, busy } = useStore(recording);
  const open = useStore(video, (current) => current?.id ?? null);
  const isGoing = going !== null;
  const keys = useHotkey();
  useEffect(
    () => poll(followRecording, isGoing ? GOING_MS : undefined),
    [isGoing],
  );
  useEffect(() => void refreshHotkey(), []);

  if (busy === "saving" || going?.progress.is_saving) {
    const shrunk = going?.progress.shrunk ?? null;
    return (
      <span
        role="status"
        className="inline-flex h-6 items-center gap-2 px-2 text-label whitespace-nowrap text-ink-muted"
      >
        <LoadingMark />
        {shrunk === null
          ? "Saving the recording"
          : `Shrinking the recording, ${Math.floor(shrunk * 100)}%`}
      </span>
    );
  }
  if (going) {
    const { seconds, level, microphone_level } = going.progress;
    return (
      <div
        role="group"
        aria-label="Recording"
        className="flex h-7 items-center gap-2 rounded-md bg-danger-soft pr-0.5 pl-2.5"
      >
        <span aria-hidden className="size-2 rounded-sm bg-danger" />
        <span className="mono-value">{clockLabel(seconds)}</span>
        {level !== null && (
          <Level icon="speaker" label="Computer sound" level={level} />
        )}
        {microphone_level !== null && (
          <Level
            icon="microphone"
            label="Microphone"
            level={microphone_level}
          />
        )}
        <Tooltip
          content={
            going.video === open
              ? "Stop, and put it at the playhead"
              : `Stop recording for ${going.video}`
          }
          keys={keys}
        >
          <Button
            size="sm"
            variant="danger"
            onClick={() => void stopRecording()}
          >
            <Icon name="stop-filled" />
            Stop
          </Button>
        </Tooltip>
      </div>
    );
  }
  return (
    open && (
      <Tooltip
        content="Record the screen, a camera, or a microphone"
        keys={keys}
      >
        <Button
          size="sm"
          aria-label="Record"
          onClick={() => pickSource()}
          className="max-[1100px]:w-6 max-[1100px]:px-0"
        >
          <Icon name="record" />
          <span className="max-[1100px]:hidden">Record</span>
        </Button>
      </Tooltip>
    )
  );
}
