import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import type { Marker } from "@/connection/api";
import { editSequence } from "@/features/editor/changes";
import {
  clearSelection,
  setRange,
  useSequence,
} from "@/features/editor/editor";
import { TimeField } from "@/features/inspector/fields";
import { Body, Fact, Group } from "@/features/inspector/Group";
import { Head, LabelButton, NameField } from "@/features/inspector/Head";
import { pause, seek } from "@/features/stage/stage";
import { useDocument } from "@/features/video/video";
import { CommandButton } from "@/shell/TopBar";
import { updateMarker } from "@/timeline/edits";
import { endOf, lengthLabel, timecode } from "@/timeline/time";

/** A moment that has a name, or a scene once it has a length. */
export function MarkerPart({ id }: { id: string }) {
  const { fps } = useDocument();
  const marker = useSequence().markers[id];
  if (!marker) {
    return null;
  }
  const isScene = marker.duration > 0;
  const ends = endOf(marker);
  const change = (label: string, next: Partial<Marker>, key: string | null) =>
    editSequence(
      label,
      (sequence) => updateMarker(sequence, id, next),
      key && `${key}:${id}`,
    );
  return (
    <>
      <Head
        icon={isScene ? "scene" : "marker"}
        kind={isScene ? "Scene" : "Marker"}
        tone={marker.color ?? (isScene ? "stone" : "accent")}
        subtitle={
          isScene
            ? `${timecode(marker.start, fps)} to ${timecode(ends, fps)} · ${lengthLabel(marker.duration)}`
            : `At ${timecode(marker.start, fps)}`
        }
        onClear={clearSelection}
        aside={
          <>
            <LabelButton
              shown={marker.color ?? "stone"}
              own={marker.color}
              onChange={(color) => change("Change label", { color }, null)}
            />
            <CommandButton name="remove" icon="delete" />
          </>
        }
      >
        <NameField
          label="Name of the marker"
          value={marker.label}
          placeholder={isScene ? "Scene" : "Marker"}
          onChange={(label) => change("Rename marker", { label }, "label")}
        />
      </Head>
      <Body key={id}>
        <Group name="Time">
          <div className="grid grid-cols-1 gap-1.5 @min-[17.5rem]:grid-cols-2">
            <TimeField
              label="Start"
              value={marker.start}
              compact
              onChange={(start) => change("Move marker", { start }, "start")}
            />
            <TimeField
              label="Length"
              value={marker.duration}
              compact
              onChange={(duration) =>
                change("Change the scene's length", { duration }, "length")
              }
            />
          </div>
          {isScene && <Fact label="Ends">{timecode(ends, fps)}</Fact>}
          <div className="flex flex-wrap gap-1.5 pt-1">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                pause();
                seek(marker.start);
              }}
            >
              <Icon name="clock" />
              Go to start
            </Button>
            {isScene && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setRange({ from: marker.start, to: ends })}
              >
                <Icon name="scene" />
                Use as range
              </Button>
            )}
          </div>
          <p className="pt-0.5 text-caption text-ink-muted">
            {isScene
              ? "A scene: it names this stretch of the video."
              : "Give it a length to name a scene."}
          </p>
        </Group>
      </Body>
    </>
  );
}
