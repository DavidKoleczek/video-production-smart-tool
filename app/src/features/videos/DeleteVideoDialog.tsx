import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Notice } from "@/components/ui/notice";
import type { VideoSummary } from "@/connection/api";
import { describe } from "@/connection/errors";
import { deleteVideo, deleting } from "@/features/videos/videos";
import { useStore } from "@/lib/store";

/** Asks before a video goes to the trash. */
export function DeleteVideoDialog() {
  const video = useStore(deleting);
  // What the dialog says as it closes.
  const [last, setLast] = useState(video);
  if (video && video !== last) {
    setLast(video);
  }
  return (
    <Dialog
      open={video !== null}
      onOpenChange={(open) => !open && deleting.set(null)}
    >
      <DialogContent
        title={`Delete ${last?.title ?? "this video"}?`}
        className="max-w-100"
      >
        {last && <Asking video={last} />}
      </DialogContent>
    </Dialog>
  );
}

function Asking({ video }: { video: VideoSummary }) {
  const [isGoing, setIsGoing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    setIsGoing(true);
    setError(null);
    try {
      await deleteVideo(video.id);
      deleting.set(null);
    } catch (cause) {
      setError(describe(cause));
      setIsGoing(false);
    }
  };
  return (
    <>
      <div className="flex flex-col gap-3 px-5 py-4">
        <p>
          Its folder goes to the trash, with its files and every version. You
          can put it back from there.
        </p>
        {error && <Notice>{error}</Notice>}
      </div>
      <DialogFooter className="justify-end">
        <Button size="lg" onClick={() => deleting.set(null)}>
          Keep it
        </Button>
        <Button
          size="lg"
          variant="danger"
          disabled={isGoing}
          onClick={() => void go()}
        >
          Delete video
        </Button>
      </DialogFooter>
    </>
  );
}
