import { ContextMenu as BaseMenu } from "@base-ui/react/context-menu";
import type { ReactNode } from "react";

import { Icon, type IconName } from "@/components/ui/icon";
import { Kbd } from "@/components/ui/kbd";
import {
  ContextMenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuSeparator,
} from "@/components/ui/menu";
import { ITEM } from "@/components/ui/popup";
import {
  applyTransition,
  editSequence,
  type Cut,
} from "@/features/editor/changes";
import { COMMANDS, type CommandName } from "@/features/editor/commands";
import {
  clipboard,
  selectedClips,
  setRange,
  stepInto,
} from "@/features/editor/editor";
import { useComponents } from "@/features/library/components";
import { transitionsIn } from "@/features/timeline/known";
import { COLORS, FILLS } from "@/features/timeline/looks";
import { renaming } from "@/features/timeline/marking";
import type { MenuTarget } from "@/features/timeline/target";
import { hasSound, shown } from "@/features/timeline/state";
import {
  deleteTrack,
  flip,
  flipDuck,
  newTrack,
  switchLabel,
  usualHeight,
} from "@/features/timeline/tracks";
import { keysLabel } from "@/lib/keys";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { closeGap, gapAt, updateClips, updateMarker } from "@/timeline/edits";
import type { LabelColor } from "@/timeline/labels";
import { trackName } from "@/timeline/labels";
import { endOf } from "@/timeline/time";

/** The menu for `target`. Everything the keyboard does as well shows its key. */
export function TimelineMenu({ target }: { target: MenuTarget | null }) {
  const { readOnly } = useStore(shown);
  if (!target) {
    return null;
  }
  return (
    <ContextMenuContent className="max-h-(--available-height) min-w-60 overflow-y-auto">
      {readOnly ? (
        <MenuItem disabled>Go back to the current one to change it</MenuItem>
      ) : (
        <Items target={target} />
      )}
    </ContextMenuContent>
  );
}

function Items({ target }: { target: MenuTarget }) {
  switch (target.on) {
    case "clip":
      return <ClipItems id={target.id} />;
    case "cut":
      return <CutItems cut={target.cut} />;
    case "transition":
      return (
        <Command name="remove" label="Remove the transition" icon="delete" />
      );
    case "marker":
      return <MarkerItems id={target.id} />;
    case "track":
      return <TrackItems id={target.id} />;
    case "ruler":
      return (
        <>
          <Command name="marker" icon="marker" />
          <MenuSeparator />
          <Command name="rangeStart" icon="trim-start" />
          <Command name="rangeEnd" icon="trim-end" />
          <Command name="clearRange" icon="close" />
          <Command name="loop" icon="loop" />
          <MenuSeparator />
          <Command name="fit" icon="fit-width" />
        </>
      );
    default:
      return <LaneItems track={target.track} time={target.time} />;
  }
}

function Command({
  name,
  label,
  icon,
  disabled,
}: {
  name: CommandName;
  label?: string;
  icon?: IconName;
  disabled?: boolean;
}) {
  const command = COMMANDS[name];
  return (
    <Item
      label={label ?? command.label}
      icon={icon}
      keys={command.keys[0]}
      disabled={disabled}
      run={command.run}
    />
  );
}

function Item({
  label,
  icon,
  keys,
  disabled,
  run,
}: {
  label: ReactNode;
  icon?: IconName;
  keys?: string;
  disabled?: boolean;
  run: () => void;
}) {
  return (
    <MenuItem onClick={run} disabled={disabled}>
      {icon ? <Icon name={icon} /> : <span className="size-4" />}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {keys && <Kbd className="ml-4">{keysLabel(keys)}</Kbd>}
    </MenuItem>
  );
}

/** The labels something can have, side by side. */
function Labels({
  value,
  onPick,
}: {
  value: LabelColor | null;
  onPick: (color: LabelColor | null) => void;
}) {
  return (
    <div
      role="group"
      aria-label="Label"
      className="flex items-center gap-1 p-1.5"
    >
      {COLORS.map((color) => (
        <BaseMenu.Item
          key={color}
          aria-label={`Label ${color}`}
          onClick={() => onPick(color === value ? null : color)}
          className={cn(
            "grid size-5 place-items-center border border-line-control text-on-pastel outline-offset-1 outline-ink data-highlighted:outline",
            FILLS[color],
          )}
        >
          {color === value && <Icon name="check" className="size-3" />}
        </BaseMenu.Item>
      ))}
    </div>
  );
}

/** The transitions a cut can have. The clips on its sides have menus of their own everywhere else on them. */
function CutItems({ cut }: { cut: Cut }) {
  const { components } = useComponents();
  return (
    <MenuGroup>
      <MenuGroupLabel>Add a transition here</MenuGroupLabel>
      {transitionsIn(components.values()).map((component) => (
        <Item
          key={component.ref}
          label={component.title}
          icon="transition"
          run={() => applyTransition(component, cut)}
        />
      ))}
    </MenuGroup>
  );
}

function ClipItems({ id }: { id: string }) {
  const { sequence } = useStore(shown);
  const clip = sequence.clips[id];
  if (!clip) {
    return null;
  }
  const ids = selectedClips();
  const isLocked =
    sequence.tracks.find((track) => track.id === clip.track)?.locked ?? false;
  const { content } = clip;
  return (
    <>
      {content.type === "sequence" && (
        <Item
          label="Open the sequence"
          icon="layers"
          run={() => stepInto(content.sequence)}
        />
      )}
      <Command name="split" icon="split" disabled={isLocked} />
      <Command
        name="toggleEnabled"
        label={clip.enabled ? "Turn off" : "Turn on"}
        icon={clip.enabled ? "eye-off" : "eye"}
        disabled={isLocked}
      />
      {content.type === "media" &&
        hasSound(clip) &&
        !clip.sound.muted &&
        sequence.tracks.find((track) => track.id === clip.track)?.kind ===
          "visual" && (
          <Command name="detachSound" icon="speaker" disabled={isLocked} />
        )}
      <Command name="nest" icon="layers" disabled={isLocked} />
      <MenuSeparator />
      <Command name="cut" icon="cut" disabled={isLocked} />
      <Command name="copy" icon="copy" />
      <Command name="duplicate" icon="add" disabled={isLocked} />
      <MenuSeparator />
      <Labels
        value={clip.color}
        onPick={(color) =>
          editSequence("Change label", (before) =>
            updateClips(before, ids, (each) => ({ ...each, color })),
          )
        }
      />
      <MenuSeparator />
      <Command name="remove" icon="delete" disabled={isLocked} />
      <Command name="removeRipple" disabled={isLocked} />
    </>
  );
}

function LaneItems({ track, time }: { track: string | null; time: number }) {
  const { sequence } = useStore(shown);
  const held = useStore(clipboard);
  const gap = track === null ? null : gapAt(sequence, track, time);
  return (
    <>
      {gap && (
        <>
          <Item
            label="Close the gap"
            icon="collapse-all"
            run={() =>
              editSequence("Close gap", (before, rules) =>
                closeGap(before, gap, rules),
              )
            }
          />
          <MenuSeparator />
        </>
      )}
      <Command name="paste" icon="paste" disabled={held === null} />
      <Command name="pasteInsert" disabled={held === null} />
      <Command name="selectAll" icon="select" />
      <MenuSeparator />
      <Command name="marker" icon="marker" />
      <MenuSeparator />
      <Item
        label="Add a video track"
        icon="add"
        run={() => newTrack("visual")}
      />
      <Item
        label="Add an audio track"
        icon="add"
        run={() => newTrack("audio")}
      />
      <MenuSeparator />
      <Command name="fit" icon="fit-width" />
    </>
  );
}

function MarkerItems({ id }: { id: string }) {
  const { sequence } = useStore(shown);
  const marker = sequence.markers[id];
  if (!marker) {
    return null;
  }
  return (
    <>
      <Item
        label="Rename"
        icon="rename"
        run={() => renaming.set({ kind: "marker", id })}
      />
      {marker.duration > 0 && (
        <Item
          label="Make it the range"
          icon="scene"
          run={() => setRange({ from: marker.start, to: endOf(marker) })}
        />
      )}
      <Labels
        value={marker.color}
        onPick={(color) =>
          editSequence("Change label", (before) =>
            updateMarker(before, id, { color }),
          )
        }
      />
      <MenuSeparator />
      <Command name="remove" icon="delete" />
    </>
  );
}

function TrackItems({ id }: { id: string }) {
  const { sequence } = useStore(shown);
  const track = sequence.tracks.find((each) => each.id === id);
  if (!track) {
    return null;
  }
  const { kind } = track;
  const count = Object.values(sequence.clips).filter(
    (clip) => clip.track === id,
  ).length;
  const others = sequence.tracks.filter((each) => each.id !== id);
  return (
    <>
      <Item
        label="Rename"
        icon="rename"
        keys="F2"
        run={() => renaming.set({ kind: "track", id })}
      />
      <Item
        label="Add a track above"
        icon="add"
        run={() => newTrack(kind, { id, above: true })}
      />
      <Item
        label="Add a track below"
        run={() => newTrack(kind, { id, above: false })}
      />
      <MenuSeparator />
      {kind === "visual" && (
        <Item
          label={switchLabel(track, "hidden")}
          icon={track.hidden ? "eye" : "eye-off"}
          run={() => flip(track, "hidden")}
        />
      )}
      <Item
        label={switchLabel(track, "muted")}
        icon={track.muted ? "speaker" : "speaker-off"}
        run={() => flip(track, "muted")}
      />
      <Item
        label={switchLabel(track, "solo")}
        run={() => flip(track, "solo")}
      />
      <Item
        label={switchLabel(track, "locked")}
        icon={track.locked ? "unlock" : "lock"}
        run={() => flip(track, "locked")}
      />
      {track.height !== null && (
        <Item label="Usual height" run={() => usualHeight(id)} />
      )}
      {kind === "audio" && others.length > 0 && (
        <>
          <MenuSeparator />
          <MenuGroup>
            <MenuGroupLabel>Quieter while these play</MenuGroupLabel>
            {others.map((other) => (
              <BaseMenu.CheckboxItem
                key={other.id}
                checked={track.duck?.under.includes(other.id) ?? false}
                onCheckedChange={() => flipDuck(track, other.id)}
                className={ITEM}
              >
                <span className="grid size-4 place-items-center">
                  <BaseMenu.CheckboxItemIndicator className="text-accent-ink">
                    <Icon name="check" />
                  </BaseMenu.CheckboxItemIndicator>
                </span>
                <span className="min-w-0 flex-1 truncate">
                  {trackName(other, sequence.tracks)}
                </span>
              </BaseMenu.CheckboxItem>
            ))}
          </MenuGroup>
        </>
      )}
      <MenuSeparator />
      <Item
        label={
          count > 0
            ? `Delete track and its ${count === 1 ? "clip" : `${count} clips`}`
            : "Delete track"
        }
        icon="delete"
        run={() => deleteTrack(id)}
      />
    </>
  );
}
