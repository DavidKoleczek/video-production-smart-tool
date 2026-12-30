import { editor } from "@/features/editor/editor";
import { AssetPart } from "@/features/inspector/AssetPart";
import { ClipsPart } from "@/features/inspector/ClipsPart";
import { MarkerPart } from "@/features/inspector/MarkerPart";
import { TrackPart } from "@/features/inspector/TrackPart";
import { TransitionPart } from "@/features/inspector/TransitionPart";
import { VideoPart } from "@/features/inspector/VideoPart";
import { useStore } from "@/lib/store";

/** What can be set on what is picked, or on the video while nothing is. */
export function Inspector() {
  return (
    <div className="@container flex min-h-0 flex-1 flex-col bg-panel">
      <Part />
    </div>
  );
}

function Part() {
  const selection = useStore(editor, (state) => state.selection);
  const id = selection?.ids[0];
  if (!selection || id === undefined) {
    return <VideoPart />;
  }
  switch (selection.kind) {
    case "clips":
      return <ClipsPart ids={selection.ids} />;
    case "transition":
      return <TransitionPart id={id} />;
    case "track":
      return <TrackPart id={id} />;
    case "marker":
      return <MarkerPart id={id} />;
    case "asset":
      return <AssetPart path={id} />;
    default:
      return <VideoPart />;
  }
}
