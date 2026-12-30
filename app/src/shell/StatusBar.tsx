import { useEffect } from "react";

import type { Sequence } from "@/connection/api";
import { editor, useSequence, type Selection } from "@/features/editor/editor";
import { overlay, word } from "@/features/editor/ui";
import { computeTimings, formatClock } from "@/features/plan/plan";
import { usePlan, useWorkspaceMode } from "@/features/plan/store";
import { useVersions } from "@/features/versions/versions";
import { useDocument } from "@/features/video/video";
import { countLabel } from "@/lib/format";
import { keysLabel } from "@/lib/keys";
import { useStore } from "@/lib/store";
import { trackTag } from "@/timeline/labels";
import { lengthOf, timecode } from "@/timeline/time";

const WORD_MS = 5000;

const HINTS = {
  select: `Drag to move. ${keysLabel("Ctrl")} makes room, ${keysLabel("Alt")} copies.`,
  cut: `Click a clip to cut it. ${keysLabel("Shift")} cuts every track.`,
  slip: "Drag a clip to change which part of its file it shows.",
};

function selectionLabel(selection: Selection, sequence: Sequence): string {
  const id = selection?.ids[0];
  if (!selection || id === undefined) {
    return countLabel(Object.keys(sequence.clips).length, "clip");
  }
  switch (selection.kind) {
    case "clips":
      return `${countLabel(selection.ids.length, "clip")} selected`;
    case "track": {
      const track = sequence.tracks.find((each) => each.id === id);
      return track
        ? `Track ${trackTag(track, sequence.tracks)} selected`
        : "Track selected";
    }
    case "transition":
      return "Transition selected";
    case "marker": {
      const marker = sequence.markers[id];
      return marker && marker.duration > 0
        ? "Scene selected"
        : "Marker selected";
    }
    case "asset":
      return "File selected";
    default:
      return countLabel(Object.keys(sequence.clips).length, "clip");
  }
}

/** Along the bottom: what is picked, what a drag would do, and a word on what just happened. */
export function StatusBar() {
  const document = useDocument();
  const sequence = useSequence();
  const mode = useWorkspaceMode();
  const { plan } = usePlan();
  const { comparing } = useVersions();
  const { selection, tool } = useStore(editor);
  const said = useStore(word);

  useEffect(() => {
    if (!said) {
      return;
    }
    const timer = setTimeout(() => word.set(null), WORD_MS);
    return () => clearTimeout(timer);
  }, [said]);

  const { width, height } = document.canvas;
  const planTimings = mode === "plan" ? computeTimings(plan) : null;
  const leftSummary =
    mode === "plan"
      ? countLabel(plan.sections.length, "section")
      : selectionLabel(selection, sequence);
  const hint =
    mode === "plan"
      ? comparing
        ? null
        : "Tab indents bullets, Alt+Up/Down reorders, drop files on a section to attach."
      : mode === "overview"
        ? `Mark up a frame (${keysLabel("P")}), write a note on it (${keysLabel("N")}), or describe changes in Chat.`
        : HINTS[tool];
  const lengthText =
    mode === "plan" &&
    Object.keys(sequence.clips).length === 0 &&
    planTimings &&
    planTimings.totalDuration > 0
      ? `est. ${formatClock(planTimings.totalDuration)}`
      : timecode(lengthOf(sequence), document.fps);

  return (
    <footer className="flex h-6 shrink-0 items-center gap-4 border-t border-line bg-panel px-3 text-caption text-ink-muted">
      <span className="whitespace-nowrap">{leftSummary}</span>
      <span role="status" className="min-w-0 flex-1 truncate text-ink">
        {said?.text}
      </span>
      {!said && <span className="truncate max-[1100px]:hidden">{hint}</span>}
      <span className="mono-annotation whitespace-nowrap">
        {width} × {height} · {document.fps} fps · {lengthText}
      </span>
      <button
        type="button"
        onClick={() => overlay.set("shortcuts")}
        className="rounded-sm whitespace-nowrap hover:text-ink focus-visible:focus-ring focus-visible:outline-none"
      >
        Shortcuts
      </button>
    </footer>
  );
}
