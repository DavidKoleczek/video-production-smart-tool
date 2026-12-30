import { ErrorBoundary } from "@/components/ErrorBoundary";
import { Monitor } from "@/features/monitor/Monitor";
import { CompareBar } from "@/features/versions/CompareBar";

/**
 * Top-level mode for steering a video through playback, assets, frame markup, and chat without timeline or inspector
 * clutter.
 */
export function OverviewWorkspace() {
  return (
    <div className="flex min-h-0 flex-1 flex-col bg-canvas">
      <section className="flex min-h-0 flex-1 flex-col overflow-hidden bg-panel">
        <ErrorBoundary what="The monitor" className="m-3">
          <Monitor hasTimeBar />
        </ErrorBoundary>
      </section>
      <CompareBar />
    </div>
  );
}
