import { Button } from "@/components/ui/button";
import { Icon, type IconName } from "@/components/ui/icon";
import { Select } from "@/components/ui/select";
import { Tooltip } from "@/components/ui/tooltip";
import { ValueField } from "@/components/ui/value-field";
import type { Component, Track } from "@/connection/api";
import { editSequence } from "@/features/editor/changes";
import { clearSelection, useSequence } from "@/features/editor/editor";
import { DuckingGroup } from "@/features/inspector/DuckingGroup";
import { EffectsGroup } from "@/features/inspector/EffectsGroup";
import { Body, Group } from "@/features/inspector/Group";
import { Head, NameField } from "@/features/inspector/Head";
import { ResetButton } from "@/features/inspector/Row";
import { LOUDEST_DB, QUIETEST_DB } from "@/features/inspector/SoundGroup";
import { formatSigned } from "@/features/inspector/summary";
import { FIELD, rounded } from "@/features/inspector/values";
import { flip, switchLabel, type Switch } from "@/features/timeline/tracks";
import { countLabel } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  clipsOn,
  freeId,
  tracksToPlayThrough,
  updateTrack,
} from "@/timeline/edits";
import { trackName, trackTag } from "@/timeline/labels";
import { lengthOf } from "@/timeline/time";

// No track has it for an id.
const MIX = ":mix";

const FIELD_RESET_GRID =
  "grid grid-cols-[minmax(0,1fr)_1.25rem] items-center gap-x-1";

const TRACK_TOGGLES: Record<Track["kind"], [Switch, IconName, IconName][]> = {
  visual: [
    ["hidden", "eye", "eye-off"],
    ["muted", "speaker", "speaker-off"],
    ["locked", "unlock", "lock"],
  ],
  audio: [
    ["muted", "speaker", "speaker-off"],
    ["solo", "speaker", "speaker"],
    ["locked", "unlock", "lock"],
  ],
};

function trackSubtitle(track: Track, clipCount: number): string {
  const parts: string[] = [
    clipCount === 0 ? "No clips" : countLabel(clipCount, "clip"),
  ];
  if (track.kind === "visual" && track.hidden) {
    parts.push("Hidden");
  }
  if (track.muted) {
    parts.push("Muted");
  }
  if (track.kind === "audio" && track.solo) {
    parts.push("Solo");
  }
  if (track.locked) {
    parts.push("Locked");
  }
  return parts.join(" · ");
}

/** A row of the timeline: its name, how loud it is, and what goes for everything on it. */
export function TrackPart({ id }: { id: string }) {
  const sequence = useSequence();
  const track = sequence.tracks.find((each) => each.id === id);
  if (!track) {
    return null;
  }
  const isSeen = track.kind === "visual";
  const goesTo = tracksToPlayThrough(sequence.tracks, id);
  const clipCount = clipsOn(sequence, id).length;
  const tag = trackTag(track, sequence.tracks);
  const soundChanged = track.gain_db !== 0 || track.into !== null;

  const change = (
    label: string,
    make: (current: Track) => Partial<Track>,
    key: string | null = null,
  ) =>
    editSequence(
      label,
      (before) => {
        const current = before.tracks.find((each) => each.id === id);
        return current ? updateTrack(before, id, make(current)) : before;
      },
      key && `${key}:${id}`,
    );
  const addEffect = (component: Component) =>
    change(`Add ${component.title.toLowerCase()}`, ({ effects }) => ({
      effects: [
        ...effects,
        {
          id: freeId(
            Object.fromEntries(effects.map((each) => [each.id, each])),
            component.ref.slice(component.ref.indexOf("/") + 1),
            "effect",
          ),
          component: component.ref,
          params: {},
          source_in: 0,
          length: null,
          enabled: true,
        },
      ],
    }));

  const soundSummaryParts: string[] = [];
  if (track.gain_db !== 0) {
    soundSummaryParts.push(`${formatSigned(rounded(track.gain_db, 1))} dB`);
  }
  if (track.into !== null) {
    const target = sequence.tracks.find((each) => each.id === track.into);
    if (target) {
      soundSummaryParts.push(`Via ${trackTag(target, sequence.tracks)}`);
    }
  }

  const soundSection = (
    <Group
      name="Sound"
      summary={
        soundSummaryParts.length > 0 ? soundSummaryParts.join(" · ") : undefined
      }
      changed={soundChanged}
      onReset={
        soundChanged
          ? () =>
              change("Reset sound", () => ({
                gain_db: 0,
                into: null,
              }))
          : undefined
      }
    >
      <div className={FIELD_RESET_GRID}>
        <ValueField
          label="Gain"
          value={track.gain_db}
          min={QUIETEST_DB}
          max={LOUDEST_DB}
          softMin={-40}
          softMax={12}
          origin={0}
          step={0.5}
          precision={1}
          format={formatSigned}
          unit="dB"
          onReset={
            track.gain_db !== 0
              ? () => change("Reset gain", () => ({ gain_db: 0 }))
              : undefined
          }
          onChange={(gain_db) =>
            change("Change the track's gain", () => ({ gain_db }), "gain")
          }
          className={FIELD}
        />
        {track.gain_db !== 0 ? (
          <ResetButton
            label="Gain"
            onClick={() => change("Reset gain", () => ({ gain_db: 0 }))}
          />
        ) : (
          <span />
        )}
      </div>
      {goesTo.length > 0 && (
        <div className={FIELD_RESET_GRID}>
          <Select
            inline
            label="Plays through"
            value={track.into ?? MIX}
            items={[
              { value: MIX, label: "Straight into the mix" },
              ...goesTo.map((each) => ({
                value: each.id,
                label: trackName(each, sequence.tracks),
                aside: trackTag(each, sequence.tracks),
              })),
            ]}
            onChange={(into) =>
              change("Change what the track plays through", () => ({
                into: into === MIX ? null : into,
              }))
            }
            className="h-7 px-2"
          />
          {track.into !== null ? (
            <ResetButton
              label="Plays through"
              onClick={() => change("Reset routing", () => ({ into: null }))}
            />
          ) : (
            <span />
          )}
        </div>
      )}
    </Group>
  );

  const duckingSection = (
    <DuckingGroup
      track={track}
      tracks={sequence.tracks}
      onChange={(label, duck, key) => change(label, () => ({ duck }), key)}
    />
  );

  const effectsSection = (
    <EffectsGroup
      effects={track.effects}
      span={{ start: 0, duration: lengthOf(sequence) }}
      on={isSeen ? ["picture", "sound"] : ["sound"]}
      empty="None yet. One here applies to every clip on the track."
      onAdd={addEffect}
      onChange={(label, make, key) =>
        change(label, ({ effects }) => ({ effects: make(effects) }), key)
      }
    />
  );

  return (
    <>
      <Head
        icon={isSeen ? "film" : "waveform"}
        kind={isSeen ? "Video track" : "Audio track"}
        tone="neutral"
        tag={tag}
        subtitle={trackSubtitle(track, clipCount)}
        onClear={clearSelection}
        aside={TRACK_TOGGLES[track.kind].map(([which, off, on]) => {
          const isOn = track[which];
          const label = switchLabel(track, which);
          return (
            <Tooltip key={which} content={label}>
              <Button
                size="sm"
                icon
                aria-label={label}
                aria-pressed={isOn}
                onClick={(event) => flip(track, which, event.altKey)}
                className={cn(
                  isOn &&
                    which === "solo" &&
                    "border-accent bg-accent text-on-accent hover:bg-accent aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-on-accent",
                )}
              >
                {which === "solo" ? (
                  <span className="mono-annotation">S</span>
                ) : (
                  <Icon name={isOn ? on : off} />
                )}
              </Button>
            </Tooltip>
          );
        })}
      >
        <NameField
          label="Name of the track"
          value={track.name ?? ""}
          placeholder={trackName({ ...track, name: null }, sequence.tracks)}
          onChange={(name) =>
            change("Rename track", () => ({ name: name || null }), "name")
          }
        />
      </Head>
      <Body key={id}>
        {isSeen ? (
          <>
            {effectsSection}
            {soundSection}
            {duckingSection}
          </>
        ) : (
          <>
            {soundSection}
            {duckingSection}
            {effectsSection}
          </>
        )}
      </Body>
    </>
  );
}
