import { useEffect, useState } from "react";

import { useOnline } from "@/connection/online";
import { say, word } from "@/features/editor/ui";
import { goToVideo, useVideoInAddress } from "@/features/videos/route";
import { findStart } from "@/features/videos/videos";
import { FirstStep } from "@/features/workspaces/FirstStep";
import {
  useWorkspaces,
  useWorkspaceWait,
} from "@/features/workspaces/workspaces";
import { openVideo, video } from "@/features/video/video";
import { poll } from "@/lib/poll";
import { Disconnected } from "@/shell/Disconnected";
import { VideoPage } from "@/shell/VideoPage";

/** Open the video the address names, unless the one that is open can't be left, which the address then names again. */
async function follow(id: string) {
  const open = video.get();
  if (await openVideo(id)) {
    if (open && open.id !== id) {
      // What was said was about that one.
      word.set(null);
    }
  } else if (open) {
    goToVideo(open.id, true);
    say(
      `${open.document.title} stays open, since your last change to it isn't saved.`,
    );
  }
}

/**
 * The workspace the app shows, or picking one first when it shows none; and in it the video the page's address names.
 * An address that names none goes on to one as soon as there is any.
 */
function App() {
  const { shown } = useWorkspaces();
  useWorkspaceWait(shown === null);
  const id = useVideoInAddress();
  const online = useOnline();
  const [dismissed, setDismissed] = useState(false);
  // The next time the server stops is shown again.
  if (online && dismissed) {
    setDismissed(false);
  }

  useEffect(() => {
    if (shown === null) {
      return;
    }
    if (id === null) {
      return poll(findStart);
    }
    void follow(id);
  }, [shown, id]);

  return (
    <>
      {shown === null ? <FirstStep /> : <VideoPage key={shown} />}
      <Disconnected
        open={!online && !dismissed}
        onClose={() => setDismissed(true)}
      />
    </>
  );
}

export default App;
