import { useEffect, useState } from "react";

import type { Component } from "@/connection/api";
import { PreviewStage } from "@/features/library/PreviewStage";
import { reelOf, SHAPE, sheetOf, type Place } from "@/features/library/samples";
import { stage } from "@/features/stage/stage";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import type { StageProblem } from "@/stage/protocol";

// How long the pointer rests on a tile before it plays, so that one it only passes does not.
const REST_MS = 120;

/** Every component of the list in its place, at a moment that shows what it is, over the tiles. */
export function Stills({
  components,
  places,
  height,
  onDrawn,
  onProblems,
}: {
  components: Component[];
  places: Place[];
  height: number;
  /** The pictures show. */
  onDrawn: () => void;
  onProblems: (problems: StageProblem[]) => void;
}) {
  const [drawn, setDrawn] = useState<string | null>(null);
  // What is on the sheet, wherever it is there: tiles that only moved keep the pictures they have until they follow.
  const name = components.map(({ ref }) => ref).join(" ");
  const isThere = components.length > 0 && places.length > 0;
  return (
    <div
      aria-hidden
      className={cn(
        "pointer-events-none absolute inset-0 z-10 overflow-clip",
        (!isThere || drawn !== name) && "invisible",
      )}
    >
      <PreviewStage
        document={isThere ? sheetOf(components, places, height) : null}
        name={name}
        onDrawn={(done) => {
          setDrawn(done);
          onDrawn();
        }}
        onProblems={onProblems}
        style={{ left: 0, top: 0, width: height * SHAPE, height }}
      />
    </div>
  );
}

/** The component the pointer rests on, at work, over its tile. */
export function Reel({
  component,
  places,
}: {
  component: Component | null;
  places: Place[];
}) {
  // The video itself has first call on the machine while it plays.
  const isBusy = useStore(stage, ({ playing }) => playing);
  const [resting, setResting] = useState<Component | null>(null);
  const [drawn, setDrawn] = useState<string | null>(null);

  useEffect(() => {
    const isStill = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    const timer = setTimeout(
      () => setResting(isStill ? null : component),
      component === null ? 0 : REST_MS,
    );
    return () => clearTimeout(timer);
  }, [component]);

  const shown = isBusy ? null : resting;
  const place = places.find(({ ref }) => ref === shown?.ref);
  const isShown =
    place !== undefined && component === shown && drawn === shown?.ref;
  return (
    <div
      aria-hidden
      className={cn(
        "pointer-events-none absolute z-10 overflow-clip bg-on-pastel",
        !isShown && "invisible",
      )}
      style={{
        left: place?.x ?? 0,
        top: place?.y ?? 0,
        width: place?.width ?? 0,
        aspectRatio: SHAPE,
      }}
    >
      <PreviewStage
        document={shown ? reelOf(shown) : null}
        name={shown?.ref ?? ""}
        plays
        onDrawn={setDrawn}
        style={{ inset: 0, width: "100%", height: "100%" }}
      />
    </div>
  );
}
