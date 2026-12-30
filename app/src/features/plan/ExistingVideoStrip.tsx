import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { thumbUrl } from "@/features/assets/assets";
import { video } from "@/features/video/video";
import { useStore } from "@/lib/store";
import { formatClock } from "./plan";
import type { ExistingSectionVideo } from "./types";

/**
 * Renders the portion of the edited video that already exists on the timeline for a section.
 * Renders nothing when no clips overlap the section's span.
 */
export function ExistingVideoStrip({
  existing,
  onPlayAt,
}: {
  existing: ExistingSectionVideo | null;
  onPlayAt: (time: number) => void;
}) {
  const media = useStore(video, (open) => open?.media ?? "");

  if (!existing) {
    return null;
  }

  return (
    <div className="mx-5 mb-3 overflow-hidden rounded-md border border-line bg-canvas">
      <div className="flex items-center justify-between gap-2 border-b border-line bg-field/80 px-2.5 py-1">
        <span className="mono-annotation text-ink-muted">
          {formatClock(existing.start)}–{formatClock(existing.end)}
        </span>
        <Button
          size="sm"
          variant="ghost"
          onClick={(event) => {
            event.stopPropagation();
            onPlayAt(existing.start);
          }}
          className="h-5.5 gap-1 px-1.5 text-caption"
        >
          <Icon name="play" size={16} />
          Play cut
        </Button>
      </div>

      {existing.frames.length > 0 ? (
        <div
          className="grid gap-px bg-line"
          style={{
            gridTemplateColumns: `repeat(${existing.frames.length}, minmax(0, 1fr))`,
          }}
        >
          {existing.frames.map((frame, index) => (
            <button
              key={`${frame.asset.path}:${frame.at}:${index}`}
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onPlayAt(frame.timelineAt);
              }}
              className="group/thumb relative aspect-video overflow-hidden bg-canvas text-left focus-visible:focus-ring focus-visible:outline-none"
            >
              <img
                src={thumbUrl(media, frame.asset, {
                  at: frame.at,
                  height: 160,
                })}
                alt={frame.clipName}
                loading="lazy"
                draggable={false}
                className="size-full object-cover transition-opacity group-hover/thumb:opacity-90"
              />
              <span className="pointer-events-none absolute right-1 bottom-1 rounded-sm bg-raised/90 px-1 py-0.5 mono-annotation text-ink opacity-0 transition-opacity group-hover/thumb:opacity-100">
                {formatClock(frame.timelineAt)}
              </span>
            </button>
          ))}
        </div>
      ) : (
        existing.generatedLabels.length > 0 && (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onPlayAt(existing.start);
            }}
            className="flex w-full items-center gap-2 px-3 py-2 text-left text-body text-ink hover:bg-hover focus-visible:focus-ring focus-visible:outline-none"
          >
            <span className="truncate">
              {existing.generatedLabels.join(" · ")}
            </span>
          </button>
        )
      )}
    </div>
  );
}
