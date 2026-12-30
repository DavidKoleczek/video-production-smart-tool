import { useEffect } from "react";

import type { IconName } from "@/components/ui/icon";
import { editor } from "@/features/editor/editor";
import { expanded } from "@/features/editor/ui";
import { MarkedFrames } from "@/features/feedback/MarkedFrames";
import { Frame } from "@/features/monitor/Frame";
import { Source } from "@/features/monitor/Source";
import { Strip } from "@/features/monitor/Strip";
import { TimeBar } from "@/features/monitor/TimeBar";
import { Transport } from "@/features/monitor/Transport";
import { useStore } from "@/lib/store";

export type SourceBackAction = {
  label: string;
  icon?: IconName;
  onClick: () => void;
};

/** The video at the playhead, or a file in its place. */
export function Monitor({
  hasTimeBar = false,
  sourceBack,
}: {
  /** Whether it shows where the playhead is itself, for where there is no timeline. */
  hasTimeBar?: boolean;
  /** Override for the back/close button shown while previewing a standalone file. */
  sourceBack?: SourceBackAction;
}) {
  const source = useStore(editor, (state) => state.source);
  const isExpanded = useStore(expanded);

  // Without it there would be nothing in the window.
  useEffect(() => () => expanded.set(false), []);

  return (
    <div className="@container relative flex min-h-0 flex-1 flex-col bg-canvas">
      {/* Kept under a file rather than taken away, since the stage would have to load everything anew. */}
      <div inert={source !== null} className="flex min-h-0 flex-1 flex-col">
        {!isExpanded && <Strip />}
        <div className="flex min-h-0 flex-1">
          {!isExpanded && <MarkedFrames />}
          <Frame />
        </div>
        {hasTimeBar && <TimeBar />}
        <Transport />
      </div>
      {source !== null && <Source path={source} backAction={sourceBack} />}
    </div>
  );
}
