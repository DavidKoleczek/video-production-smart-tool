import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Tooltip } from "@/components/ui/tooltip";
import { COMMANDS } from "@/features/editor/commands";
import { overlay } from "@/features/editor/ui";
import { VideoList } from "@/features/videos/VideoList";
import { opening, video } from "@/features/video/video";
import { keysLabel } from "@/lib/keys";
import { useStore } from "@/lib/store";

/** What the video is called; one that can't be read by its folder's name, and null when there is none. */
function useTitle(): string | null {
  const title = useStore(video, (current) => current?.document.title);
  const { id, problem } = useStore(opening);
  return title ?? (problem && !problem.isMissing ? id : null);
}

/** The video that is open, by its title, opening those to go to. */
export function VideoSwitcher() {
  const open = useStore(overlay) === "videos";
  const title = useTitle();
  const close = () =>
    // Something else may have opened over the editor in its place.
    overlay.set((current) => (current === "videos" ? null : current));
  return (
    <Popover
      open={open}
      onOpenChange={(next) => (next ? overlay.set("videos") : close())}
    >
      <Tooltip
        content={title ?? "Videos"}
        keys={keysLabel(COMMANDS.videos.keys[0])}
        disabled={open}
      >
        <PopoverTrigger
          render={
            <Button
              size="sm"
              aria-label={title === null ? "Videos" : `Video: ${title}`}
              // Gives way before what is beside it does.
              className="max-w-100 min-w-20 shrink-8"
            />
          }
        >
          <span className="min-w-0 truncate text-body font-medium">
            {title ?? "Videos"}
          </span>
          <Icon name="chevron" className="text-ink-muted" />
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent
        label="Videos"
        align="start"
        className="w-96 max-w-[calc(100vw-16px)]"
      >
        <VideoList onDone={close} />
      </PopoverContent>
    </Popover>
  );
}
