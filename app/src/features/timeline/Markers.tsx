import { useRef, type KeyboardEvent, type PointerEvent } from "react";

import type { Marker } from "@/connection/api";
import { NameField } from "@/features/assets/NameField";
import { editor } from "@/features/editor/editor";
import { openPane } from "@/features/editor/ui";
import { seek } from "@/features/stage/stage";
import { pixel, useAlong } from "@/features/timeline/along";
import { FILLS } from "@/features/timeline/looks";
import {
  pickMarker,
  renameMarker,
  renaming,
  shifting,
} from "@/features/timeline/marking";
import { follow } from "@/features/timeline/pointer";
import { drawn, shown, view } from "@/features/timeline/state";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { endOf, timecode } from "@/timeline/time";

/** The scenes and the moments that have a name, under the ruler; nothing while there are none. */
export function Markers() {
  const layer = useRef<HTMLDivElement>(null);
  const { markers } = useStore(shown, (current) => current.sequence);
  const scale = useStore(view, (current) => current.scale);
  const { from, to } = useStore(drawn);
  const list = Object.entries(markers)
    .filter(([, marker]) => endOf(marker) >= from && marker.start <= to)
    // Moments over scenes, and the later of two over the earlier.
    .toSorted(
      ([, a], [, b]) =>
        Number(b.duration > 0) - Number(a.duration > 0) || a.start - b.start,
    );

  return (
    <div className="relative h-5 overflow-clip border-b border-line bg-canvas">
      <MarkerLayer layer={layer}>
        {list.map(([id, marker]) => (
          <MarkerView
            key={id}
            id={id}
            marker={marker}
            scale={scale}
            room={roomAfter(markers, id, scale)}
          />
        ))}
      </MarkerLayer>
    </div>
  );
}

function MarkerLayer({
  layer,
  children,
}: {
  layer: React.RefObject<HTMLDivElement | null>;
  children: React.ReactNode;
}) {
  useAlong(layer);
  return (
    <div
      ref={layer}
      className="absolute inset-y-0 left-0 will-change-transform"
    >
      {children}
    </div>
  );
}

/** How many pixels a moment's name has before the next marker. */
function roomAfter(
  markers: Record<string, Marker>,
  id: string,
  scale: number,
): number {
  const { start } = markers[id];
  const next = Object.entries(markers)
    .filter(([other, marker]) => other !== id && marker.start > start)
    .reduce((least, [, marker]) => Math.min(least, marker.start), Infinity);
  return Math.min(180, (next - start) * scale - 2);
}

function MarkerView({
  id,
  marker,
  scale,
  room,
}: {
  id: string;
  marker: Marker;
  scale: number;
  room: number;
}) {
  const { fps, readOnly } = useStore(shown);
  const isPicked = useStore(
    editor,
    ({ selection }) =>
      selection?.kind === "marker" && selection.ids.includes(id),
  );
  const isNaming = useStore(
    renaming,
    (current) => current?.kind === "marker" && current.id === id,
  );
  const isScene = marker.duration > 0;
  const left = pixel(marker.start, scale);
  const width = pixel(endOf(marker), scale) - left;
  const name = marker.label || (isScene ? "Scene" : "Marker");

  const press = (part: "body" | "start" | "end") => (event: PointerEvent) => {
    event.stopPropagation();
    if (event.button !== 0 || isNaming) {
      return;
    }
    pickMarker(id);
    follow(event.nativeEvent, {
      begin: (at) => (readOnly ? null : shifting(at, id, part)),
      click: () => {
        seek(marker.start);
        openPane("inspector");
      },
      upright: false,
    });
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Enter" && !isNaming) {
      event.preventDefault();
      pickMarker(id);
      seek(marker.start);
      openPane("inspector");
    } else if (event.key === "F2") {
      renaming.set({ kind: "marker", id });
    }
  };

  const label = isNaming ? (
    <NameField
      name={marker.label}
      onKeep={(typed) => {
        renaming.set(null);
        renameMarker(id, typed.trim());
      }}
      onDrop={() => renaming.set(null)}
      className="min-w-24"
    />
  ) : (
    <span className="min-w-0 truncate">{name}</span>
  );

  return (
    <div
      data-marker={id}
      role="button"
      tabIndex={0}
      aria-pressed={isPicked}
      aria-label={`${name}, ${isScene ? "scene" : "marker"} at ${timecode(marker.start, fps)}`}
      title={name}
      onPointerDown={press("body")}
      onKeyDown={onKeyDown}
      onDoubleClick={() => {
        if (!readOnly) {
          renaming.set({ kind: "marker", id });
        }
      }}
      className={cn(
        "absolute inset-y-0.5 flex cursor-default items-center gap-0.5 text-caption font-medium select-none",
        isScene
          ? [
              "border border-line-control px-1.5 text-on-pastel dark:border-transparent",
              FILLS[marker.color ?? "stone"],
            ]
          : "bg-panel pr-0.5 text-ink outline -outline-offset-1 outline-line-control",
        isNaming && "z-30",
        isPicked && "z-20 outline outline-offset-1 outline-accent-ink",
      )}
      style={
        isScene
          ? {
              left,
              width: Math.max(3, width - 1),
              // The name stays in view for as long as any of the scene is.
              paddingLeft: `clamp(6px, calc((var(--from) - ${left}) * 1px + 6px), ${Math.max(6, width - 60)}px)`,
            }
          : { left: left - 1, maxWidth: isNaming ? 200 : Math.max(12, room) }
      }
    >
      {isScene ? (
        <>
          {width >= 24 && label}
          {!readOnly && width >= 24 && (
            <>
              <span
                onPointerDown={press("start")}
                className="absolute inset-y-0 left-0 w-1.5 cursor-ew-resize"
              />
              <span
                onPointerDown={press("end")}
                className="absolute inset-y-0 right-0 w-1.5 cursor-ew-resize"
              />
            </>
          )}
        </>
      ) : (
        <>
          <Flag color={marker.color} />
          {(isNaming || room >= 40) && label}
        </>
      )}
    </div>
  );
}

function Flag({ color }: { color: Marker["color"] }) {
  return (
    <span className="relative h-4 w-2.5 shrink-0">
      <span className="absolute inset-y-0 left-0 w-px bg-ink" />
      <span
        className={cn(
          "absolute top-0.5 left-px size-2 border border-l-0 border-ink",
          color ? FILLS[color] : "bg-accent",
        )}
      />
    </span>
  );
}
