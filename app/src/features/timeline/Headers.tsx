import type { KeyboardEvent, MouseEvent, PointerEvent } from "react";

import { Icon, type IconName } from "@/components/ui/icon";
import { Tooltip } from "@/components/ui/tooltip";
import type { Track } from "@/connection/api";
import { NameField } from "@/features/assets/NameField";
import { editor, select } from "@/features/editor/editor";
import { openPane } from "@/features/editor/ui";
import { hinted } from "@/features/feedback/references";
import { Divider } from "@/features/timeline/Lanes";
import { renaming } from "@/features/timeline/marking";
import { follow } from "@/features/timeline/pointer";
import { PAD, type Row } from "@/features/timeline/rows";
import { feedback, layout, shown } from "@/features/timeline/state";
import {
  flip,
  heightening,
  newTrack,
  ordering,
  renameTrack,
  switchLabel,
  usualHeight,
  type Switch,
} from "@/features/timeline/tracks";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import type { Kind } from "@/timeline/edits";
import { trackName, trackTag } from "@/timeline/labels";

/** The names of the tracks and what can be switched on each, beside their rows. */
export function Headers() {
  const { rows, divider, height } = useStore(layout);
  const { readOnly } = useStore(shown);
  const moved = useStore(feedback, (current) => current.track);
  const tracks = rows.map(({ track }) => track);
  // As the document lists them, which numbers them from the bottom of the picture up.
  const listed = [
    ...tracks.filter(({ kind }) => kind === "visual").toReversed(),
    ...tracks.filter(({ kind }) => kind === "audio"),
  ];

  return (
    <>
      {!readOnly && <AddTrack kind="visual" top={0} />}
      {rows.map((row) => (
        <Header
          key={row.track.id}
          row={row}
          tag={trackTag(row.track, listed)}
          name={trackName(row.track, listed)}
          isMoved={moved?.id === row.track.id}
        />
      ))}
      {rows.length > 0 && <Divider top={divider} />}
      {!readOnly && <AddTrack kind="audio" top={height - PAD} />}
      {moved && (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-x-0 z-20 h-0.5 bg-accent-ink"
          style={{ top: moved.line - 1 }}
        />
      )}
    </>
  );
}

function AddTrack({ kind, top }: { kind: Kind; top: number }) {
  const what = kind === "visual" ? "Video track" : "Audio track";
  return (
    <button
      type="button"
      aria-label={`Add ${what.toLowerCase()}`}
      onClick={() => newTrack(kind)}
      className="absolute inset-x-0 flex cursor-default items-center gap-1 px-2.5 text-caption text-ink-muted hover:bg-hover hover:text-ink"
      style={{ top, height: PAD - 1 }}
    >
      <Icon name="add" className="size-3" />
      {what}
    </button>
  );
}

const SWITCHES: Record<Kind, [Switch, IconName, IconName][]> = {
  // A visual track's sound is muted from its menu; the button is there once it is.
  visual: [
    ["muted", "speaker", "speaker-off"],
    ["hidden", "eye", "eye-off"],
    ["locked", "unlock", "lock"],
  ],
  audio: [
    ["muted", "speaker", "speaker-off"],
    ["solo", "speaker", "speaker"],
    ["locked", "unlock", "lock"],
  ],
};

function Header({
  row: { track, top, height },
  tag,
  name,
  isMoved,
}: {
  row: Row;
  tag: string;
  name: string;
  isMoved: boolean;
}) {
  const { readOnly } = useStore(shown);
  const isPicked = useStore(
    editor,
    ({ selection }) =>
      selection?.kind === "track" && selection.ids.includes(track.id),
  );
  const isNaming = useStore(
    renaming,
    (current) => current?.kind === "track" && current.id === track.id,
  );
  const isHinted = useStore(hinted, (references) =>
    references.some(({ kind, id }) => kind === "track" && id === track.id),
  );
  const pick = () => {
    select("track", [track.id]);
    openPane("inspector");
  };
  const rename = () => {
    if (!readOnly) {
      renaming.set({ kind: "track", id: track.id });
    }
  };

  const onPointerDown = (event: PointerEvent) => {
    const isControl =
      event.target instanceof Element &&
      event.target.closest("button, input") !== null;
    if (event.button !== 0 || isControl) {
      return;
    }
    follow(event.nativeEvent, {
      begin: () => (readOnly ? null : ordering(track.id)),
      click: pick,
    });
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.target !== event.currentTarget) {
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      pick();
    } else if (event.key === "F2") {
      rename();
    }
  };

  return (
    <div
      data-track={track.id}
      role="group"
      tabIndex={0}
      aria-label={`${tag} ${name}`}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
      onDoubleClick={(event) => {
        if (
          event.target instanceof Element &&
          !event.target.closest("button, input")
        ) {
          rename();
        }
      }}
      className={cn(
        "group/header absolute inset-x-0 flex cursor-default items-center gap-1.5 border-b border-line pr-1 pl-2.5 select-none hover:bg-hover",
        isPicked && "bg-accent-soft hover:bg-accent-soft",
        isHinted && "outline-2 -outline-offset-2 outline-accent-ink",
        isMoved && "opacity-50",
      )}
      style={{ top, height }}
    >
      <span className="w-5 shrink-0 mono-annotation text-ink-muted">{tag}</span>
      {isNaming ? (
        <NameField
          name={name}
          onKeep={(typed) => {
            renaming.set(null);
            renameTrack(track, typed.trim());
          }}
          onDrop={() => renaming.set(null)}
        />
      ) : (
        <span
          title={name}
          className={cn(
            "min-w-0 flex-1 truncate text-label",
            (track.hidden || track.muted) && "text-ink-muted",
          )}
        >
          {name}
        </span>
      )}
      {!isNaming && track.duck && (
        <Icon
          name="duck"
          label="Quieter while other tracks play"
          className="size-3.5 text-ink-muted"
        />
      )}
      {!isNaming && (
        <span className="flex shrink-0 items-center">
          {SWITCHES[track.kind].map(([which, off, on]) => (
            <TrackSwitch
              key={which}
              track={track}
              which={which}
              icon={track[which] ? on : off}
              isQuiet={track.kind === "visual" && which === "muted"}
              disabled={readOnly}
            />
          ))}
        </span>
      )}
      {!readOnly && (
        <span
          title="Drag to change the height"
          onPointerDown={(event) => {
            event.stopPropagation();
            follow(event.nativeEvent, {
              begin: (from) => heightening(from, track.id, height),
            });
          }}
          onDoubleClick={(event) => {
            event.stopPropagation();
            usualHeight(track.id);
          }}
          className="absolute inset-x-0 -bottom-0.75 z-10 h-1.5 cursor-row-resize touch-none after:absolute after:inset-x-0 after:top-0.5 after:h-0.5 hover:after:bg-accent-ink"
        />
      )}
    </div>
  );
}

/** A switch of a track: there while it is on, and otherwise when the header has the pointer or the focus. */
function TrackSwitch({
  track,
  which,
  icon,
  isQuiet,
  disabled,
}: {
  track: Track;
  which: Switch;
  icon: IconName;
  /** Whether it only shows while it is on. */
  isQuiet: boolean;
  disabled: boolean;
}) {
  const isOn = track[which];
  if (isQuiet && !isOn) {
    return null;
  }
  const label = switchLabel(track, which);
  return (
    <Tooltip content={label}>
      <button
        type="button"
        aria-label={label}
        aria-pressed={isOn}
        disabled={disabled}
        onClick={(event: MouseEvent) => flip(track, which, event.altKey)}
        className={cn(
          "grid size-5 place-items-center rounded-sm text-ink-muted hover:bg-panel hover:text-ink",
          isOn
            ? which === "solo"
              ? "bg-accent text-on-accent hover:bg-accent hover:text-on-accent"
              : "text-accent-ink hover:text-accent-ink"
            : "hidden group-focus-within/header:grid group-hover/header:grid",
        )}
      >
        {which === "solo" ? (
          <span className="mono-annotation">S</span>
        ) : (
          <Icon name={icon} className="size-3.5" />
        )}
      </button>
    </Tooltip>
  );
}
