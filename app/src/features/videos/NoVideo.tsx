import { useEffect } from "react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import { LoadingMark } from "@/components/ui/loading-mark";
import { Notice } from "@/components/ui/notice";
import { overlay } from "@/features/editor/ui";
import { startOf } from "@/features/videos/listing";
import { goToVideo } from "@/features/videos/route";
import { loadVideos, showVideo, useVideos } from "@/features/videos/videos";
import { opening } from "@/features/video/video";
import { useStore } from "@/lib/store";

function NewVideoButton({ isMain }: { isMain: boolean }) {
  return (
    <Button
      size="lg"
      variant={isMain ? "primary" : "secondary"}
      onClick={() => overlay.set("new-video")}
    >
      <Icon name="add" />
      New video
    </Button>
  );
}

/** What there is while no video is open: that one is on its way, what is wrong with it, or that there is none. */
export function NoVideo() {
  const { id, problem } = useStore(opening);
  const { videos, last, error } = useVideos();

  // The others there are, to go on to one of them.
  useEffect(() => {
    if (problem) {
      void loadVideos();
    }
  }, [problem]);

  if (id && problem && !problem.isMissing) {
    return (
      <div className="flex max-w-160 min-w-0 flex-col items-start gap-3">
        <Notice title="This video can't be opened.">
          <p className="whitespace-pre-line">{problem.message}</p>
        </Notice>
        <Button variant="secondary" onClick={() => void showVideo(id)}>
          <Icon name="folder" />
          Show its folder
        </Button>
      </div>
    );
  }
  if (problem && videos) {
    const others = videos.filter((video) => video.id !== id);
    const next = startOf({ videos: others, last: last === id ? null : last });
    const title = others.find((video) => video.id === next)?.title;
    return (
      <EmptyState
        tile={<Icon name="film" size={24} />}
        tileClassName="bg-pastel-stone"
        title="This video isn't here"
        className="w-full max-w-120 py-12"
        action={
          <div className="mt-2 flex max-w-full gap-2">
            {next && (
              <Button
                size="lg"
                variant="primary"
                onClick={() => goToVideo(next, true)}
                className="min-w-0 shrink"
              >
                <span className="truncate">Open {title}</span>
              </Button>
            )}
            <NewVideoButton isMain={!next} />
          </div>
        }
      />
    );
  }
  if (id === null && videos?.length === 0) {
    return (
      <EmptyState
        tile={<Icon name="film" size={24} />}
        tileClassName="bg-pastel-lilac"
        title="No videos here yet"
        className="w-full max-w-120 py-12"
        action={
          <div className="mt-2">
            <NewVideoButton isMain />
          </div>
        }
      />
    );
  }
  if (error) {
    return <Notice className="max-w-120">{error}</Notice>;
  }
  return <LoadingMark size={24} />;
}
