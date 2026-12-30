import { Slider } from "@base-ui/react/slider";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Icon, type IconName } from "@/components/ui/icon";
import { Tooltip } from "@/components/ui/tooltip";
import { COMMANDS, type CommandName } from "@/features/editor/commands";
import { editor, stepOut } from "@/features/editor/editor";
import { useSettings } from "@/features/settings/settings";
import { extentNow, shown, slideZoom, view } from "@/features/timeline/state";
import { sliderOf } from "@/features/timeline/zooming";
import { useDocument } from "@/features/video/video";
import { keysLabel } from "@/lib/keys";
import { useStore } from "@/lib/store";
import { timecode } from "@/timeline/time";

/** The tools, what is most often done, the sequence that shows, and the zoom. */
export function Toolbar() {
  const tool = useStore(editor, (current) => current.tool);
  const { settings } = useSettings();
  const { readOnly } = useStore(shown);
  const isFit = useStore(editor, (current) => current.zoom === null);

  return (
    <div
      role="toolbar"
      aria-label="Timeline"
      className="@container flex h-9 shrink-0 items-center gap-0.5 border-b border-line px-2"
    >
      <span role="group" aria-label="Tool" className="flex gap-0.5">
        <Tool name="selectTool" icon="select" isOn={tool === "select"} />
        <Tool name="cutTool" icon="cut" isOn={tool === "cut"} />
        <Tool name="slipTool" icon="slip" isOn={tool === "slip"} />
      </span>
      <Rule />
      <Tool name="split" icon="split" disabled={readOnly} />
      <Tool name="marker" icon="marker" disabled={readOnly} />
      <Tool name="snapping" icon="magnet" isOn={settings.snapping} />
      <Trail />
      <span className="min-w-2 flex-1" />
      <RangeControls />
      <Tool name="zoomOut" icon="zoom-out" />
      <ZoomSlider />
      <Tool name="zoomIn" icon="zoom-in" />
      <Tool name="fit" icon="fit-width" isOn={isFit} />
    </div>
  );
}

const Rule = () => (
  <span aria-hidden className="mx-1 h-4 w-px shrink-0 bg-line" />
);

/** A command as a button. Given `isOn`, it is one that stays pressed. */
function Tool({
  name,
  icon,
  isOn,
  disabled,
}: {
  name: CommandName;
  icon: IconName;
  isOn?: boolean;
  disabled?: boolean;
}) {
  const { label, keys, run } = COMMANDS[name];
  return (
    <Tooltip content={label} keys={keysLabel(keys[0])} side="top">
      <Button
        size="sm"
        icon
        aria-label={label}
        aria-pressed={isOn}
        disabled={disabled}
        onClick={run}
      >
        <Icon name={icon} />
      </Button>
    </Tooltip>
  );
}

/** The way back out of a nested sequence, with a name for each it is in. */
function Trail() {
  const trail = useStore(editor, (current) => current.trail);
  const { sequence, id } = useStore(shown);
  const document = useDocument();
  if (trail.length === 0) {
    return null;
  }
  const nameOf = (each: string) =>
    each === document.main
      ? document.title
      : (document.sequences[each]?.name ?? each);
  return (
    <nav
      aria-label="Sequence"
      className="ml-1 flex min-w-0 items-center gap-0.5 text-label"
    >
      {trail.map((each) => (
        <span key={each} className="flex min-w-0 items-center gap-0.5">
          <Button
            size="sm"
            className="min-w-0 shrink px-1.5 text-ink-muted hover:text-ink"
            onClick={() => stepOut(each)}
          >
            <span className="truncate">{nameOf(each)}</span>
          </Button>
          <span aria-hidden className="text-ink-faint">
            /
          </span>
        </span>
      ))}
      <span aria-current="page" className="min-w-0 truncate px-1.5">
        {sequence.name ?? id}
      </span>
    </nav>
  );
}

/** The range, once there is one, and whether it plays around and around. */
function RangeControls() {
  const { from, to } = useStore(editor, (current) => current.range);
  const loop = useStore(editor, (current) => current.loop);
  const fps = useStore(shown, (current) => current.fps);
  if (from === null && to === null) {
    return null;
  }
  const at = (time: number | null, open: ReactNode) =>
    time === null ? open : timecode(time, fps);
  return (
    <>
      <span
        aria-label="Range"
        className="mr-1 mono-annotation whitespace-nowrap text-ink-muted @max-[560px]:hidden"
      >
        {at(from, "Start")} to {at(to, "end")}
      </span>
      <Tool name="loop" icon="loop" isOn={loop} />
      <Tool name="clearRange" icon="close" />
      <Rule />
    </>
  );
}

function ZoomSlider() {
  const scale = useStore(view, (current) => current.scale);
  // Read with the scale, which changes whenever what it depends on does.
  const value = sliderOf(scale, extentNow());
  return (
    <Slider.Root
      value={value}
      min={0}
      max={1}
      step={0.01}
      onValueChange={(next) => slideZoom(Number(next))}
      className="@max-[420px]:hidden"
    >
      <Slider.Control className="flex h-6 w-20 touch-none items-center px-1">
        <Slider.Track className="h-0.5 w-full bg-line-control">
          <Slider.Thumb
            aria-label="Zoom"
            className="h-3 w-1.5 border border-ink bg-panel outline-none hover:bg-accent-soft has-focus-visible:focus-ring"
          />
        </Slider.Track>
      </Slider.Control>
    </Slider.Root>
  );
}
