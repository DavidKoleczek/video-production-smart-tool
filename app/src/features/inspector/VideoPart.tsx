import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Select } from "@/components/ui/select";
import { Tooltip } from "@/components/ui/tooltip";
import { ValueField } from "@/components/ui/value-field";
import type { VideoDocument } from "@/connection/api";
import { editor, stepOut, useSequence } from "@/features/editor/editor";
import { ColorField } from "@/features/inspector/ColorField";
import { Body, Fact, Group } from "@/features/inspector/Group";
import { Head, NameField } from "@/features/inspector/Head";
import { COMPACT_FIELD } from "@/features/inspector/values";
import { edit, useDocument } from "@/features/video/video";
import { RateField } from "@/features/videos/RateField";
import { readRate } from "@/features/videos/rates";
import { SHAPES } from "@/features/videos/shapes";
import { countLabel } from "@/lib/format";
import { useStore } from "@/lib/store";
import { withSequence } from "@/timeline/edits";
import { lengthOf, timecode } from "@/timeline/time";

const LEAST_SIDE = 16;
const MOST_SIDE = 16_384;
const SIZES = [
  ...SHAPES,
  { name: "Wide 4K", ratio: "16:9", width: 3840, height: 2160 },
].map(({ name, ratio, width, height }) => ({
  value: `${width}x${height}`,
  label: name,
  aside: ratio,
}));

/** With nothing picked: the video itself, or the sequence that was stepped into. */
export function VideoPart() {
  const sequence = useSequence();
  const id = useStore(editor, (state) => state.sequence);
  const trail = useStore(editor, (state) => state.trail);
  const { title, main, canvas, fps } = useDocument();
  const isMain = id === main;
  const duration = timecode(lengthOf(sequence), fps);
  return (
    <>
      <Head
        icon={isMain ? "film" : "layers"}
        kind={isMain ? "Video" : "Sequence"}
        tone="neutral"
        subtitle={
          isMain
            ? `${canvas.width} × ${canvas.height} · ${fps} fps · ${duration}`
            : `Nested · ${countLabel(Object.keys(sequence.clips).length, "clip")} · ${duration}`
        }
        aside={
          !isMain && trail.length > 0 ? (
            <Tooltip content="Back to parent sequence">
              <Button size="sm" onClick={() => stepOut()} className="gap-1">
                <Icon name="back" className="size-3.5" />
                Back
              </Button>
            </Tooltip>
          ) : undefined
        }
      >
        {isMain ? (
          <NameField
            label="Title of the video"
            value={title}
            placeholder="Untitled"
            onChange={(next) =>
              edit(
                "Rename video",
                (before) => ({ ...before, title: next }),
                "title",
              )
            }
          />
        ) : (
          <NameField
            label="Name of the sequence"
            value={sequence.name ?? ""}
            placeholder={id}
            onChange={(name) =>
              edit(
                "Rename sequence",
                (before) =>
                  withSequence(before, id, (current) => ({
                    ...current,
                    name: name || null,
                  })),
                "sequence-name",
              )
            }
          />
        )}
      </Head>
      <Body>
        <FrameGroup />
        <RateGroup />
        <p className="p-3 text-caption text-ink-muted">
          Select a clip, track, transition, or marker on the timeline to edit it
          here.
        </p>
      </Body>
    </>
  );
}

function FrameGroup() {
  const { canvas } = useDocument();
  const change = (
    label: string,
    next: Partial<VideoDocument["canvas"]>,
    key: string | null,
  ) =>
    edit(
      label,
      (before) => ({ ...before, canvas: { ...before.canvas, ...next } }),
      key,
    );
  const size = `${canvas.width}x${canvas.height}`;
  const side = {
    min: LEAST_SIDE,
    max: MOST_SIDE,
    // Even, as the encoders of every common format need it.
    step: 2,
    unit: "px",
    bar: false,
    className: COMPACT_FIELD,
  };
  return (
    <Group name="Frame">
      <Select
        inline
        label="Shape"
        value={SIZES.some(({ value }) => value === size) ? size : null}
        placeholder="Custom"
        onChange={(next) => {
          const [width, height] = next.split("x").map(Number);
          change("Change shape", { width, height }, null);
        }}
        items={SIZES}
        className="h-7 px-2"
      />
      <div className="flex gap-1.5">
        <ValueField
          {...side}
          label="W"
          value={canvas.width}
          onChange={(width) => change("Change width", { width }, "width")}
        />
        <ValueField
          {...side}
          label="H"
          value={canvas.height}
          onChange={(height) => change("Change height", { height }, "height")}
        />
      </div>
      <div className="flex">
        <ColorField
          label="Background"
          value={canvas.background}
          onChange={(background) =>
            change("Change background", { background }, "background")
          }
        />
      </div>
    </Group>
  );
}

function Rate() {
  const { fps } = useDocument();
  // Null while the field shows the rate there is. What can't be one stays in it until it is written over.
  const [typed, setTyped] = useState<string | null>(null);
  const keep = (text: string) => {
    const next = readRate(text);
    if (next !== null) {
      edit("Change frame rate", (before) => ({ ...before, fps: next }));
      setTyped(null);
    }
  };
  return (
    <RateField
      size="sm"
      text={typed ?? String(fps)}
      onType={setTyped}
      onPick={keep}
      onBlur={() => typed !== null && keep(typed)}
      onKeyDown={(event) => {
        if (event.key === "Enter" && typed !== null) {
          keep(typed);
        } else if (event.key === "Escape") {
          event.stopPropagation();
          setTyped(null);
        }
      }}
    />
  );
}

function RateGroup() {
  const { fps } = useDocument();
  const sequence = useSequence();
  return (
    <Group name="Time">
      <Rate />
      <Fact label="Length">{timecode(lengthOf(sequence), fps)}</Fact>
      <Fact label="Clips">{Object.keys(sequence.clips).length}</Fact>
      <Fact label="Tracks">{sequence.tracks.length}</Fact>
    </Group>
  );
}
