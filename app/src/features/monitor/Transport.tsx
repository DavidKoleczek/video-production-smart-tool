import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Tooltip } from "@/components/ui/tooltip";
import { COMMANDS } from "@/features/editor/commands";
import { editor, playhead, useSequence } from "@/features/editor/editor";
import { expanded } from "@/features/editor/ui";
import { Speed } from "@/features/monitor/Speed";
import { Timecode } from "@/features/monitor/Timecode";
import { Meter, Volume } from "@/features/monitor/Volume";
import { seek, speed, stage } from "@/features/stage/stage";
import { endSolo } from "@/features/timeline/tracks";
import { useDocument } from "@/features/video/video";
import { keysLabel } from "@/lib/keys";
import { useStore } from "@/lib/store";
import { CommandButton } from "@/shell/TopBar";
import { trackName } from "@/timeline/labels";
import { soloed } from "@/timeline/sound";
import { lengthOf, timecode } from "@/timeline/time";

/** Under the frame: where playback is, and what moves it. */
export function Transport() {
  const { fps } = useDocument();
  const length = lengthOf(useSequence());
  const loop = useStore(editor, (state) => state.loop);
  const cut = useStore(editor, (state) => state.cut);
  const isExpanded = useStore(expanded);
  return (
    <div className="grid h-11 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 px-3 @max-md:grid-cols-[auto_1fr_auto] @max-md:gap-1 @max-md:px-2">
      <div className="flex min-w-0 items-center gap-1">
        <Timecode clock={playhead} fps={fps} onSeek={seek} />
        <span
          title={cut ? "Where the section ends" : "How long the video is"}
          className="truncate mono-annotation text-ink-muted @max-md:hidden"
        >
          {timecode(cut?.to ?? length, fps)}
        </span>
      </div>
      <div className="flex items-center justify-center gap-0.5">
        <CommandButton
          name="toStart"
          icon="to-start"
          className="@max-xs:hidden"
        />
        <CommandButton
          name="previousFrame"
          icon="step-back"
          className="@max-2xs:hidden"
        />
        <Play />
        <CommandButton
          name="nextFrame"
          icon="step-forward"
          className="@max-2xs:hidden"
        />
        <CommandButton name="toEnd" icon="to-end" className="@max-xs:hidden" />
      </div>
      <div className="flex items-center justify-end gap-0.5">
        <CommandButton
          name="loop"
          icon="loop"
          pressed={loop}
          className="@max-md:hidden"
        />
        <Solo />
        <Speed />
        <Volume />
        <Meter />
        <CommandButton
          name="expand"
          icon="expand"
          pressed={isExpanded}
          className="ml-1"
        />
      </div>
    </div>
  );
}

/** Says that only some tracks are heard, which is easy to forget, and has them all heard again. */
function Solo() {
  const sequence = useSequence();
  const alone = soloed(sequence);
  if (alone.length === 0) {
    return null;
  }
  const names = alone
    .map((track) => trackName(track, sequence.tracks))
    .join(", ");
  return (
    <Tooltip content={`Hearing only ${names}. Click to hear every track`}>
      <Button
        size="sm"
        aria-label={`End solo of ${names}`}
        onClick={endSolo}
        className="min-w-0 shrink text-accent-ink"
      >
        <span className="truncate">Solo</span>
        <Icon name="close" />
      </Button>
    </Tooltip>
  );
}

function Play() {
  const playing = useStore(stage, (state) => state.playing);
  const rate = useStore(stage, (state) => state.rate);
  const usual = useStore(speed);
  const { keys, run } = COMMANDS.play;
  const label = playing ? "Pause" : "Play";
  return (
    <Tooltip content={label} keys={keysLabel(keys[0])}>
      <Button
        variant="secondary"
        size="lg"
        icon
        aria-label={label}
        onClick={run}
        className="relative mx-1"
      >
        <Icon name={playing ? "pause" : "play"} size={20} />
        {playing && rate !== usual && (
          <span className="absolute -top-1.5 -right-2 bg-accent px-1 mono-annotation text-on-accent">
            {rate}x
          </span>
        )}
      </Button>
    </Tooltip>
  );
}
