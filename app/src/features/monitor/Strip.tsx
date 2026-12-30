import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import {
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from "@/components/ui/menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Tooltip } from "@/components/ui/tooltip";
import { knownNow } from "@/features/editor/changes";
import { editor, select, stepInto } from "@/features/editor/editor";
import { MarkTool } from "@/features/monitor/Marks";
import { troublesOf, type Trouble } from "@/features/monitor/problems";
import { changeView, view, type Zoom } from "@/features/monitor/view";
import { limitTo, seek, stage } from "@/features/stage/stage";
import { useDocument, video } from "@/features/video/video";
import { useVersions } from "@/features/versions/versions";
import { countLabel } from "@/lib/format";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { nameOf, trackName } from "@/timeline/labels";

const ZOOMS: { value: Zoom; label: string }[] = [
  { value: "fit", label: "Fit" },
  { value: 0.5, label: "50%" },
  { value: 1, label: "100%" },
];

/** Over the frame: marking it up, what it is limited to, what is wrong with it, and how it shows. */
export function Strip() {
  // Marks are on the video as it is now, not on the version it is compared with.
  const isCurrent = useVersions().comparing?.showing !== "version";
  return (
    <div className="flex h-9 shrink-0 items-center gap-2 px-2">
      {isCurrent && <MarkTool />}
      <CutTag />
      <span className="min-w-0 flex-1" />
      <Troubles />
      <ViewMenu />
    </div>
  );
}

/** Says that only a section plays, and has all of the video play again. */
function CutTag() {
  const cut = useStore(editor, (state) => state.cut);
  if (!cut) {
    return null;
  }
  return (
    <Tooltip content="Show the whole video">
      <Button
        size="sm"
        aria-label={`Showing only ${cut.label}. Show the whole video`}
        onClick={() => limitTo(null)}
        className="min-w-0 shrink text-accent-ink"
      >
        <span className="truncate">{cut.label}</span>
        <Icon name="close" />
      </Button>
    </Tooltip>
  );
}

function ViewMenu() {
  const { zoom, safe, scale } = useStore(view);
  const percent = `${Math.round(scale * window.devicePixelRatio * 100)}%`;
  return (
    <Menu>
      <Tooltip content="How the frame shows">
        <MenuTrigger
          render={<Button size="sm" aria-label={`View, ${percent}`} />}
        >
          {zoom === "fit" && "Fit"}
          <span
            className={cn(
              "mono-annotation text-ink-muted",
              zoom === "fit" && "@max-xs:hidden",
            )}
          >
            {percent}
          </span>
          <Icon name="chevron" className="text-ink-muted" />
        </MenuTrigger>
      </Tooltip>
      <MenuContent align="end">
        <MenuRadioGroup
          value={zoom}
          onValueChange={(next) => changeView({ zoom: next as Zoom })}
        >
          {ZOOMS.map(({ value, label }) => (
            <MenuRadioItem key={label} value={value} closeOnClick>
              {label}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
        <MenuSeparator />
        <MenuCheckboxItem
          checked={safe}
          onCheckedChange={(next) => changeView({ safe: next })}
        >
          Title-safe guide
        </MenuCheckboxItem>
      </MenuContent>
    </Menu>
  );
}

/** Go to what is wrong: into its sequence, to where it is on the timeline, with it picked. */
function goToTrouble({ target }: Trouble) {
  const document = video.get()?.document;
  if (!target || !document?.sequences[target.sequence]) {
    return;
  }
  if (target.sequence !== editor.get().sequence) {
    stepInto(target.sequence);
  }
  const sequence = document.sequences[target.sequence];
  const clip =
    target.kind === "transition"
      ? sequence.clips[
          sequence.transitions[target.id]?.right ??
            sequence.transitions[target.id]?.left ??
            ""
        ]
      : sequence.clips[target.id];
  if (clip) {
    seek(clip.start);
  }
  select(target.kind, [target.id]);
}

/** What the thing that is wrong is called, as the timeline has it. */
function whatIsWrong({ target }: Trouble): string {
  const known = knownNow();
  const sequence = known?.document.sequences[target?.sequence ?? ""];
  if (!known || !target || !sequence) {
    return "The video";
  }
  if (target.kind === "track") {
    const track = sequence.tracks.find(({ id }) => id === target.id);
    return track ? trackName(track, sequence.tracks) : target.id;
  }
  if (target.kind === "transition") {
    const component = sequence.transitions[target.id]?.component ?? "";
    return known.components.get(component)?.title ?? "Transition";
  }
  const clip = sequence.clips[target.id];
  return clip ? nameOf(clip, known) : target.id;
}

/** How much is wrong with the video, and each thing that is, which goes to its clip. */
function Troubles() {
  const [open, setOpen] = useState(false);
  const problems = useStore(video, (current) => current!.problems);
  const drawn = useStore(stage, (state) => state.problems);
  const id = useStore(editor, (state) => state.sequence);
  const { sequences } = useDocument();
  const sequence = sequences[id];
  const troubles = troublesOf(problems, drawn, id, (each) =>
    each in (sequence?.transitions ?? {})
      ? "transition"
      : each in (sequence?.clips ?? {})
        ? "clips"
        : "track",
  );
  if (troubles.length === 0) {
    return null;
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button size="sm" />}>
        <Icon name="warning" className="text-danger" />
        {countLabel(troubles.length, "problem")}
      </PopoverTrigger>
      <PopoverContent label="Problems" className="w-80">
        <ul className="max-h-80 overflow-y-auto">
          {troubles.map((trouble) => (
            <li key={trouble.key}>
              <button
                type="button"
                disabled={trouble.target === null}
                onClick={() => {
                  goToTrouble(trouble);
                  setOpen(false);
                }}
                className="w-full rounded-sm px-2 py-1.5 text-left hover:bg-hover focus-visible:focus-ring focus-visible:outline-none disabled:bg-transparent"
              >
                <span className="block truncate text-label">
                  {whatIsWrong(trouble)}
                </span>
                <span className="block text-caption wrap-break-word text-ink-muted">
                  {trouble.message}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
